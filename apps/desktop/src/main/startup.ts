/** Electron hanya bisa mendaftarkan aplikasi untuk mulai bersama komputer di Windows dan macOS. */
export function autoStartSupported(platform: NodeJS.Platform): boolean {
  return platform === "win32" || platform === "darwin";
}

/**
 * Dimulai oleh sistem, bukan oleh pengguna: jendela tidak ditampilkan. Item login macOS tidak membawa argumen, jadi di
 * sana tandanya dibaca dari sistem.
 */
export function startsHidden(platform: NodeJS.Platform, argv: string[], openedAtLogin: () => boolean): boolean {
  return argv.includes("--hidden") || (platform === "darwin" && openedAtLogin());
}
