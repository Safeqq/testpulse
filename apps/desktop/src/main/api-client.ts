import {
  NOTIFICATION_KINDS,
  desktopProjectDto,
  desktopSummaryDto,
  deviceCodeDto,
  feedPageDto,
  type DesktopProjectDto,
  type DesktopSummaryDto,
  type DeviceCodeDto,
} from "@testpulse/shared";
import { z } from "zod";
import { interpretTokenResponse, type TokenPollResult } from "../core/device-login.js";
import type { FeedResult } from "../core/poller.js";

export type ApiResult<T> = { kind: "ok"; data: T } | { kind: "unauthorized" } | { kind: "error" };

/** API di paket gratis tidur saat idle dan butuh 30 sampai 60 detik untuk bangun (docs/deploy.md). */
const TIMEOUT_MS = 65_000;
/**
 * Halaman feed dengan jenis kejadian yang belum dikenal versi ini dilewati. Aplikasi yang terpasang tidak memperbarui
 * diri, jadi jenis baru di server tidak boleh membuatnya "tidak terhubung".
 */
const tolerantFeedPageDto = z.preprocess((body) => {
  const events = (body as { events?: unknown } | null)?.events;
  if (!Array.isArray(events)) return body;
  const known = (event: unknown) => {
    const kind = (event as { kind?: unknown } | null)?.kind;
    return typeof kind !== "string" || (NOTIFICATION_KINDS as readonly string[]).includes(kind);
  };
  return { ...(body as object), events: events.filter(known) };
}, feedPageDto);
const projectsDto = z.array(desktopProjectDto);

export interface ApiClient {
  createDeviceCode(clientName: string): Promise<ApiResult<DeviceCodeDto>>;
  exchange(deviceCode: string): Promise<TokenPollResult>;
  feed(cursor: string | null): Promise<FeedResult>;
  summary(): Promise<ApiResult<DesktopSummaryDto>>;
  projects(): Promise<ApiResult<DesktopProjectDto[]>>;
  /** true bila token pasti sudah tidak berlaku di server; false bila server tidak terjangkau atau galat. */
  signOut(): Promise<boolean>;
}

/** Klien HTTP proses main. Setiap respons diperiksa dengan schema bersama; yang tidak cocok dianggap galat. */
export function createApiClient(baseUrl: string, token: () => string | null, fetchImpl: typeof fetch = fetch): ApiClient {
  async function send(method: string, path: string, opts: { auth: boolean; body?: unknown }): Promise<{ status: number; body: unknown }> {
    const headers: Record<string, string> = { accept: "application/json" };
    if (opts.auth) headers.authorization = `Bearer ${token()}`;
    if (opts.body !== undefined) headers["content-type"] = "application/json";
    const res = await fetchImpl(`${baseUrl}/api/v1${path}`, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await res.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    return { status: res.status, body };
  }

  async function read<T>(method: string, path: string, schema: z.ZodType<T>, opts: { auth: boolean; body?: unknown }): Promise<ApiResult<T>> {
    if (opts.auth && token() === null) return { kind: "unauthorized" };
    try {
      const res = await send(method, path, opts);
      if (res.status === 401) return { kind: "unauthorized" };
      if (res.status < 200 || res.status >= 300) return { kind: "error" };
      const parsed = schema.safeParse(res.body);
      return parsed.success ? { kind: "ok", data: parsed.data } : { kind: "error" };
    } catch {
      return { kind: "error" };
    }
  }

  /** `badCursor`: server menolak cursor (400), bukan galat jaringan. */
  async function feedOnce(cursor: string | null): Promise<{ result: FeedResult; badCursor: boolean }> {
    if (token() === null) return { result: { kind: "unauthorized" }, badCursor: false };
    try {
      const res = await send("GET", `/desktop/feed${cursor === null ? "" : `?cursor=${encodeURIComponent(cursor)}`}`, { auth: true });
      if (res.status === 401) return { result: { kind: "unauthorized" }, badCursor: false };
      if (res.status !== 200) return { result: { kind: "error" }, badCursor: res.status === 400 };
      const parsed = tolerantFeedPageDto.safeParse(res.body);
      return { result: parsed.success ? { kind: "ok", page: parsed.data } : { kind: "error" }, badCursor: false };
    } catch {
      return { result: { kind: "error" }, badCursor: false };
    }
  }

  return {
    createDeviceCode: (clientName) => read("POST", "/devices/codes", deviceCodeDto, { auth: false, body: { clientName } }),

    async exchange(deviceCode) {
      try {
        const res = await send("POST", "/devices/token", { auth: false, body: { deviceCode } });
        return interpretTokenResponse(res.status, res.body);
      } catch {
        return { type: "retry" };
      }
    },

    async feed(cursor) {
      const first = await feedOnce(cursor);
      // Cursor yang ditolak server (berkas state rusak) diganti cursor terbaru, supaya polling tidak macet selamanya.
      if (first.badCursor && cursor !== null) return (await feedOnce(null)).result;
      return first.result;
    },

    summary: () => read("GET", "/desktop/summary", desktopSummaryDto, { auth: true }),
    projects: () => read("GET", "/desktop/projects", projectsDto, { auth: true }),

    async signOut() {
      if (token() === null) return true;
      try {
        const { status } = await send("DELETE", "/desktop/session", { auth: true });
        return status === 204 || status === 401;
      } catch {
        // Keluar tetap berjalan di desktop walau server tidak terjangkau; token lokal dihapus pemanggil.
        return false;
      }
    },
  };
}
