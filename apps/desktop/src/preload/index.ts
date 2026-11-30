import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type { DesktopApi, ViewState } from "./api.js";

// Setiap pemanggilan divalidasi ulang di proses main (ipc.ts); preload hanya meneruskan.
const api: DesktopApi = {
  getState: () => ipcRenderer.invoke("state:get"),
  onState(listener) {
    const handler = (_event: IpcRendererEvent, state: ViewState) => listener(state);
    ipcRenderer.on("state", handler);
    return () => {
      ipcRenderer.off("state", handler);
    };
  },
  onOpenSettings(listener) {
    const handler = () => listener();
    ipcRenderer.on("open-settings", handler);
    return () => {
      ipcRenderer.off("open-settings", handler);
    };
  },
  startSignIn: () => ipcRenderer.invoke("auth:start"),
  cancelSignIn: () => ipcRenderer.invoke("auth:cancel"),
  signOut: () => ipcRenderer.invoke("auth:signOut"),
  getSettings: () => ipcRenderer.invoke("settings:get"),
  setSettings: (patch) => ipcRenderer.invoke("settings:set", patch),
  listProjects: () => ipcRenderer.invoke("projects:list"),
  openWeb: (path) => ipcRenderer.invoke("app:openWeb", { path }),
};

contextBridge.exposeInMainWorld("testpulse", api);
