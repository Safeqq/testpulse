import type { DesktopSummaryDto, FeedEventDto } from "@testpulse/shared";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeedResult } from "../core/poller.js";
import type { TrayModel } from "../core/tray-state.js";
import type { ViewState } from "../preload/api.js";
import type { ApiClient, ApiResult } from "./api-client.js";
import { createAppController } from "./app-controller.js";

const TOKEN = `tpd_${"a".repeat(43)}`;
const BUDI = { id: "u-budi", name: "Budi" };

const summaryOf = (...slugs: string[]): ApiResult<DesktopSummaryDto> => ({
  kind: "ok",
  data: {
    projects: slugs.map((slug) => ({ slug, name: slug, role: "admin", branch: "main", lastRun: null, flakyCount: 0, awaitingTriage: 0 })),
  },
});
const failedRun = (id: string, branch = "main"): FeedEventDto => ({
  id,
  kind: "run_failed",
  project: { slug: "toko", name: "Toko" },
  branch,
  createdAt: "2026-12-23T10:00:00.000Z",
  path: `/p/toko/runs/${id}`,
  data: { runName: "CI", failed: 1, total: 2, version: null },
});
const page = (nextCursor: string, ...events: FeedEventDto[]): FeedResult => ({ kind: "ok", page: { events, nextCursor, gap: false } });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe("createAppController", () => {
  let dir: string;
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-12-23T10:00:00.000Z") });
    dir = mkdtempSync(join(tmpdir(), "tp-controller-"));
  });
  afterEach(() => {
    vi.useRealTimers();
    rmSync(dir, { recursive: true, force: true });
  });

  const stateFile = () => join(dir, "state.json");
  const savedState = () => JSON.parse(readFileSync(stateFile(), "utf8")) as { cursor: string | null };
  /** Membuat berkas tidak bisa ditulis di semua OS: ada direktori dengan nama yang sama. */
  const blockFile = (name: string) => {
    rmSync(join(dir, name), { force: true });
    mkdirSync(join(dir, name, "isi"), { recursive: true });
  };

  function setup(opts: { token?: string | null; api?: Partial<ApiClient>; saveToken?: () => { persisted: boolean }; testBaseUrl?: string } = {}) {
    let stored = opts.token === undefined ? TOKEN : opts.token;
    const api = {
      createDeviceCode: vi.fn<ApiClient["createDeviceCode"]>(async () => ({
        kind: "ok",
        data: { deviceCode: "rahasia", userCode: "ABCD-2345", verificationUrl: "https://x/connect", expiresIn: 600, interval: 5 },
      })),
      exchange: vi.fn<ApiClient["exchange"]>(async () => ({ type: "pending" })),
      feed: vi.fn<ApiClient["feed"]>(opts.api?.feed ?? (async () => page("c1"))),
      summary: vi.fn<ApiClient["summary"]>(opts.api?.summary ?? (async () => summaryOf("toko"))),
      projects: vi.fn<ApiClient["projects"]>(opts.api?.projects ?? (async () => ({ kind: "ok", data: [] }))),
      signOut: vi.fn<ApiClient["signOut"]>(opts.api?.signOut ?? (async () => true)),
    };
    const shown: string[] = [];
    const paths: Array<string | null> = [];
    const tray: { model: TrayModel | null; paused: boolean } = { model: null, paused: false };
    let view: ViewState | null = null;
    const baseUrls: string[] = [];
    const controller = createAppController({
      version: "0.6.0",
      platformName: "Windows",
      userDataDir: dir,
      tokenStore: {
        load: () => stored,
        save: (t) => {
          stored = t;
          return opts.saveToken?.() ?? { persisted: true };
        },
        clear: () => {
          stored = null;
        },
      },
      encryptionAvailable: true,
      autoStartSupported: true,
      createApi: (baseUrl) => {
        baseUrls.push(baseUrl);
        return api;
      },
      notifier: {
        show: (n) => {
          shown.push(n.title);
          paths.push(n.path);
        },
      },
      tray: {
        update: (model, paused) => {
          tray.model = model;
          tray.paused = paused;
        },
        destroy: () => {},
      },
      openExternal: () => {},
      setAutoStart: () => {},
      sendState: (s) => {
        view = s;
      },
      showWindow: () => {},
      recorder: null,
      test: opts.testBaseUrl ? { pollMs: null, token: null, baseUrl: opts.testBaseUrl } : null,
      now: () => new Date(),
      log: () => {},
    });
    return { controller, api, shown, paths, tray, view: () => view!, baseUrls };
  }
  const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

  describe("polling", () => {
    it("state.json tidak bisa ditulis: polling tetap berjalan dan notifikasi tetap tampil", async () => {
      blockFile("state.json");
      const t = setup();
      t.api.feed.mockResolvedValueOnce(page("c1", failedRun("1"))).mockResolvedValueOnce(page("c2", failedRun("2")));
      t.controller.start();
      await settle();
      expect(t.shown).toEqual(["CI gagal · Toko"]);
      await settle(60_000);
      expect(t.api.feed).toHaveBeenLastCalledWith("c1");
      expect(t.shown).toHaveLength(2);
    });

    it("galat tak terduga di satu polling tidak menghentikan polling berikutnya", async () => {
      const t = setup();
      t.api.summary.mockRejectedValueOnce(new Error("tak terduga"));
      t.controller.start();
      await settle();
      await settle(120_000);
      expect(t.api.feed.mock.calls.length).toBeGreaterThan(1);
      expect(t.view().status).toBe("connected");
    });

    it("cursor baru disimpan setelah notifikasi tampil: keluar di tengah polling tidak menghilangkan kejadian", async () => {
      const summary = deferred<ApiResult<DesktopSummaryDto>>();
      writeFileSync(stateFile(), JSON.stringify({ cursor: "c0", user: BUDI }));
      const t = setup({ api: { feed: async () => page("c9", failedRun("9")), summary: () => summary.promise } });
      t.controller.start();
      await settle();
      expect(savedState().cursor).toBe("c0");
      summary.resolve(summaryOf("toko"));
      await settle();
      expect(t.shown).toEqual(["CI gagal · Toko"]);
      expect(savedState().cursor).toBe("c9");
    });

    it("ringkasan pertama gagal: kejadian ditahan sampai branch default diketahui, tanpa hilang atau ganda", async () => {
      const t = setup();
      t.api.feed.mockResolvedValueOnce(page("c1", failedRun("1", "feature/x"), failedRun("2"))).mockResolvedValue(page("c2"));
      t.api.summary.mockResolvedValueOnce({ kind: "error" });
      t.controller.start();
      await settle();
      expect(t.shown).toEqual([]);
      await settle(60_000);
      expect(t.api.feed).toHaveBeenLastCalledWith("c1");
      expect(t.shown).toEqual(["CI gagal · Toko"]);
      expect(savedState().cursor).toBe("c2");
    });

    it("interval baru langsung berlaku", async () => {
      const t = setup();
      await t.controller.setSettings({ pollSeconds: 900 });
      t.controller.start();
      await settle();
      const before = t.api.feed.mock.calls.length;
      await t.controller.setSettings({ pollSeconds: 30 });
      await settle();
      expect(t.api.feed.mock.calls.length).toBe(before + 1);
      await settle(30_000);
      expect(t.api.feed.mock.calls.length).toBe(before + 2);
    });

    it("pollNow (bangun dari tidur) memeriksa seketika walau sedang backoff; tanpa token tidak berbuat apa-apa", async () => {
      const t = setup();
      t.api.feed.mockResolvedValue({ kind: "error" });
      t.controller.start();
      await settle();
      await settle(120_000);
      expect(t.view().status).toBe("offline");
      t.api.feed.mockResolvedValue(page("c1"));
      t.controller.pollNow();
      await settle();
      expect(t.view().status).toBe("connected");

      const out = setup({ token: null });
      out.controller.pollNow();
      await settle();
      expect(out.api.feed).not.toHaveBeenCalled();
    });
  });

  describe("masuk dan keluar", () => {
    it("balasan polling yang terlambat setelah keluar tidak mengubah keadaan atau cursor", async () => {
      const late = deferred<FeedResult>();
      const t = setup({ api: { feed: () => late.promise } });
      t.controller.start();
      await settle();
      await t.controller.signOut();
      late.resolve(page("cursor-lama", failedRun("1")));
      await settle();
      expect(t.view().status).toBe("signed_out");
      expect(savedState().cursor).toBeNull();
      await t.controller.startSignIn();
      expect(t.view()).toMatchObject({ status: "signed_out", signIn: { phase: "waiting", userCode: "ABCD-2345" } });
      expect(t.shown).toEqual([]);
    });

    it("keluar seketika di layar walau server tidak menjawab", async () => {
      const t = setup({ api: { signOut: () => new Promise<boolean>(() => {}) } });
      t.controller.start();
      await settle();
      void t.controller.signOut();
      await settle();
      expect(t.api.signOut).toHaveBeenCalled();
      expect(t.view().status).toBe("signed_out");
    });

    it("keluar saat server tidak terjangkau: pengguna diberi tahu bahwa akses belum dicabut; keluar biasa tidak", async () => {
      const offline = setup({ api: { signOut: async () => false } });
      await offline.controller.signOut();
      expect(offline.shown).toEqual(["Akses desktop belum dicabut"]);
      expect(offline.paths).toEqual(["/account"]);

      const online = setup();
      await online.controller.signOut();
      expect(online.shown).toEqual([]);
    });

    it("pindah server saat server lama tidak terjangkau: diberi tahu, tanpa tautan ke server baru", async () => {
      const t = setup({ api: { signOut: async () => false } });
      await t.controller.setSettings({ baseUrl: "https://lain.example" });
      await settle();
      expect(t.shown).toEqual(["Akses desktop belum dicabut"]);
      expect(t.paths).toEqual([null]);
    });

    it("server tidak terjangkau selama menunggu persetujuan: tetap menunggu, lalu berhasil", async () => {
      const t = setup({ token: null });
      t.api.exchange.mockResolvedValueOnce({ type: "retry" }).mockResolvedValueOnce({ type: "retry" }).mockResolvedValueOnce({ type: "success", token: TOKEN, user: BUDI });
      await t.controller.startSignIn();
      await settle(5_000);
      expect(t.view().signIn).toMatchObject({ phase: "waiting", userCode: "ABCD-2345", message: expect.stringContaining("belum menjawab") });
      await settle(10_000);
      await settle(1);
      expect(t.view().status).toBe("connected");
      expect(t.view().user).toEqual(BUDI);
    });

    it("token gagal disimpan ke disk: tetap masuk", async () => {
      const t = setup({ token: null, saveToken: () => ({ persisted: false }) });
      blockFile("state.json");
      t.api.exchange.mockResolvedValue({ type: "success", token: TOKEN, user: BUDI });
      await t.controller.startSignIn();
      await settle(5_000);
      await settle(1);
      expect(t.view().status).toBe("connected");
    });

    it("masuk sebagai pengguna lain atau pindah server memantau semua project lagi; pengguna yang sama tidak", async () => {
      const t = setup({ token: null });
      const signInAs = async (user: { id: string; name: string }) => {
        t.api.exchange.mockResolvedValueOnce({ type: "success", token: TOKEN, user });
        await t.controller.startSignIn();
        await settle(5_000);
      };
      await signInAs(BUDI);
      await t.controller.setSettings({ watchedProjects: ["toko"] });
      await t.controller.signOut();
      await signInAs(BUDI);
      expect(t.controller.settings().watchedProjects).toEqual(["toko"]);
      await t.controller.signOut();
      await signInAs({ id: "u-sari", name: "Sari" });
      expect(t.controller.settings().watchedProjects).toBeNull();

      await t.controller.setSettings({ watchedProjects: ["toko"] });
      await t.controller.setSettings({ baseUrl: "https://lain.example", watchedProjects: ["toko"] });
      expect(t.controller.settings()).toMatchObject({ baseUrl: "https://lain.example", watchedProjects: null });
      expect(t.view().status).toBe("signed_out");
      expect(t.baseUrls.at(-1)).toBe("https://lain.example");
    });

    it("token dicabut saat layar project memuat setelah pengguna keluar: tidak ada notifikasi palsu", async () => {
      const late = deferred<ApiResult<never>>();
      const t = setup({ api: { projects: () => late.promise } });
      t.controller.start();
      await settle();
      const listing = t.controller.listProjects();
      await t.controller.signOut();
      late.resolve({ kind: "unauthorized" });
      expect((await listing).ok).toBe(false);
      expect(t.shown).toEqual([]);
    });
  });

  describe("pengaturan dan jeda", () => {
    it("settings.json tidak bisa ditulis: pengaturan berlaku, dan pesannya mengatakan tidak tersimpan", async () => {
      const t = setup();
      blockFile("settings.json");
      const result = await t.controller.setSettings({ pollSeconds: 120 });
      expect(result).toEqual({ ok: false, message: expect.stringContaining("tidak bisa disimpan") });
      expect(t.controller.settings().pollSeconds).toBe(120);
      expect(() => t.controller.setPaused(true)).not.toThrow();
      expect(t.tray.paused).toBe(true);
    });

    it("base URL mode test tidak ikut tersimpan; base URL yang dipilih pengguna tetap tersimpan", async () => {
      const savedBaseUrl = () => (JSON.parse(readFileSync(join(dir, "settings.json"), "utf8")) as { baseUrl: string }).baseUrl;
      const t = setup({ testBaseUrl: "http://localhost:8080" });
      await t.controller.setSettings({ pollSeconds: 120 });
      expect(t.controller.settings()).toMatchObject({ baseUrl: "http://localhost:8080", pollSeconds: 120 });
      expect(savedBaseUrl()).toBe("https://testpulse-d2p.pages.dev");
      await t.controller.setSettings({ baseUrl: "https://lain.example" });
      expect(savedBaseUrl()).toBe("https://lain.example");
    });

    it("'Lanjutkan' setelah jedanya habis sendiri tidak memulai jeda baru", async () => {
      const t = setup();
      t.controller.setPaused(true);
      expect(t.tray.paused).toBe(true);
      await settle(60 * 60 * 1000 + 1);
      t.controller.setPaused(false);
      expect(t.controller.settings().pausedUntil).toBeNull();
      expect(t.tray.paused).toBe(false);
    });
  });
});
