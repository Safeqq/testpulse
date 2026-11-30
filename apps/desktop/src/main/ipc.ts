import { z } from "zod";
import { baseUrlSchema } from "../core/settings.js";
import { resolveWebUrl } from "../core/urls.js";

const none = z.undefined();

/** Perubahan pengaturan dari renderer; `pausedUntil` hanya diubah lewat tray. */
export const settingsPatchSchema = z
  .object({
    baseUrl: baseUrlSchema,
    watchedProjects: z.array(z.string().max(200)).max(500).nullable(),
    kinds: z.object({ runs: z.boolean(), flaky: z.boolean(), crowd: z.boolean() }).partial().strict(),
    pollSeconds: z.number().int().min(30).max(900),
    autoStart: z.boolean(),
  })
  .partial()
  .strict();
export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

/** Setiap kanal IPC dan schema payload-nya (spec §8.3: pesan tanpa schema yang cocok ditolak). */
export const ipcSchemas = {
  "state:get": none,
  "auth:start": none,
  "auth:cancel": none,
  "auth:signOut": none,
  "settings:get": none,
  "settings:set": settingsPatchSchema,
  "projects:list": none,
  "app:openWeb": z.object({ path: z.string().max(2048) }).strict(),
} as const;

export type IpcChannel = keyof typeof ipcSchemas;
export const IPC_CHANNELS = Object.keys(ipcSchemas) as IpcChannel[];

export type IpcHandlers = {
  [K in IpcChannel]: (payload: z.output<(typeof ipcSchemas)[K]>) => unknown;
};

/** Validasi kanal dan payload sebelum handler dipanggil; yang tidak cocok ditolak. */
export function createIpcHandler(handlers: IpcHandlers): (channel: string, payload: unknown) => Promise<unknown> {
  return async (channel, payload) => {
    if (!Object.hasOwn(ipcSchemas, channel)) throw new Error(`Kanal IPC tidak dikenal: ${channel}`);
    const key = channel as IpcChannel;
    const parsed = ipcSchemas[key].safeParse(payload);
    if (!parsed.success) throw new Error(`Payload IPC tidak valid untuk ${channel}`);
    const handler = handlers[key] as (payload: unknown) => unknown;
    return handler(parsed.data);
  };
}

/** `app:openWeb`: hanya path yang lolos resolveWebUrl (origin baseUrl) yang dibuka. */
export function openWebHandler(deps: { baseUrl(): string; open(url: string): void }): (payload: { path: string }) => { opened: boolean } {
  return ({ path }) => {
    const url = resolveWebUrl(deps.baseUrl(), path);
    if (url === null) return { opened: false };
    deps.open(url);
    return { opened: true };
  };
}
