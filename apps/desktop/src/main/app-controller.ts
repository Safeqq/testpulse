import type { DesktopSummaryDto } from "@testpulse/shared";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { buildNotifications } from "../core/notify.js";
import { createPoller, nextDelayMs, type FeedEvent } from "../core/poller.js";
import { desktopSettingsSchema, parseSettings, type DesktopSettings } from "../core/settings.js";
import { trayModel, type ConnectionStatus } from "../core/tray-state.js";
import type { ProjectsResult, SettingsResult, ViewState } from "../preload/api.js";
import type { ApiClient } from "./api-client.js";
import { openWebHandler, type SettingsPatch } from "./ipc.js";
import type { Notifier } from "./notifier.js";
import type { Recorder } from "./test-hooks.js";
import type { TokenStore } from "./token-store.js";
import type { AppTray } from "./tray.js";

const PAUSE_MS = 60 * 60 * 1000;
/** Di mode test backoff dibatasi supaya test "api mati lalu hidup lagi" tidak menunggu belasan menit. */
const TEST_MAX_DELAY_MS = 5000;

export interface ControllerDeps {
  version: string;
  platformName: string;
  userDataDir: string;
  tokenStore: TokenStore;
  encryptionAvailable: boolean;
  autoStartSupported: boolean;
  createApi(baseUrl: string, token: () => string | null): ApiClient;
  notifier: Notifier;
  tray: AppTray;
  openExternal(url: string): void;
  setAutoStart(enabled: boolean): void;
  sendState(state: ViewState): void;
  showWindow(): void;
  recorder: Recorder | null;
  test: { pollMs: number | null; token: string | null; baseUrl: string | null } | null;
  now(): Date;
  log(message: string): void;
}

interface PersistedState {
  cursor: string | null;
  user: { id: string; name: string } | null;
  /** Tetap ada setelah keluar: pilihan project milik satu pengguna tidak terbawa ke pengguna lain. */
  lastUserId: string | null;
}

function readJson(file: string): string | undefined {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}

/** Perekat semua bagian aplikasi: sesi, polling, notifikasi, tray, dan pengaturan (spec §8.2). */
export function createAppController(deps: ControllerDeps) {
  const settingsFile = join(deps.userDataDir, "settings.json");
  const stateFile = join(deps.userDataDir, "state.json");

  const loaded = parseSettings(readJson(settingsFile));
  if (loaded.warning) deps.log(loaded.warning);
  let settings: DesktopSettings = deps.test?.baseUrl ? { ...loaded.settings, baseUrl: deps.test.baseUrl } : loaded.settings;

  let persisted: PersistedState = { cursor: null, user: null, lastUserId: null };
  try {
    const raw = JSON.parse(readJson(stateFile) ?? "{}") as Partial<PersistedState>;
    persisted = {
      cursor: typeof raw.cursor === "string" ? raw.cursor : null,
      user: raw.user && typeof raw.user.id === "string" && typeof raw.user.name === "string" ? { id: raw.user.id, name: raw.user.name } : null,
      lastUserId: typeof raw.lastUserId === "string" ? raw.lastUserId : null,
    };
  } catch {
    deps.log("Berkas state rusak; cursor feed dimulai ulang.");
  }

  let token: string | null = deps.test?.token ?? deps.tokenStore.load();
  let status: ConnectionStatus = token ? "offline" : "signed_out";
  let summary: DesktopSummaryDto | null = null;
  let signIn: ViewState["signIn"] = { phase: "idle", userCode: null, message: null };
  let api = deps.createApi(settings.baseUrl, () => token);

  let pollGeneration = 0;
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  let signInGeneration = 0;
  let signInTimer: ReturnType<typeof setTimeout> | null = null;

  const openWeb = openWebHandler({ baseUrl: () => settings.baseUrl, open: (url) => deps.openExternal(url) });
  if (deps.recorder) {
    deps.recorder.openWeb = (path) => openWeb({ path }).opened;
    deps.recorder.togglePause = () => setPaused(!paused());
  }

  /**
   * Menulis lewat berkas sementara, supaya berkas lama tetap utuh bila gagal di tengah. Disk penuh atau berkas yang
   * dikunci antivirus tidak boleh menghentikan aplikasi: ia lanjut dari memori.
   */
  function writeJson(file: string, value: unknown): boolean {
    try {
      writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 2));
      renameSync(`${file}.tmp`, file);
      return true;
    } catch (error) {
      deps.log(`Gagal menulis ${basename(file)} (${(error as NodeJS.ErrnoException).code ?? "galat"}).`);
      return false;
    }
  }
  const saveSettings = () => {
    // Base URL dari mode test hanya berlaku selama proses ini; yang tersimpan tetap pilihan pengguna.
    const fromTest = deps.test?.baseUrl === settings.baseUrl;
    return writeJson(settingsFile, fromTest ? { ...settings, baseUrl: loaded.settings.baseUrl } : settings);
  };
  const savePersisted = () => writeJson(stateFile, persisted);

  const paused = () => settings.pausedUntil !== null && deps.now() < new Date(settings.pausedUntil);
  const watched = (slug: string) => settings.watchedProjects === null || settings.watchedProjects.includes(slug);

  function viewState(): ViewState {
    return { version: deps.version, status, user: persisted.user, signIn, encryptionAvailable: deps.encryptionAvailable, autoStartSupported: deps.autoStartSupported, settings };
  }

  function refresh() {
    const isPaused = paused();
    deps.tray.update(trayModel({ status, summary, watched, paused: isPaused }), isPaused);
    if (deps.recorder) deps.recorder.status = status;
    deps.sendState(viewState());
  }

  function notify(events: FeedEvent[]) {
    const notifications = buildNotifications(events, {
      kinds: settings.kinds,
      watched,
      defaultBranch: (slug) => summary?.projects.find((p) => p.slug === slug)?.branch ?? null,
      pausedUntil: settings.pausedUntil ? new Date(settings.pausedUntil) : null,
      now: deps.now(),
    });
    for (const n of notifications) deps.notifier.show(n);
  }

  // ---- polling ----

  function stopPolling() {
    pollGeneration += 1;
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = null;
  }

  function startPolling() {
    stopPolling();
    const generation = pollGeneration;
    // Balasan yang datang setelah keluar atau pindah server milik sesi lama dan harus diabaikan.
    const stale = () => generation !== pollGeneration;
    const pollSeconds = () => (deps.test?.pollMs ? deps.test.pollMs / 1000 : settings.pollSeconds);
    let pending: FeedEvent[] = [];
    let nextCursor: string | null = null;
    let authLost = false;
    const poller = createPoller({
      pollSeconds,
      fetchFeed: (cursor) => api.feed(cursor),
      onEvents: (events, gap) => {
        if (gap) deps.log("Feed melewati batas retensi 30 hari; sebagian kejadian lama tidak tersedia.");
        pending = pending.concat(events);
      },
      onAuthLost: () => {
        authLost = true;
      },
      onStatus: (next) => {
        if (!stale()) status = next;
      },
      loadCursor: () => nextCursor ?? persisted.cursor,
      saveCursor: (cursor) => {
        nextCursor = cursor;
      },
    });

    /** Satu polling; mengembalikan jeda sampai polling berikutnya. */
    const pollOnce = async (): Promise<number> => {
      const { delayMs } = await poller.tick();
      if (stale()) return delayMs;
      if (authLost) {
        handleAuthLost();
        return delayMs;
      }
      if (status === "connected") {
        // Ringkasan diperbarui setiap polling yang berhasil, sebelum notifikasi, supaya branch default terbaru.
        const result = await api.summary();
        if (stale()) return delayMs;
        if (result.kind === "unauthorized") {
          handleAuthLost();
          return delayMs;
        }
        if (result.kind === "ok") summary = result.data;
      }
      // Tanpa ringkasan, branch default belum diketahui: kejadian ditahan sampai polling berikutnya.
      if (summary !== null || pending.length === 0) {
        const events = pending;
        pending = [];
        notify(events);
        // Cursor baru disimpan setelah notifikasi tampil, jadi keluar di tengah polling tidak menghilangkan kejadian.
        if (nextCursor !== null && nextCursor !== persisted.cursor) {
          persisted.cursor = nextCursor;
          savePersisted();
        }
      }
      refresh();
      return delayMs;
    };

    const run = async () => {
      if (stale()) return;
      let delay = nextDelayMs(pollSeconds(), 1);
      try {
        delay = await pollOnce();
      } catch (error) {
        deps.log(`Polling gagal tak terduga: ${error instanceof Error ? error.message : "galat"}`);
      }
      if (stale()) return;
      pollTimer = setTimeout(() => void run(), deps.test?.pollMs ? Math.min(delay, TEST_MAX_DELAY_MS) : delay);
    };
    pollTimer = setTimeout(() => void run(), 0);
  }

  /**
   * Mencabut token di server tanpa menahan layar; tokennya sudah tidak dipakai aplikasi saat balasannya datang. Bila
   * gagal, token masih berlaku di server, jadi pengguna diberi tahu. `path` null: halaman akunnya ada di server lama.
   */
  async function revokeSession(path: string | null): Promise<void> {
    const old = token;
    if (old === null || (await deps.createApi(settings.baseUrl, () => old).signOut())) return;
    deps.notifier.show({ title: "Akses desktop belum dicabut", body: "Server tidak menjawab saat Anda keluar. Cabut aplikasi ini dari halaman Akun di web.", path });
  }

  function clearSession() {
    stopPolling();
    token = null;
    deps.tokenStore.clear();
    persisted = { cursor: null, user: null, lastUserId: persisted.lastUserId };
    savePersisted();
    summary = null;
    status = "signed_out";
    signIn = { phase: "idle", userCode: null, message: null };
  }

  function handleAuthLost() {
    clearSession();
    deps.notifier.show({ title: "Sesi desktop dicabut", body: "Masuk lagi untuk menerima notifikasi TestPulse.", path: null });
    refresh();
    deps.showWindow();
  }

  // ---- device login ----

  function stopSignIn() {
    signInGeneration += 1;
    if (signInTimer) clearTimeout(signInTimer);
    signInTimer = null;
  }

  function setSignIn(next: ViewState["signIn"]) {
    signIn = next;
    refresh();
  }

  async function startSignIn() {
    stopSignIn();
    const generation = signInGeneration;
    setSignIn({ phase: "starting", userCode: null, message: null });
    const created = await api.createDeviceCode(`TestPulse Desktop · ${deps.platformName}`);
    if (generation !== signInGeneration) return;
    if (created.kind !== "ok") {
      setSignIn({ phase: "error", userCode: null, message: "Tidak bisa menghubungi TestPulse. Periksa koneksi atau base URL di Pengaturan, lalu coba lagi." });
      return;
    }
    const { deviceCode, userCode, expiresIn } = created.data;
    let interval = created.data.interval;
    const expiresAt = deps.now().getTime() + expiresIn * 1000;
    setSignIn({ phase: "waiting", userCode, message: null });
    openWeb({ path: `/connect?code=${encodeURIComponent(userCode)}` });

    const poll = async () => {
      if (generation !== signInGeneration) return;
      if (deps.now().getTime() >= expiresAt) return setSignIn({ phase: "expired", userCode, message: null });
      const result = await api.exchange(deviceCode);
      if (generation !== signInGeneration) return;
      switch (result.type) {
        case "pending":
          if (signIn.message !== null) setSignIn({ phase: "waiting", userCode, message: null });
          break;
        case "retry":
          // Server sedang bangun atau jaringan putus: kode masih berlaku, jadi persetujuan pengguna tidak dihanguskan.
          setSignIn({ phase: "waiting", userCode, message: "Server belum menjawab; mencoba lagi sampai kodenya kedaluwarsa." });
          break;
        case "slow_down":
          interval += 5;
          break;
        case "denied":
          return setSignIn({ phase: "denied", userCode, message: null });
        case "expired":
          return setSignIn({ phase: "expired", userCode, message: null });
        case "error":
          return setSignIn({ phase: "error", userCode, message: result.message });
        case "success":
          return completeSignIn(result.token, result.user);
      }
      signInTimer = setTimeout(() => void poll(), interval * 1000);
    };
    signInTimer = setTimeout(() => void poll(), interval * 1000);
  }

  function completeSignIn(newToken: string, user: { id: string; name: string }) {
    stopSignIn();
    token = newToken;
    deps.tokenStore.save(newToken);
    if (persisted.lastUserId !== user.id && settings.watchedProjects !== null) {
      settings = { ...settings, watchedProjects: null };
      saveSettings();
    }
    persisted = { cursor: null, user, lastUserId: user.id };
    savePersisted();
    status = "offline";
    signIn = { phase: "idle", userCode: null, message: null };
    refresh();
    startPolling();
  }

  async function signOut() {
    stopSignIn();
    const revoked = revokeSession("/account");
    clearSession();
    refresh();
    await revoked;
  }

  // ---- pengaturan ----

  async function setSettings(patch: SettingsPatch): Promise<SettingsResult> {
    const merged = desktopSettingsSchema.safeParse({ ...settings, ...patch, kinds: { ...settings.kinds, ...patch.kinds } });
    if (!merged.success) return { ok: false, message: "Pengaturan tidak valid." };
    let next = merged.data;
    if (next.baseUrl !== settings.baseUrl) {
      // Token dan pilihan project berlaku untuk server lama: keluar dulu, lalu klien API diarahkan ke server baru.
      stopSignIn();
      void revokeSession(null);
      clearSession();
      next = { ...next, watchedProjects: null };
      api = deps.createApi(next.baseUrl, () => token);
    }
    const intervalChanged = next.pollSeconds !== settings.pollSeconds;
    if (next.autoStart !== settings.autoStart) deps.setAutoStart(next.autoStart);
    settings = next;
    const saved = saveSettings();
    refresh();
    if (intervalChanged) pollNow();
    return saved ? { ok: true, settings } : { ok: false, message: "Pengaturan berlaku sekarang, tetapi tidak bisa disimpan ke disk dan hilang saat aplikasi ditutup." };
  }

  async function listProjects(): Promise<ProjectsResult> {
    const used = token;
    if (!used) return { ok: false, message: "Belum masuk." };
    const result = await api.projects();
    if (token !== used) return { ok: false, message: "Belum masuk." };
    if (result.kind === "ok") return { ok: true, projects: result.data };
    if (result.kind === "unauthorized") {
      handleAuthLost();
      return { ok: false, message: "Sesi desktop dicabut. Masuk lagi." };
    }
    return { ok: false, message: "Gagal memuat project. Coba lagi." };
  }

  /** Memeriksa server sekarang juga dan mengulang backoff dari awal (bangun dari tidur, interval diubah). */
  function pollNow() {
    if (token) startPolling();
  }

  function setPaused(pause: boolean) {
    settings = { ...settings, pausedUntil: pause ? new Date(deps.now().getTime() + PAUSE_MS).toISOString() : null };
    saveSettings();
    refresh();
  }

  return {
    start() {
      deps.setAutoStart(settings.autoStart);
      refresh();
      if (token) startPolling();
    },
    stop() {
      stopPolling();
      stopSignIn();
    },
    viewState,
    settings: () => settings,
    startSignIn,
    cancelSignIn() {
      stopSignIn();
      setSignIn({ phase: "idle", userCode: null, message: null });
    },
    signOut,
    setSettings,
    listProjects,
    openWeb,
    pollNow,
    setPaused,
  };
}

export type AppController = ReturnType<typeof createAppController>;
