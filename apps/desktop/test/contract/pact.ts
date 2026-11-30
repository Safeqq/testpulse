import path from "node:path";
import { MatchersV3, PactV4 } from "@pact-foundation/pact";

export const CONSUMER = "testpulse-desktop";
export const PROVIDER = "testpulse-api";

/** Pact ditulis ke `pacts/` di root repo (di-gitignore, dibuat ulang di CI), bersama pact consumer web dan reporter. */
export const PACTS_DIR = path.resolve(import.meta.dirname, "../../../../pacts");
export const PACT_FILE = path.join(PACTS_DIR, `${CONSUMER}-${PROVIDER}.json`);

/**
 * Token desktop tetap untuk kontrak (`tpd_` + 43 karakter base64url). Provider state menyimpan hash SHA-256 nilai
 * ini; nilai yang sama ada di apps/api/test/contract/states.ts.
 */
export const TESTPULSE_DESKTOP_TOKEN = "tpd_pact-desktop-token-for-contract-tests-A1B2C";
/** Berbentuk sah tetapi tidak terdaftar di provider. */
export const UNKNOWN_DESKTOP_TOKEN = "tpd_unknown-desktop-token-for-contract-test-Z9Y";
/** Rahasia kode device milik desktop; provider state menyimpan hash-nya. */
export const DEVICE_CODE = "pact-device-code";
export const BUDI = { id: "11111111-1111-4111-8111-111111111111", name: "Budi" };
export const RUN_ID = "66666666-6666-4666-8666-666666666666";
export const PROJECT_SLUG = "pact-project";
/** Cursor feed bertag (`feed|<id>|<ms>` base64url) dengan id 0: semua kejadian provider state ada setelahnya. */
export const FEED_CURSOR = Buffer.from(`feed|0|${Date.parse("2026-11-01T00:00:00.000Z")}`, "utf8").toString("base64url");

export const STATE = {
  deviceCodePending: "kode device ABCD-2345 menunggu persetujuan",
  deviceCodePolledJustNow: "kode device ABCD-2345 menunggu persetujuan dan baru saja di-poll",
  deviceCodeDenied: "kode device ABCD-2345 ditolak budi",
  deviceCodeApproved: "kode device ABCD-2345 disetujui budi",
  desktopConnected: "budi admin pact-project dan punya token desktop pact-desktop-token",
  feedWithEvents: "pact-project punya kejadian run gagal di main dan laporan crowd CR-1",
} as const;

export function createPact(): PactV4 {
  return new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir: PACTS_DIR, logLevel: "warn" });
}

export const errorBody = (code: string, message: string) => ({ error: { code, message: MatchersV3.like(message) } });
