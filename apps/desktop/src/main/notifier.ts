import { Notification } from "electron";
import type { RecordedNotification, Recorder } from "./test-hooks.js";

export interface Notifier {
  show(notification: RecordedNotification): void;
}

/** Notifikasi yang masih bisa diklik dari pusat notifikasi OS. */
const KEEP = 50;

/** Notifikasi sistem; klik membuka path (atau jendela aplikasi bila path null). Mode test hanya merekam. */
export function createNotifier(deps: { recorder: Recorder | null; onClick(path: string | null): void }): Notifier {
  // Tanpa referensi ini objeknya bisa dibuang garbage collector, dan klik di kemudian hari tidak berbuat apa-apa.
  const alive: Notification[] = [];
  return {
    show(notification) {
      if (deps.recorder) {
        deps.recorder.notifications.push(notification);
        return;
      }
      if (!Notification.isSupported()) return;
      const native = new Notification({ title: notification.title, body: notification.body });
      native.on("click", () => deps.onClick(notification.path));
      alive.push(native);
      if (alive.length > KEEP) alive.shift();
      native.show();
    },
  };
}
