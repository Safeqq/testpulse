import type { DesktopProjectDto } from "@testpulse/shared";
import type { ConnectionStatus } from "../core/tray-state.js";
import type { DesktopSettings } from "../core/settings.js";
import type { SettingsPatch } from "../main/ipc.js";

export type SignInPhase = "idle" | "starting" | "waiting" | "expired" | "denied" | "error";

/** Keadaan yang dikirim proses main ke renderer setiap kali berubah. */
export interface ViewState {
  version: string;
  status: ConnectionStatus;
  user: { id: string; name: string } | null;
  signIn: { phase: SignInPhase; userCode: string | null; message: string | null };
  /** false: safeStorage tidak tersedia, token hanya disimpan di memori. */
  encryptionAvailable: boolean;
  /** false di Linux: Electron tidak bisa mendaftarkan aplikasi untuk mulai bersama komputer. */
  autoStartSupported: boolean;
  settings: DesktopSettings;
}

export type ProjectsResult = { ok: true; projects: DesktopProjectDto[] } | { ok: false; message: string };
export type SettingsResult = { ok: true; settings: DesktopSettings } | { ok: false; message: string };

/** API sempit yang diekspos preload sebagai `window.testpulse`. */
export interface DesktopApi {
  getState(): Promise<ViewState>;
  onState(listener: (state: ViewState) => void): () => void;
  /** Menu tray "Pengaturan" meminta renderer membuka layar pengaturan. */
  onOpenSettings(listener: () => void): () => void;
  startSignIn(): Promise<void>;
  cancelSignIn(): Promise<void>;
  signOut(): Promise<void>;
  getSettings(): Promise<DesktopSettings>;
  setSettings(patch: SettingsPatch): Promise<SettingsResult>;
  listProjects(): Promise<ProjectsResult>;
  openWeb(path: string): Promise<{ opened: boolean }>;
}
