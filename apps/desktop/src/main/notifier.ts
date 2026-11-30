import { Notification } from "electron";
import type { RecordedNotification, Recorder } from "./test-hooks.js";

export interface Notifier {
  show(notification: RecordedNotification): void;
}

/** Notifikasi sistem; klik membuka path (atau jendela aplikasi bila path null). Mode test hanya merekam. */
export function createNotifier(deps: { recorder: Recorder | null; onClick(path: string | null): void }): Notifier {
  return {
    show(notification) {
      if (deps.recorder) {
        deps.recorder.notifications.push(notification);
        return;
      }
      if (!Notification.isSupported()) return;
      const native = new Notification({ title: notification.title, body: notification.body });
      native.on("click", () => deps.onClick(notification.path));
      native.show();
    },
  };
}
