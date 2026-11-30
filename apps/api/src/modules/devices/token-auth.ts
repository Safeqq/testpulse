import type { FastifyRequest } from "fastify";
import { AppError } from "../../http/errors.js";
import type { Db } from "../../db/client.js";
import { generateToken, hashToken } from "../auth/domain/tokens.js";
import { parseBearer } from "../tokens/auth.js";
import { findActiveDesktopToken, touchDesktopToken } from "./repository.js";

/** `tpd_` + 32 byte acak base64url (43 karakter). Format yang salah ditolak tanpa menyentuh DB. */
export const DESKTOP_TOKEN_PATTERN = /^tpd_[A-Za-z0-9_-]{43}$/;
/** `lastUsedAt` hanya ditulis bila kosong atau lebih tua dari ini, supaya polling tiap menit tidak menulis tiap kali. */
const TOUCH_AFTER_MS = 60_000;

export interface DesktopAuth {
  tokenId: string;
  user: { id: string; name: string };
}

declare module "fastify" {
  interface FastifyRequest {
    /** Diisi oleh preHandler `requireDesktopToken` (hanya di endpoint `/desktop/*`). */
    desktop?: DesktopAuth;
  }
}

export function generateDesktopToken(): string {
  return `tpd_${generateToken()}`;
}

/**
 * Mengautentikasi `Authorization: Bearer tpd_...`. Hanya token aktif (belum dicabut) yang diterima; pencocokan lewat
 * hash SHA-256 pada unique index. Cookie sesi tidak dipakai di sini (spec Tahap 6 §4).
 */
export async function authenticateDesktopToken(db: Db, authorization: string | undefined, now: Date): Promise<DesktopAuth | null> {
  const raw = parseBearer(authorization);
  if (raw === null || !DESKTOP_TOKEN_PATTERN.test(raw)) return null;
  const found = await findActiveDesktopToken(db, hashToken(raw));
  if (!found) return null;
  if (found.lastUsedAt === null || now.getTime() - found.lastUsedAt.getTime() >= TOUCH_AFTER_MS) {
    await touchDesktopToken(db, found.tokenId, now);
  }
  return { tokenId: found.tokenId, user: found.user };
}

/** preHandler untuk endpoint `/desktop/*`: mengisi `req.desktop` atau 401 UNAUTHENTICATED. */
export async function requireDesktopToken(req: FastifyRequest): Promise<void> {
  const auth = await authenticateDesktopToken(req.server.db, req.headers.authorization, req.server.now());
  if (!auth) throw new AppError(401, "UNAUTHENTICATED", "Token desktop tidak berlaku. Masuk lagi dari aplikasi desktop.");
  req.desktop = auth;
}
