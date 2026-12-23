import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TrayModel } from "../core/tray-state.js";

export interface RecordedNotification {
  title: string;
  body: string;
  path: string | null;
}

/** Perekam mode test, dibaca test lewat `electronApp.evaluate(() => globalThis.__testpulseDesktop)`. */
export interface Recorder {
  notifications: RecordedNotification[];
  tray: TrayModel | null;
  opened: string[];
  status: string;
  /** Meniru klik item tray: membuka path lewat aturan yang sama dengan aplikasi. */
  openWeb(path: string): boolean;
  /** Meniru menu tray "Jeda notifikasi 1 jam" / "Lanjutkan notifikasi". */
  togglePause(): void;
}

export interface TestConfig {
  recorder: Recorder;
  userDataDir: string;
  baseUrl: string | null;
  pollMs: number | null;
  token: string | null;
}

declare global {
  var __testpulseDesktop: Recorder | undefined;
}

/**
 * Mode test (spec §8.4): `TESTPULSE_DESKTOP_TEST=1` hanya dibaca bila aplikasi tidak terpaket, atau bila smoke test
 * aplikasi terpaket juga menyetel `TESTPULSE_DESKTOP_SMOKE=1`. Tanpa itu perekam tidak dipasang.
 */
export function readTestConfig(env: NodeJS.ProcessEnv, isPackaged: boolean): TestConfig | null {
  if (env.TESTPULSE_DESKTOP_TEST !== "1") return null;
  if (isPackaged && env.TESTPULSE_DESKTOP_SMOKE !== "1") return null;
  const pollMs = Number(env.TESTPULSE_DESKTOP_POLL_MS);
  const recorder: Recorder = { notifications: [], tray: null, opened: [], status: "signed_out", openWeb: () => false, togglePause: () => {} };
  globalThis.__testpulseDesktop = recorder;
  return {
    recorder,
    userDataDir: env.TESTPULSE_DESKTOP_USER_DATA || mkdtempSync(join(tmpdir(), "testpulse-desktop-")),
    baseUrl: env.TESTPULSE_DESKTOP_BASE_URL || null,
    pollMs: Number.isInteger(pollMs) && pollMs >= 200 ? pollMs : null,
    token: env.TESTPULSE_DESKTOP_TOKEN || null,
  };
}
