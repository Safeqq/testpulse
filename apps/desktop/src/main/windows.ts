import { BrowserWindow, session } from "electron";

/** Pengerasan Electron (spec §8.3); dibaca juga oleh test keamanan E2E. */
export const WEB_PREFERENCES = {
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  webSecurity: true,
} as const;

export function createMainWindow(opts: { preloadPath: string; load(win: BrowserWindow): Promise<void>; show: boolean; shouldHideOnClose(): boolean }): BrowserWindow {
  const win = new BrowserWindow({
    width: 520,
    height: 680,
    minWidth: 400,
    minHeight: 480,
    show: false,
    title: "TestPulse Desktop",
    autoHideMenuBar: true,
    webPreferences: { ...WEB_PREFERENCES, preload: opts.preloadPath },
  });

  // Renderer tidak pernah berpindah halaman atau membuka jendela; tautan web dibuka lewat app:openWeb.
  win.webContents.on("will-navigate", (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));

  // Menutup jendela menyembunyikannya ke tray; keluar hanya lewat menu tray.
  win.on("close", (event) => {
    if (opts.shouldHideOnClose()) {
      event.preventDefault();
      win.hide();
    }
  });
  // Ditampilkan setelah halaman selesai dimuat (ready-to-show tidak selalu terpicu di Windows).
  void opts.load(win).then(() => {
    if (opts.show && !win.isDestroyed()) win.show();
  });
  return win;
}

/** Renderer tidak butuh izin apa pun (kamera, notifikasi web, dll.). */
export function denyAllPermissions(): void {
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
}
