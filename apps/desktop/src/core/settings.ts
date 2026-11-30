import { z } from "zod";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

function isAllowedBaseUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return url.protocol === "https:" || (url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname));
}

/** baseUrl wajib https, kecuali localhost dan 127.0.0.1 (spec §8.2); disimpan sebagai origin. */
export const baseUrlSchema = z
  .string()
  .refine(isAllowedBaseUrl)
  .transform((value) => new URL(value).origin);

export const desktopSettingsSchema = z.object({
  baseUrl: baseUrlSchema.default("https://testpulse-d2p.pages.dev"),
  /** null = semua project tempat pengguna menjadi anggota. */
  watchedProjects: z.array(z.string()).nullable().default(null),
  kinds: z
    .object({ runs: z.boolean().default(true), flaky: z.boolean().default(true), crowd: z.boolean().default(true) })
    .default({ runs: true, flaky: true, crowd: true }),
  pollSeconds: z.number().int().min(30).max(900).default(60),
  autoStart: z.boolean().default(false),
  pausedUntil: z.iso.datetime().nullable().default(null),
});
export type DesktopSettings = z.infer<typeof desktopSettingsSchema>;

export const DEFAULT_SETTINGS: DesktopSettings = desktopSettingsSchema.parse({});

/**
 * Membaca pengaturan dari isi berkas (string JSON) atau objek. Berkas belum ada → default tanpa peringatan;
 * berkas rusak atau tidak valid → default dengan peringatan untuk log (spec §8.2).
 */
export function parseSettings(raw: unknown): { settings: DesktopSettings; warning: string | null } {
  if (raw === undefined || raw === null) return { settings: DEFAULT_SETTINGS, warning: null };
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return { settings: DEFAULT_SETTINGS, warning: "Berkas pengaturan rusak; memakai pengaturan bawaan." };
    }
  }
  const parsed = desktopSettingsSchema.safeParse(value);
  if (!parsed.success) {
    // Hanya nama field yang disebut, bukan nilainya.
    const fields = parsed.error.issues.map((issue) => issue.path.join(".") || "(akar)").join(", ");
    return { settings: DEFAULT_SETTINGS, warning: `Pengaturan tidak valid (${fields}); memakai pengaturan bawaan.` };
  }
  return { settings: parsed.data, warning: null };
}
