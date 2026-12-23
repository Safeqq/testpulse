import { _electron, type ElectronApplication, type Page } from "@playwright/test";
import { expect, test as base } from "./fixtures.js";
import { mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/** Paket aplikasi desktop; `package.json`-nya menunjuk `out/main/index.js` (jalankan `pnpm --filter @testpulse/desktop build`). */
export const DESKTOP_APP_DIR = resolve(import.meta.dirname, "../../apps/desktop");

export interface RecordedNotification {
  title: string;
  body: string;
  path: string | null;
}

export interface RecordedTray {
  icon: "grey" | "green" | "red";
  badge: boolean;
  tooltip: string;
  items: Array<{ label: string; path: string }>;
}

/** Isi perekam mode test (apps/desktop/src/main/test-hooks.ts). */
export interface Recorded {
  notifications: RecordedNotification[];
  tray: RecordedTray | null;
  opened: string[];
  status: "signed_out" | "connected" | "offline";
}

interface RecorderGlobal {
  __testpulseDesktop: Recorded & { openWeb(path: string): boolean; togglePause(): void };
}

export interface LaunchedDesktop {
  app: ElectronApplication;
  window: Page;
  userDataDir: string;
  recorded(): Promise<Recorded>;
  /** Meniru klik item tray (path dari model tray yang direkam). */
  openFromTray(path: string): Promise<boolean>;
  togglePause(): Promise<void>;
}

const electronPath = createRequire(import.meta.url)("electron") as unknown as string;

/**
 * Menjalankan aplikasi desktop (hasil build, tidak terpaket) dalam mode test: perekam notifikasi/tray/openExternal,
 * polling 1 detik, dan `userData` sementara (atau `userDataDir` untuk melanjutkan sesi sebelumnya).
 */
export async function launchDesktop(opts: { baseUrl: string; userDataDir?: string; token?: string }): Promise<LaunchedDesktop> {
  const userDataDir = opts.userDataDir ?? mkdtempSync(join(tmpdir(), "testpulse-desktop-e2e-"));
  const app = await _electron.launch({
    executablePath: electronPath,
    // --no-sandbox hanya untuk Linux CI (chrome-sandbox dari npm tidak ber-setuid); sandbox renderer tetap aktif.
    args: [...(process.platform === "linux" ? ["--no-sandbox"] : []), DESKTOP_APP_DIR],
    env: {
      ...process.env,
      TESTPULSE_DESKTOP_TEST: "1",
      TESTPULSE_DESKTOP_POLL_MS: "1000",
      TESTPULSE_DESKTOP_BASE_URL: opts.baseUrl,
      TESTPULSE_DESKTOP_USER_DATA: userDataDir,
      ...(opts.token ? { TESTPULSE_DESKTOP_TOKEN: opts.token } : {}),
    },
  });
  const window = await app.firstWindow();
  await window.waitForLoadState("domcontentloaded");
  return {
    app,
    window,
    userDataDir,
    recorded: () =>
      app.evaluate(() => {
        const r = (globalThis as unknown as RecorderGlobal).__testpulseDesktop;
        return { notifications: r.notifications, tray: r.tray, opened: r.opened, status: r.status };
      }),
    openFromTray: (path) => app.evaluate((_electron, p) => (globalThis as unknown as RecorderGlobal).__testpulseDesktop.openWeb(p), path),
    togglePause: () => app.evaluate(() => (globalThis as unknown as RecorderGlobal).__testpulseDesktop.togglePause()),
  };
}

/** Fixture `desktop`: menjalankan aplikasi desktop dan menutup semuanya di akhir test. */
export const test = base.extend<{ desktop: (opts?: { token?: string; userDataDir?: string }) => Promise<LaunchedDesktop> }>({
  desktop: async ({ baseURL }, use) => {
    const launched: LaunchedDesktop[] = [];
    await use(async (opts = {}) => {
      const app = await launchDesktop({ baseUrl: baseURL ?? "http://localhost:8080", ...opts });
      launched.push(app);
      return app;
    });
    await Promise.all(launched.map((d) => d.app.close().catch(() => {})));
  },
});

/** Menunggu polling pertama berhasil: cursor feed sudah disimpan, jadi kejadian berikutnya pasti terbaca. */
export async function waitConnected(d: LaunchedDesktop): Promise<void> {
  await expect.poll(async () => (await d.recorded()).status, { timeout: 20_000 }).toBe("connected");
}

/** Judul notifikasi yang sudah direkam. */
export async function titles(d: LaunchedDesktop): Promise<string[]> {
  return (await d.recorded()).notifications.map((n) => n.title);
}

export { expect };
