import { randomBytes } from "node:crypto";
import { DEVICE_POLL_INTERVAL_SECONDS, USER_CODE_ALPHABET } from "@testpulse/shared";

// Aturan device login Tahap 6 (spec §3): kode pengguna dan status kode device sebagai fungsi murni.

export type DeviceCodeStatus = "pending" | "approved" | "denied" | "consumed";

const CODE_LENGTH = 8;

/**
 * Kode pengguna acak `XXXX-XXXX` dari alfabet tanpa karakter yang mirip. Alfabet berisi 32 karakter dan 256 habis
 * dibagi 32, jadi `byte % 32` memberi peluang yang sama untuk setiap karakter (tanpa bias modulo).
 */
export function generateUserCode(random: (n: number) => Buffer = randomBytes): string {
  const chars = [...random(CODE_LENGTH)].map((byte) => USER_CODE_ALPHABET[byte % USER_CODE_ALPHABET.length]!);
  return `${chars.slice(0, 4).join("")}-${chars.slice(4).join("")}`;
}

/** Kode dari pengguna (huruf kecil, spasi, tanda hubung bebas) → bentuk kanonik `XXXX-XXXX`, atau null. */
export function normalizeUserCode(input: string): string | null {
  const compact = input.toUpperCase().replace(/[\s-]/g, "");
  if (compact.length !== CODE_LENGTH) return null;
  for (const ch of compact) if (!USER_CODE_ALPHABET.includes(ch)) return null;
  return `${compact.slice(0, 4)}-${compact.slice(4)}`;
}

/** Keputusan pengguna di web: hanya kode pending yang belum kedaluwarsa bisa disetujui atau ditolak. */
export function deviceCodeDecision(
  row: { status: DeviceCodeStatus; expiresAt: Date },
  action: "approve" | "deny",
  now: Date,
): "approved" | "denied" | "not_found" {
  if (row.status !== "pending" || row.expiresAt.getTime() <= now.getTime()) return "not_found";
  return action === "approve" ? "approved" : "denied";
}

/** Hasil satu polling penukaran kode oleh aplikasi desktop (spec §3.1 langkah 4). */
export function pollOutcome(
  row: { status: DeviceCodeStatus; expiresAt: Date; lastPolledAt: Date | null },
  now: Date,
  intervalSeconds: number = DEVICE_POLL_INTERVAL_SECONDS,
): "pending" | "slow_down" | "denied" | "expired" | "issue" {
  if (row.expiresAt.getTime() <= now.getTime() || row.status === "consumed") return "expired";
  if (row.status === "denied") return "denied";
  if (row.status === "approved") return "issue";
  if (row.lastPolledAt && now.getTime() - row.lastPolledAt.getTime() < intervalSeconds * 1000) return "slow_down";
  return "pending";
}
