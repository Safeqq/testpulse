import { randomBytes } from "node:crypto";
import {
  DEVICE_APPROVALS_PER_HOUR,
  DEVICE_CODE_TTL_SECONDS,
  DEVICE_POLL_INTERVAL_SECONDS,
  MAX_DESKTOP_TOKENS,
  createDeviceCodeBody,
  deviceTokenBody,
  type DesktopTokenDto,
  type DeviceApprovalDto,
  type DeviceCodeDto,
  type DeviceCodeInfoDto,
  type DeviceTokenDto,
} from "@testpulse/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { AppConfig } from "../../config.js";
import { isUniqueViolation } from "../../db/errors.js";
import { AppError } from "../../http/errors.js";
import { isUuid } from "../../http/uuid.js";
import { parseOrThrow } from "../../http/validate.js";
import { hashToken } from "../auth/domain/tokens.js";
import { loadUser, requireUser } from "../auth/service.js";
import { LruCache } from "../results/lru-cache.js";
import { generateUserCode, normalizeUserCode } from "./domain/codes.js";
import {
  decideDeviceCode,
  exchangeDeviceCode,
  findPendingCode,
  insertDeviceCode,
  listActiveDesktopTokens,
  revokeDesktopToken,
} from "./repository.js";
import { generateDesktopToken } from "./token-auth.js";

const HOUR_MS = 3_600_000;
const USER_CODE_ATTEMPTS = 5;

const codeNotFound = () => new AppError(404, "DEVICE_CODE_NOT_FOUND", "Kode tidak ditemukan atau sudah kedaluwarsa");
const tokenNotFound = () => new AppError(404, "DESKTOP_TOKEN_NOT_FOUND", "Aplikasi desktop tidak ditemukan");

const EXCHANGE_ERRORS = {
  pending: ["AUTHORIZATION_PENDING", "Menunggu persetujuan di browser"],
  slow_down: ["SLOW_DOWN", "Terlalu sering memeriksa; perlambat polling"],
  denied: ["ACCESS_DENIED", "Permintaan masuk ditolak"],
  expired: ["EXPIRED_TOKEN", "Kode sudah kedaluwarsa atau sudah dipakai; mulai lagi dari aplikasi desktop"],
} as const;

/**
 * Device login dan token desktop (spec Tahap 6 §3–4). Desktop memakai endpoint anonim `POST /devices/codes` dan
 * `POST /devices/token`; pengguna menyetujui kode di web dengan sesi cookie.
 */
export async function deviceRoutes(app: FastifyInstance, config: AppConfig): Promise<void> {
  const loginRequired = { preHandler: [loadUser, requireUser] };
  // Pembuatan kode dibatasi per IP. Penukaran tidak: desktop mem-polling tiap 5 detik (melebihi batas production
  // 10/menit), dan device code 32 byte tidak bisa ditebak.
  const rateLimited = { rateLimit: { max: config.rateLimitMax, timeWindow: "1 minute" } };

  // Percobaan kode per pengguna (lookup, setujui, tolak) dalam jendela 1 jam: menahan tebakan kode pengguna.
  const attempts = new LruCache<string, { windowStart: number; count: number }>(10_000);
  function countAttempt(req: FastifyRequest): void {
    const now = app.now().getTime();
    const userId = req.user!.id;
    const current = attempts.get(userId);
    const entry = !current || now - current.windowStart >= HOUR_MS ? { windowStart: now, count: 0 } : current;
    entry.count += 1;
    attempts.set(userId, entry);
    if (entry.count > DEVICE_APPROVALS_PER_HOUR) {
      throw new AppError(429, "RATE_LIMITED", "Terlalu banyak percobaan kode; coba lagi nanti");
    }
  }

  app.post("/devices/codes", { config: rateLimited }, async (req, reply) => {
    const { clientName } = parseOrThrow(createDeviceCodeBody, req.body);
    const now = app.now();
    const deviceCode = randomBytes(32).toString("base64url");
    for (let attempt = 1; ; attempt++) {
      const userCode = generateUserCode();
      try {
        await insertDeviceCode(app.db, {
          deviceCodeHash: hashToken(deviceCode),
          userCode,
          clientName,
          expiresAt: new Date(now.getTime() + DEVICE_CODE_TTL_SECONDS * 1000),
          now,
        });
      } catch (err) {
        // Kode pengguna yang sama sedang aktif (sangat jarang): buat kode lain.
        if (isUniqueViolation(err) && attempt < USER_CODE_ATTEMPTS) continue;
        throw err;
      }
      const body: DeviceCodeDto = {
        deviceCode,
        userCode,
        verificationUrl: `${config.appOrigin}/connect?code=${userCode}`,
        expiresIn: DEVICE_CODE_TTL_SECONDS,
        interval: DEVICE_POLL_INTERVAL_SECONDS,
      };
      return reply.status(201).send(body);
    }
  });

  app.get<{ Params: { userCode: string } }>("/devices/codes/:userCode", loginRequired, async (req): Promise<DeviceCodeInfoDto> => {
    countAttempt(req);
    const userCode = normalizeUserCode(req.params.userCode);
    if (!userCode) throw codeNotFound();
    const row = await findPendingCode(app.db, userCode, app.now());
    if (!row) throw codeNotFound();
    return { clientName: row.clientName, expiresAt: row.expiresAt.toISOString() };
  });

  for (const action of ["approve", "deny"] as const) {
    app.post<{ Params: { userCode: string } }>(`/devices/codes/:userCode/${action}`, loginRequired, async (req, reply) => {
      countAttempt(req);
      const userCode = normalizeUserCode(req.params.userCode);
      if (!userCode) throw codeNotFound();
      const result = await decideDeviceCode(app.db, { userCode, userId: req.user!.id, action, now: app.now() });
      if (result.kind === "not_found") throw codeNotFound();
      if (result.kind === "limit") {
        throw new AppError(
          409,
          "DESKTOP_TOKEN_LIMIT",
          `Maksimal ${MAX_DESKTOP_TOKENS} aplikasi desktop terhubung. Cabut yang lama di halaman akun.`,
        );
      }
      if (action === "deny") return reply.status(204).send();
      const body: DeviceApprovalDto = { clientName: result.clientName };
      return body;
    });
  }

  app.post("/devices/token", async (req): Promise<DeviceTokenDto> => {
    const { deviceCode } = parseOrThrow(deviceTokenBody, req.body);
    const result = await exchangeDeviceCode(app.db, { deviceCode, now: app.now(), newToken: generateDesktopToken });
    if (result.kind !== "issued") {
      const [code, message] = EXCHANGE_ERRORS[result.kind];
      throw new AppError(400, code, message);
    }
    return { token: result.token, tokenId: result.tokenId, user: result.user };
  });

  app.get("/me/desktop-tokens", loginRequired, async (req): Promise<DesktopTokenDto[]> => {
    const rows = await listActiveDesktopTokens(app.db, req.user!.id);
    return rows.map((t) => ({
      id: t.id,
      name: t.name,
      createdAt: t.createdAt.toISOString(),
      lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
    }));
  });

  app.delete<{ Params: { id: string } }>("/me/desktop-tokens/:id", loginRequired, async (req, reply) => {
    if (!isUuid(req.params.id)) throw tokenNotFound();
    const revoked = await revokeDesktopToken(app.db, req.user!.id, req.params.id, app.now());
    if (!revoked) throw tokenNotFound();
    return reply.status(204).send();
  });
}
