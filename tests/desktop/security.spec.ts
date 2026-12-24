import { readFileSync } from "node:fs";
import { expectNoA11yViolations } from "../support/a11y.js";
import { attachCspGuard, describeViolation } from "../support/csp.js";
import { expect, test, waitConnected } from "../support/desktop.js";

const { version: appVersion } = JSON.parse(
  readFileSync(new URL("../../apps/desktop/package.json", import.meta.url), "utf8"),
) as { version: string };

interface DesktopWindow {
  testpulse: { openWeb(path: string): Promise<{ opened: boolean }> };
}

test.describe("Aplikasi desktop: pengamanan Electron", () => {
  test("webPreferences dari proses main sesuai spec §8.3", async ({ desktop }) => {
    const d = await desktop();
    const prefs = await d.app.evaluate(({ BrowserWindow }) => {
      // getLastWebPreferences() ada saat runtime tetapi tidak di typing publik Electron.
      const wc = BrowserWindow.getAllWindows()[0]?.webContents as unknown as {
        getLastWebPreferences(): Record<string, unknown> | null;
      };
      const p = wc.getLastWebPreferences();
      return { contextIsolation: p?.contextIsolation, sandbox: p?.sandbox, nodeIntegration: p?.nodeIntegration, webSecurity: p?.webSecurity };
    });
    expect(prefs).toEqual({ contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true });
    expect(await d.window.evaluate(() => typeof (globalThis as { require?: unknown }).require)).toBe("undefined");
  });

  test("window.open dan navigasi ke situs lain diblokir", async ({ desktop }) => {
    const d = await desktop();
    const startUrl = d.window.url();
    expect(await d.window.evaluate(() => window.open("https://example.com") === null)).toBe(true);
    await d.window.evaluate(() => {
      window.location.href = "https://example.com";
    });
    await d.window.waitForTimeout(500);
    expect(d.window.url()).toBe(startUrl);
    expect(await d.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
  });

  test("Review Focus 5: preload app:openWeb menolak URL absolut, //host, dan javascript:", async ({ desktop }) => {
    const d = await desktop();
    for (const path of ["//evil.test", "https://evil.test/x", "javascript:alert(1)", "/\\evil.test"]) {
      expect(await d.window.evaluate((p) => (window as unknown as DesktopWindow).testpulse.openWeb(p), path)).toEqual({ opened: false });
    }
    expect((await d.recorded()).opened).toEqual([]);
  });

  test("renderer tanpa pelanggaran CSP dan tanpa masalah aksesibilitas serius di dua tema", async ({ api, desktop }) => {
    const owner = await api.register();
    await api.createProject(owner);
    const d = await desktop({ token: (await api.connectDesktop(owner)).token });
    const guard = await attachCspGuard(d.app.context());
    // Guard dipasang lewat init script; muat ulang supaya aktif di dokumen yang sudah terbuka.
    await d.window.reload();
    await waitConnected(d);
    await expect(d.window.getByTestId("projects-list")).toBeVisible();

    for (const scheme of ["light", "dark"] as const) {
      await d.window.emulateMedia({ colorScheme: scheme });
      await d.window.getByRole("button", { name: "Project & notifikasi" }).click();
      await expect(d.window.getByTestId("settings-save")).toBeVisible();
      await expectNoA11yViolations(d.window, { legacy: true });
      await d.window.getByRole("button", { name: "Tentang" }).click();
      await expect(d.window.getByTestId("about-version")).toHaveText(appVersion);
      await expectNoA11yViolations(d.window, { legacy: true });
    }
    expect(guard.violations().map(describeViolation)).toEqual([]);
  });

  test("layar Masuk tanpa masalah aksesibilitas serius di dua tema", async ({ desktop }) => {
    const d = await desktop();
    for (const scheme of ["light", "dark"] as const) {
      await d.window.emulateMedia({ colorScheme: scheme });
      await expect(d.window.getByTestId("signin-start")).toBeVisible();
      await expectNoA11yViolations(d.window, { legacy: true });
    }
  });
});
