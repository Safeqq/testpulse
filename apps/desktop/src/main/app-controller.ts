import type { DesktopSummaryDto } from "@testpulse/shared";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildNotifications } from "../core/notify.js";
import { createPoller, type FeedEvent } from "../core/poller.js";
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

  let persisted: PersistedState = { cursor: null, user: null };
  try {
    const raw = JSON.parse(readJson(stateFile) ?? "{}") as Partial<PersistedState>;
    persisted = {
      cursor: typeof raw.cursor === "string" ? raw.cursor : null,
      user: raw.user && typeof raw.user.id === "string" && typeof raw.user.name === "string" ? { id: raw.user.id, name: raw.user.name } : null,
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
    deps.recorder.togglePause = () => togglePause();
  }

  function saveSettings() {
    // Override base URL mode test tidak ditulis ke berkas.
    writeFileSync(settingsFile, JSON.stringify(settings, null, 2));
  }
  function savePersisted() {
    writeFileSync(stateFile, JSON.stringify(persisted));
  }

  const paused = () => settings.pausedUntil !== null && deps.now() < new Date(settings.pausedUntil);
  const watched = (slug: string) => settings.watchedProjects === null || settings.watchedProjects.includes(slug);

  function viewState(): ViewState {
    return { version: deps.version, status, user: persisted.user, signIn, encryptionAvailable: deps.encryptionAvailable, settings };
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
    let pending: FeedEvent[] = [];
    let authLost = false;
    const poller = createPoller({
      pollSeconds: () => (deps.test?.pollMs ? deps.test.pollMs / 1000 : settings.pollSeconds),
      fetchFeed: (cursor) => api.feed(cursor),
      onEvents: (events, gap) => {
        if (gap) deps.log("Feed melewati batas retensi 30 hari; sebagian kejadian lama tidak tersedia.");
        pending = pending.concat(events);
      },
      onAuthLost: () => {
        authLost = true;
      },
      onStatus: (next) => {
        status = next;
      },
      loadCursor: () => persisted.cursor,
      saveCursor: (cursor) => {
        persisted.cursor = cursor;
        savePersisted();
      },
    });

    const run = async () => {
      if (generation !== pollGeneration) return;
      const { delayMs } = await poller.tick();
      if (generation !== pollGeneration) return;
      if (authLost) return handleAuthLost();
      if (status === "connected") {
        // Ringkasan diperbarui setiap polling yang berhasil, sebelum notifikasi, supaya branch default terbaru.
        const result = await api.summary();
        if (generation !== pollGeneration) return;
        if (result.kind === "unauthorized") return handleAuthLost();
        if (result.kind === "ok") summary = result.data;
      }
      const events = pending;
      pending = [];
      notify(events);
      refresh();
      const delay = deps.test?.pollMs ? Math.min(delayMs, TEST_MAX_DELAY_MS) : delayMs;
      pollTimer = setTimeout(() => void run(), delay);
    };
    pollTimer = setTimeout(() => void run(), 0);
  }

  function clearSession() {
    stopPolling();
    token = null;
    deps.tokenStore.clear();
    persisted = { cursor: null, user: null };
    savePersisted();
    summary = null;
    status = "signed_out";
  }

  function handleAuthLost() {
    clearSession();
    signIn = { phase: "idle", userCode: null, message: null };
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
    persisted = { cursor: null, user };
    savePersisted();
    status = "offline";
    signIn = { phase: "idle", userCode: null, message: null };
    refresh();
    startPolling();
  }

  async function signOut() {
    stopSignIn();
    await api.signOut();
    clearSession();
    signIn = { phase: "idle", userCode: null, message: null };
    refresh();
  }

  // ---- pengaturan ----

  async function setSettings(patch: SettingsPatch): Promise<SettingsResult> {
    const merged = desktopSettingsSchema.safeParse({ ...settings, ...patch, kinds: { ...settings.kinds, ...patch.kinds } });
    if (!merged.success) return { ok: false, message: "Pengaturan tidak valid." };
    const next = merged.data;
    if (next.baseUrl !== settings.baseUrl) {
      // Token berlaku untuk server lama: keluar dulu, lalu klien API diarahkan ke server baru.
      stopSignIn();
      if (token) await api.signOut();
      clearSession();
      signIn = { phase: "idle", userCode: null, message: null };
      api = deps.createApi(next.baseUrl, () => token);
    }
    if (next.autoStart !== settings.autoStart) deps.setAutoStart(next.autoStart);
    settings = next;
    saveSettings();
    refresh();
    return { ok: true, settings };
  }

  async function listProjects(): Promise<ProjectsResult> {
    if (!token) return { ok: false, message: "Belum masuk." };
    const result = await api.projects();
    if (result.kind === "ok") return { ok: true, projects: result.data };
    if (result.kind === "unauthorized") {
      handleAuthLost();
      return { ok: false, message: "Sesi desktop dicabut. Masuk lagi." };
    }
    return { ok: false, message: "Gagal memuat project. Coba lagi." };
  }

  function togglePause() {
    settings = { ...settings, pausedUntil: paused() ? null : new Date(deps.now().getTime() + PAUSE_MS).toISOString() };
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
    togglePause,
  };
}

export type AppController = ReturnType<typeof createAppController>;
