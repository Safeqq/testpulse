import { app, BrowserWindow, ipcMain, powerMonitor, safeStorage, shell } from "electron";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createApiClient } from "./api-client.js";
import { createAppController, type AppController } from "./app-controller.js";
import { createIpcHandler, IPC_CHANNELS } from "./ipc.js";
import { createNotifier } from "./notifier.js";
import { autoStartSupported, startsHidden } from "./startup.js";
import { readTestConfig } from "./test-hooks.js";
import { createTokenStore } from "./token-store.js";
import { createTray } from "./tray.js";
import { createMainWindow, denyAllPermissions } from "./windows.js";

const here = dirname(fileURLToPath(import.meta.url));
const test = readTestConfig(process.env, app.isPackaged);
// userData harus disetel sebelum kunci single-instance, karena kuncinya terikat pada direktori itu.
if (test) app.setPath("userData", test.userDataDir);
app.setAppUserModelId("dev.testpulse.desktop");

const PLATFORM_NAMES: Record<string, string> = { win32: "Windows", darwin: "macOS", linux: "Linux" };

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let quitting = false;
  let win: BrowserWindow | null = null;
  let controller: AppController | null = null;

  const showWindow = () => {
    if (!win) return;
    // Mode test tidak boleh merebut fokus.
    if (test) return win.showInactive();
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  };

  app.on("second-instance", showWindow);
  // macOS: klik ikon Dock setelah jendela ditutup.
  app.on("activate", showWindow);
  app.on("before-quit", () => {
    quitting = true;
    controller?.stop();
  });
  // Aplikasi tray: tidak keluar walau tidak ada jendela terbuka.
  app.on("window-all-closed", () => {});

  void app.whenReady().then(() => {
    denyAllPermissions();
    const recorder = test?.recorder ?? null;
    const openExternal = (url: string) => {
      if (recorder) recorder.opened.push(url);
      else void shell.openExternal(url);
    };

    const tray = createTray({
      resourcesDir: join(app.getAppPath(), "resources"),
      recorder,
      actions: {
        openPath: (path) => controller?.openWeb({ path }),
        openApp: showWindow,
        openSettings: () => {
          showWindow();
          win?.webContents.send("open-settings");
        },
        setPaused: (pause) => controller?.setPaused(pause),
        quit: () => app.quit(),
      },
    });

    controller = createAppController({
      version: app.getVersion(),
      platformName: PLATFORM_NAMES[process.platform] ?? process.platform,
      userDataDir: app.getPath("userData"),
      tokenStore: createTokenStore({ safeStorage, userDataDir: app.getPath("userData") }),
      encryptionAvailable: safeStorage.isEncryptionAvailable(),
      autoStartSupported: autoStartSupported(process.platform),
      createApi: (baseUrl, token) => createApiClient(baseUrl, token),
      notifier: createNotifier({
        recorder,
        onClick: (path) => (path === null ? showWindow() : controller?.openWeb({ path })),
      }),
      tray,
      openExternal,
      // Mode test tidak boleh mengubah item login mesin pengembang.
      setAutoStart: (enabled) => {
        if (!test && autoStartSupported(process.platform)) app.setLoginItemSettings({ openAtLogin: enabled, args: ["--hidden"] });
      },
      sendState: (state) => {
        if (win && !win.isDestroyed()) win.webContents.send("state", state);
      },
      showWindow,
      recorder,
      test: test ? { pollMs: test.pollMs, token: test.token, baseUrl: test.baseUrl } : null,
      now: () => new Date(),
      log: (message) => console.warn(`[testpulse-desktop] ${message}`),
    });

    const ctrl = controller;
    const handle = createIpcHandler({
      "state:get": () => ctrl.viewState(),
      "auth:start": () => ctrl.startSignIn(),
      "auth:cancel": () => ctrl.cancelSignIn(),
      "auth:signOut": () => ctrl.signOut(),
      "settings:get": () => ctrl.settings(),
      "settings:set": (patch) => ctrl.setSettings(patch),
      "projects:list": () => ctrl.listProjects(),
      "app:openWeb": (payload) => ctrl.openWeb(payload),
    });
    for (const channel of IPC_CHANNELS) {
      ipcMain.handle(channel, (event, payload: unknown) => {
        // Hanya jendela aplikasi sendiri yang boleh memanggil.
        if (!win || event.sender !== win.webContents) throw new Error("Pengirim IPC tidak dikenal");
        return handle(channel, payload);
      });
    }

    win = createMainWindow({
      preloadPath: join(here, "../preload/index.cjs"),
      load: (w) =>
        !app.isPackaged && process.env.ELECTRON_RENDERER_URL
          ? w.loadURL(process.env.ELECTRON_RENDERER_URL)
          : w.loadFile(join(here, "../renderer/index.html")),
      show: Boolean(test) || !startsHidden(process.platform, process.argv, () => app.getLoginItemSettings().wasOpenedAtLogin),
      background: Boolean(test),
      shouldHideOnClose: () => !quitting,
    });

    ctrl.start();
    // Setelah laptop tidur, jangan menunggu sisa interval atau backoff.
    powerMonitor.on("resume", () => ctrl.pollNow());
    powerMonitor.on("unlock-screen", () => ctrl.pollNow());
  });
}
