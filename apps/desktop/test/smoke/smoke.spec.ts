import { FuseV1Options, getCurrentFuseWire } from "@electron/fuses";
import { _electron, expect, test } from "@playwright/test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { SMOKE_TOKEN, startMockApi } from "./mock-api.mjs";

const RELEASE = resolve(import.meta.dirname, "../../release");

/** Executable hasil `electron-builder --dir` untuk platform ini. */
function packagedExecutable(): string {
  if (process.platform === "win32") return join(RELEASE, "win-unpacked", "TestPulse Desktop.exe");
  if (process.platform === "darwin") {
    // electron-builder: `mac-arm64` untuk Apple Silicon, `mac` untuk Intel. Rilis membangun keduanya; uji yang asli.
    return join(RELEASE, process.arch === "arm64" ? "mac-arm64" : "mac", "TestPulse Desktop.app", "Contents", "MacOS", "TestPulse Desktop");
  }
  return join(RELEASE, "linux-unpacked", "testpulse-desktop");
}

/** Berkas yang memuat fuse: di macOS bundel `.app`, di OS lain executable-nya. */
function fuseTarget(): string {
  const executable = packagedExecutable();
  return process.platform === "darwin" ? resolve(executable, "../../..") : executable;
}

const ENABLED = "1".charCodeAt(0);
const DISABLED = "0".charCodeAt(0);

test("aplikasi terpaket: Electron fuses menutup jalan menjalankan kode lain lewat aplikasi", async () => {
  expect(await getCurrentFuseWire(fuseTarget())).toMatchObject({
    [FuseV1Options.RunAsNode]: DISABLED,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: DISABLED,
    [FuseV1Options.OnlyLoadAppFromAsar]: ENABLED,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: ENABLED,
  });
});

test("aplikasi terpaket: jendela, tray, satu polling berhasil, keluar bersih", async () => {
  const executablePath = packagedExecutable();
  expect(existsSync(executablePath), `jalankan \`pnpm run pack\` dulu: ${executablePath}`).toBe(true);
  const api = await startMockApi();
  const userData = mkdtempSync(join(tmpdir(), "testpulse-smoke-"));
  const stderr: string[] = [];
  const consoleErrors: string[] = [];

  const app = await _electron.launch({
    executablePath,
    // --no-sandbox hanya untuk runner Linux CI tanpa chrome-sandbox ber-setuid; tidak memengaruhi sandbox renderer.
    args: process.platform === "linux" ? ["--no-sandbox"] : [],
    env: {
      ...process.env,
      // Harus diabaikan (fuse runAsNode mati): bila dihormati, yang jalan adalah Node biasa, bukan aplikasi ini.
      ELECTRON_RUN_AS_NODE: "1",
      TESTPULSE_DESKTOP_TEST: "1",
      TESTPULSE_DESKTOP_SMOKE: "1",
      TESTPULSE_DESKTOP_BASE_URL: api.url,
      TESTPULSE_DESKTOP_POLL_MS: "1000",
      TESTPULSE_DESKTOP_TOKEN: SMOKE_TOKEN,
      TESTPULSE_DESKTOP_USER_DATA: userData,
    },
  });
  try {
    app.process().stderr?.on("data", (chunk: Buffer) => stderr.push(chunk.toString()));
    const window = await app.firstWindow();
    window.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible() ?? false)).toBe(true);
    await expect.poll(() => app.evaluate(() => globalThis.__testpulseDesktop?.tray !== null)).toBe(true);
    await expect.poll(() => app.evaluate(() => globalThis.__testpulseDesktop?.status), { timeout: 20_000 }).toBe("connected");

    const tray = await app.evaluate(() => globalThis.__testpulseDesktop?.tray);
    expect(tray).toMatchObject({ icon: "red", badge: true, items: [{ label: "● Toko Demo · main: gagal 3 test · 2 flaky · 1 laporan", path: "/p/toko-demo" }] });
    expect(api.requests).toContain("GET /api/v1/desktop/feed");
    expect(api.requests).toContain("GET /api/v1/desktop/summary");
    await expect(window.getByRole("button", { name: "Project & notifikasi" })).toBeVisible();

    const exitCode = new Promise<number | null>((done) => app.process().once("exit", (code) => done(code)));
    await app.evaluate(({ app: electronApp }) => electronApp.quit());
    expect(await exitCode).toBe(0);
    expect(consoleErrors).toEqual([]);
    expect(stderr.join("").toLowerCase()).not.toMatch(/uncaught|unhandled|typeerror|referenceerror/);
  } finally {
    await app.close().catch(() => {});
    await api.close();
    rmSync(userData, { recursive: true, force: true });
  }
});
