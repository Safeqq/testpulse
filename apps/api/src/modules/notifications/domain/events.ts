import { NOTIFICATION_RETENTION_DAYS } from "@testpulse/shared";
import { TIME, decodeCursor, encodeCursor, type CursorPart } from "../../crowd/cursor.js";

// Aturan kejadian notifikasi Tahap 6 (spec §5) sebagai fungsi murni.

export type RunStatus = "passed" | "failed";

const DAY_MS = 86_400_000;
const MAX_FLAKY_NAMES = 5;
const FEED_TAG = "feed";

/** Run gagal bila ada test yang gagal; test flaky yang akhirnya lulus tidak dihitung gagal (ADR 0004). */
export function runStatus(totals: { failed: number }): RunStatus {
  return totals.failed > 0 ? "failed" : "passed";
}

/** Kejadian dari perubahan status run di satu branch; hanya perubahan yang memunculkan kejadian (spec §5.2). */
export function runTransition(previous: RunStatus | null, current: RunStatus): "run_failed" | "run_recovered" | null {
  if (current === "failed") return previous === "failed" ? null : "run_failed";
  return previous === "failed" ? "run_recovered" : null;
}

/**
 * Test flaky di run ini yang tidak punya hasil flaky lain di branch yang sama dalam 30 hari sebelumnya; null bila tidak
 * ada. Nama (maks. 5) dalam format `suite › nama`, terurut.
 */
export function newFlakyTests(
  current: ReadonlyArray<{ testCaseId: string; suite: string; name: string }>,
  flakyInLast30Days: ReadonlySet<string>,
): { count: number; names: string[] } | null {
  const fresh = new Map<string, string>();
  for (const test of current) {
    if (!flakyInLast30Days.has(test.testCaseId)) fresh.set(test.testCaseId, `${test.suite} › ${test.name}`);
  }
  if (fresh.size === 0) return null;
  const names = [...fresh.values()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).slice(0, MAX_FLAKY_NAMES);
  return { count: fresh.size, names };
}

export function retentionCutoff(now: Date): Date {
  return new Date(now.getTime() - NOTIFICATION_RETENTION_DAYS * DAY_MS);
}

/** Cursor yang lebih tua dari masa retensi: sebagian kejadian mungkin sudah dihapus. */
export function isGap(cursorAt: Date, now: Date): boolean {
  return cursorAt.getTime() < retentionCutoff(now).getTime();
}

/** Id bigserial kanonis (tanpa nol di depan), disimpan sebagai string agar tidak kehilangan presisi. */
const BIG_ID: CursorPart<string> = { parse: (raw) => (/^(0|[1-9][0-9]{0,18})$/.test(raw) ? raw : null) };

export function encodeFeedCursor(id: bigint | string, at: Date): string {
  return encodeCursor(FEED_TAG, [String(id), at.getTime()]);
}

export function decodeFeedCursor(raw: string): { id: string; at: Date } | null {
  const parts = decodeCursor(FEED_TAG, raw, [BIG_ID, TIME] as const);
  return parts ? { id: parts[0], at: new Date(parts[1]) } : null;
}
