import { Menu, Tray, nativeImage } from "electron";
import { join } from "node:path";
import type { TrayModel } from "../core/tray-state.js";
import type { Recorder } from "./test-hooks.js";

export interface TrayActions {
  openPath(path: string): void;
  openApp(): void;
  openSettings(): void;
  setPaused(pause: boolean): void;
  quit(): void;
}

export interface AppTray {
  update(model: TrayModel, paused: boolean): void;
  destroy(): void;
}

/** Ikon dan menu tray dari `trayModel` (spec §8.2). Mode test merekam model alih-alih membuat tray sistem. */
export function createTray(deps: { resourcesDir: string; recorder: Recorder | null; actions: TrayActions }): AppTray {
  if (deps.recorder) {
    const recorder = deps.recorder;
    return {
      update(model) {
        recorder.tray = model;
      },
      destroy() {},
    };
  }

  const icon = (model: TrayModel) => nativeImage.createFromPath(join(deps.resourcesDir, `tray-${model.icon}${model.badge ? "-badge" : ""}.png`));
  let tray: Tray | null = null;

  return {
    update(model, paused) {
      if (tray === null) {
        tray = new Tray(icon(model));
        tray.on("click", () => deps.actions.openApp());
      } else {
        tray.setImage(icon(model));
      }
      tray.setToolTip(model.tooltip);
      const { actions } = deps;
      tray.setContextMenu(
        Menu.buildFromTemplate([
          ...model.items.map((item) => ({ label: item.label, click: () => actions.openPath(item.path) })),
          ...(model.items.length > 0 ? [{ type: "separator" as const }] : []),
          { label: "Buka TestPulse", click: () => actions.openPath("/") },
          { label: "Pengaturan", click: () => actions.openSettings() },
          { label: paused ? "Lanjutkan notifikasi" : "Jeda notifikasi 1 jam", click: () => actions.setPaused(!paused) },
          { type: "separator" },
          { label: "Keluar", click: () => actions.quit() },
        ]),
      );
    },
    destroy() {
      tray?.destroy();
      tray = null;
    },
  };
}
