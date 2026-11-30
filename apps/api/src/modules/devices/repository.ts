import { MAX_DESKTOP_TOKENS } from "@testpulse/shared";
import { and, desc, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { desktopTokens, deviceCodes, users } from "../../db/schema.js";
import { hashToken } from "../auth/domain/tokens.js";
import { deviceCodeDecision, pollOutcome } from "./domain/codes.js";

const PURGE_AFTER_MS = 24 * 3_600_000;

/** Menyimpan kode device baru dan menghapus kode yang dibuat lebih dari 24 jam lalu (spec Tahap 6 §3.2). */
export async function insertDeviceCode(
  db: Db,
  input: { deviceCodeHash: string; userCode: string; clientName: string; expiresAt: Date; now: Date },
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(deviceCodes).where(lt(deviceCodes.createdAt, new Date(input.now.getTime() - PURGE_AFTER_MS)));
    await tx.insert(deviceCodes).values({
      deviceCodeHash: input.deviceCodeHash,
      userCode: input.userCode,
      clientName: input.clientName,
      expiresAt: input.expiresAt,
      createdAt: input.now,
    });
  });
}

/** Kode yang masih menunggu keputusan dan belum kedaluwarsa (untuk halaman `/connect`). */
export async function findPendingCode(db: Db, userCode: string, now: Date) {
  const [row] = await db
    .select({ clientName: deviceCodes.clientName, expiresAt: deviceCodes.expiresAt })
    .from(deviceCodes)
    .where(and(eq(deviceCodes.userCode, userCode), eq(deviceCodes.status, "pending"), gt(deviceCodes.expiresAt, now)));
  return row ?? null;
}

export type DecideResult = { kind: "ok"; clientName: string } | { kind: "not_found" } | { kind: "limit" };

/**
 * Menyetujui atau menolak kode. Persetujuan memesan satu slot token: token aktif + kode yang sudah disetujui tetapi
 * belum ditukar tidak boleh melebihi MAX_DESKTOP_TOKENS. Kunci advisory per pengguna menyerialkan persetujuan
 * paralel pengguna yang sama agar hitungan itu tidak terlewati.
 */
export async function decideDeviceCode(
  db: Db,
  input: { userCode: string; userId: string; action: "approve" | "deny"; now: Date },
): Promise<DecideResult> {
  const { userCode, userId, action, now } = input;
  return db.transaction(async (tx): Promise<DecideResult> => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`desktop-tokens:${userId}`}, 0))`);
    const [row] = await tx
      .select()
      .from(deviceCodes)
      .where(and(eq(deviceCodes.userCode, userCode), inArray(deviceCodes.status, ["pending", "approved"])))
      .for("update");
    if (!row) return { kind: "not_found" };
    const decision = deviceCodeDecision(row, action, now);
    if (decision === "not_found") return { kind: "not_found" };

    if (decision === "approved") {
      const [{ active }] = (await tx.execute(sql`
        select (select count(*) from ${desktopTokens} where ${desktopTokens.userId} = ${userId} and ${desktopTokens.revokedAt} is null)
             + (select count(*) from ${deviceCodes} where ${deviceCodes.userId} = ${userId} and ${deviceCodes.status} = 'approved'
                and ${deviceCodes.expiresAt} > ${now})::int as active`)).rows as [{ active: number }];
      if (Number(active) >= MAX_DESKTOP_TOKENS) return { kind: "limit" };
    }
    await tx.update(deviceCodes).set({ status: decision, userId }).where(eq(deviceCodes.id, row.id));
    return { kind: "ok", clientName: row.clientName };
  });
}

export type ExchangeResult =
  | { kind: "pending" }
  | { kind: "slow_down" }
  | { kind: "denied" }
  | { kind: "expired" }
  | { kind: "issued"; token: string; tokenId: string; user: { id: string; name: string } };

/**
 * Menukar device code dengan token desktop. Baris kode dikunci `FOR UPDATE`, sehingga dua penukaran paralel atas kode
 * yang sama menghasilkan tepat satu token; yang kedua melihat status `consumed` (Review Focus 1).
 */
export async function exchangeDeviceCode(
  db: Db,
  input: { deviceCode: string; now: Date; newToken: () => string },
): Promise<ExchangeResult> {
  const { now } = input;
  return db.transaction(async (tx): Promise<ExchangeResult> => {
    const [row] = await tx.select().from(deviceCodes).where(eq(deviceCodes.deviceCodeHash, hashToken(input.deviceCode))).for("update");
    if (!row) return { kind: "expired" };
    const outcome = pollOutcome(row, now);
    if (outcome === "pending" || outcome === "slow_down") {
      await tx.update(deviceCodes).set({ lastPolledAt: now }).where(eq(deviceCodes.id, row.id));
      return { kind: outcome };
    }
    if (outcome === "denied" || outcome === "expired") return { kind: outcome };

    const [owner] = await tx.select({ id: users.id, name: users.name }).from(users).where(eq(users.id, row.userId!));
    if (!owner) return { kind: "expired" };
    const token = input.newToken();
    const [created] = await tx
      .insert(desktopTokens)
      .values({ userId: owner.id, tokenHash: hashToken(token), name: row.clientName, createdAt: now })
      .returning({ id: desktopTokens.id });
    await tx.update(deviceCodes).set({ status: "consumed", lastPolledAt: now }).where(eq(deviceCodes.id, row.id));
    return { kind: "issued", token, tokenId: created!.id, user: owner };
  });
}

export async function listActiveDesktopTokens(db: Db, userId: string) {
  return db
    .select({ id: desktopTokens.id, name: desktopTokens.name, createdAt: desktopTokens.createdAt, lastUsedAt: desktopTokens.lastUsedAt })
    .from(desktopTokens)
    .where(and(eq(desktopTokens.userId, userId), isNull(desktopTokens.revokedAt)))
    .orderBy(desc(desktopTokens.createdAt), desc(desktopTokens.id));
}

/** Mencabut token aktif milik `userId`; false bila tidak ada (token orang lain atau sudah dicabut). */
export async function revokeDesktopToken(db: Db, userId: string, tokenId: string, now: Date): Promise<boolean> {
  const rows = await db
    .update(desktopTokens)
    .set({ revokedAt: now })
    .where(and(eq(desktopTokens.id, tokenId), eq(desktopTokens.userId, userId), isNull(desktopTokens.revokedAt)))
    .returning({ id: desktopTokens.id });
  return rows.length > 0;
}

export async function findActiveDesktopToken(db: Db, tokenHash: string) {
  const [row] = await db
    .select({ tokenId: desktopTokens.id, lastUsedAt: desktopTokens.lastUsedAt, userId: users.id, name: users.name })
    .from(desktopTokens)
    .innerJoin(users, eq(users.id, desktopTokens.userId))
    .where(and(eq(desktopTokens.tokenHash, tokenHash), isNull(desktopTokens.revokedAt)));
  return row ? { tokenId: row.tokenId, lastUsedAt: row.lastUsedAt, user: { id: row.userId, name: row.name } } : null;
}

export async function touchDesktopToken(db: Db, tokenId: string, now: Date): Promise<void> {
  await db.update(desktopTokens).set({ lastUsedAt: now }).where(eq(desktopTokens.id, tokenId));
}
