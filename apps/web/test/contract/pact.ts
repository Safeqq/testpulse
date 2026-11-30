import path from "node:path";
import { MatchersV3, PactV4, type V3MockServer } from "@pact-foundation/pact";
import { createApiClient, type ApiClient } from "../../src/lib/api.js";

export const CONSUMER = "testpulse-web";
export const PROVIDER = "testpulse-api";

/** Pact ditulis ke `pacts/` di root repo (di-gitignore, dibuat ulang di CI). */
export const PACTS_DIR = path.resolve(import.meta.dirname, "../../../../pacts");
export const PACT_FILE = path.join(PACTS_DIR, `${CONSUMER}-${PROVIDER}.json`);

/** Token sesi palsu; provider mengganti dengan token sesi asli milik user pada provider state. */
export const SESSION_COOKIE = "tp_session=pact-token";

// Id tetap yang dibuat provider state; dipakai di path request.
export const BUDI_ID = "11111111-1111-4111-8111-111111111111";
export const SARI_ID = "22222222-2222-4222-8222-222222222222";
export const INVITATION_ID = "33333333-3333-4333-8333-333333333333";
// Run, test case, dan token CI yang dibuat provider state (hasil/Token CI Tahap 2).
export const RUN_ID = "66666666-6666-4666-8666-666666666666";
export const MISSING_RUN_ID = "77777777-7777-4777-8777-777777777777";
export const TEST_CASE_ID = "88888888-8888-4888-8888-888888888888";
export const TOKEN_ID = "99999999-9999-4999-8999-999999999999";
export const OWNER_ID = "55555555-5555-4555-8555-555555555555";
// Bug tracker & perbandingan (Tahap 3): id harus UUID v4 sah karena schema shared memakai z.uuid() yang ketat.
export const COMMENT_ID = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";
export const MISSING_COMMENT_ID = "eeeeeeee-eeee-4eee-aeee-eeeeeeeeeeee";
export const BASE_RUN_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
export const TARGET_RUN_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
export const REGRESSION_TEST_ID = "ffffffff-ffff-4fff-8fff-ffffffffffff";
// Nomor bug tetap yang dibuat provider state.
export const BUG_NUMBER = 1;
export const CLOSED_BUG_NUMBER = 2;
export const MISSING_BUG_NUMBER = 99;
// Test manual (Tahap 4): id dan nomor tetap yang dibuat provider state; UUID v4 sah.
export const SUITE_ID = "12121212-1212-4212-8212-121212121212";
export const EMPTY_SUITE_ID = "13131313-1313-4313-8313-131313131313";
export const RUN_CASE_ID = "14141414-1414-4414-8414-141414141414";
export const RUN_CASE_2_ID = "15151515-1515-4515-8515-151515151515";
export const MISSING_UUID = "16161616-1616-4616-8616-161616161616";
// Crowdtesting (Tahap 5): cycle, crowd tester luar (Tini), laporan, dan komentar tetap; UUID v4 sah.
export const CYCLE_ID = "19191919-1919-4919-8919-191919191919";
export const TINI_ID = "1a1a1a1a-1a1a-4a1a-8a1a-1a1a1a1a1a1a";
export const CROWD_REPORT_ID = "1b1b1b1b-1b1b-4b1b-8b1b-1b1b1b1b1b1b";
export const CROWD_COMMENT_ID = "1d1d1d1d-1d1d-4d1d-8d1d-1d1d1d1d1d1d";
export const TEAM_COMMENT_ID = "1f1f1f1f-1f1f-4f1f-8f1f-1f1f1f1f1f1f";
// Aplikasi desktop (Tahap 6): kode device dan token desktop tetap; UUID v4 sah.
export const USER_CODE = "ABCD-2345";
export const DESKTOP_TOKEN_ID = "21212121-2121-4121-8121-212121212121";
export const BRANCH = "main";
export const INVITE_TOKEN = "pact-invite-token";
export const EXPIRED_INVITE_TOKEN = "pact-expired-token";

export const PROJECT_SLUG = "pact-project";
export const PUBLIC_SLUG = "pact-public";

export const STATE = {
  noUser: "tidak ada user",
  budiRegistered: "user budi@pact.dev terdaftar",
  budiLoggedIn: "budi login",
  budiAdmin: "budi admin project pact-project",
  publicProject: "project publik pact-public ada",
  invitation: "undangan pact-invite-token aktif untuk pact-project",
  expiredInvitation: "undangan pact-expired-token kedaluwarsa untuk pact-project",
  sariTester: "sari anggota tester di pact-project",
  runSeeded: "pact-project punya run pact-run di branch main dengan satu test gagal dan satu flaky",
  tokenActive: "pact-project punya token CI aktif Pact CI",
  tokenLimit: "pact-project sudah punya 10 token CI aktif",
  bugSeeded: "pact-project punya bug #1 tertaut ke test goyang dengan satu komentar dari budi dan satu event",
  closedBugSeeded: "pact-project punya bug #2 berstatus closed",
  compareSeeded: "pact-project punya run v1.0.0 dan v1.0.1 di branch main dengan satu regresi",
  /** Provider mengembalikan `cursor` (halaman kedua kelompok regresi) untuk `fromProviderState("${cursor}", …)`. */
  manyRegressions: "pact-project punya 250 regresi antara run v1.0.0 dan v1.0.1 di branch main",
  /** Tahap 4: TR-1 `v1.0.1` (2 run case: 1 lulus, 1 belum dites) dan TR-2 `0.9.0` (manual-saja, tanpa run case). */
  manualVersionsSeeded: "pact-project punya run manual TR-1 v1.0.1 dan TR-2 0.9.0",
  /** Tahap 4: suite Checkout (SUITE_ID) dengan TC-1 (tertaut ke test goyang) dan TC-2; TR-1 terbuka dengan dua run case (RUN_CASE_ID, RUN_CASE_2_ID). */
  manualSeeded: "pact-project punya suite Checkout, case TC-1 dan TC-2, dan run manual TR-1 terbuka dengan dua run case",
  /** Sama dengan `manualSeeded`, tetapi TR-1 sudah selesai. */
  manualRunCompleted: "pact-project punya suite Checkout, case TC-1 dan TC-2, dan run manual TR-1 yang sudah selesai",
  emptySuite: "pact-project punya suite kosong Kosong",
  /** Bug #1 berasal dari run case RUN_CASE_ID (TR-1, TC-1). */
  manualBugSeeded: "pact-project punya bug #1 dari run case TR-1 untuk TC-1",
  /** Tahap 5: crowd tester luar (bukan anggota) login. */
  tiniLoggedIn: "tini login",
  /** Tahap 5: CY-1 terbuka (CYCLE_ID), Tini peserta aktif, CR-1 `submitted` (CROWD_REPORT_ID), satu komentar Tini. */
  crowdSeeded: "pact-project punya cycle CY-1 terbuka dengan peserta Tini, laporan CR-1 dikirim, dan satu komentar Tini",
  /** Tahap 5: CY-1 draf tanpa peserta dan laporan. */
  crowdDraft: "pact-project punya cycle CY-1 draf tanpa laporan",
  /** Tahap 5: seperti `crowdSeeded`, lalu CR-1 diterima (major, +3 poin) menjadi bug #1. */
  crowdAccepted: "pact-project punya laporan CR-1 dari Tini yang diterima menjadi bug #1",
  /** Tahap 5: seperti `crowdSeeded`, tetapi CY-1 sudah ditutup. */
  crowdClosed: "pact-project punya cycle CY-1 yang sudah ditutup dengan peserta Tini",
  /** Tahap 5: seperti `crowdSeeded`, tetapi Tini sudah dikeluarkan. */
  tiniRemoved: "Tini dikeluarkan dari cycle CY-1 pact-project",
  /** Tahap 5: seperti `crowdSeeded`, ditambah CR-2..CR-10 sehingga Tini punya 10 laporan menunggu triase. */
  tiniAtLimit: "Tini punya 10 laporan menunggu triase di cycle CY-1 pact-project",
  /** Tahap 5: komentar tim (TEAM_COMMENT_ID) oleh pembuat project pada CR-1; dipakai bersama `crowdSeeded`. */
  teamComment: "pembuat pact-project menulis komentar pada CR-1",
  /** Tahap 6: kode device USER_CODE menunggu persetujuan (klien "TestPulse Desktop · Windows"). */
  deviceCodePending: "kode device ABCD-2345 menunggu persetujuan",
  /** Tahap 6: Budi punya satu token desktop aktif (DESKTOP_TOKEN_ID, "Laptop kantor"). */
  desktopTokenActive: "budi punya token desktop aktif Laptop kantor",
  /** Tahap 6: Budi sudah punya 10 token desktop aktif. */
  desktopTokenLimit: "budi sudah punya 10 token desktop aktif",
} as const;

const { like, uuid, regex, iso8601DateTimeWithMillis } = MatchersV3;

// Matcher bertipe: kontrak tidak bergantung pada nilai acak (id, waktu, token).
export const uuidLike = (example: string) => uuid(example);
export const dateTime = (example = "2026-01-01T00:00:00.000Z") => iso8601DateTimeWithMillis(example);
export const slugLike = (example: string) => regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, example);
export const text = (example: string) => like(example);

export function createPact(): PactV4 {
  return new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir: PACTS_DIR, logLevel: "warn" });
}

/**
 * Membuat klien web asli yang diarahkan ke mock server Pact. Baseurl memakai prefix `/api`
 * sehingga path menjadi `/api/v1/...` seperti pada API sebenarnya. Jika `loggedIn`, setiap
 * request membawa cookie sesi palsu (browser melakukannya lewat `credentials: "include"`).
 */
export function clientFor(mockServer: V3MockServer, loggedIn = false): ApiClient {
  const fetchFn: typeof fetch = (input, init) => {
    if (!loggedIn) return fetch(input, init);
    const headers = new Headers(init?.headers);
    headers.set("cookie", SESSION_COOKIE);
    return fetch(input, { ...init, headers });
  };
  return createApiClient(`${mockServer.url}/api`, fetchFn);
}

export const JSON_HEADERS = { "Content-Type": "application/json" };
export const COOKIE_HEADERS = { Cookie: SESSION_COOKIE };
export const JSON_COOKIE_HEADERS = { ...JSON_HEADERS, ...COOKIE_HEADERS };

export function errorBody(code: string, message: string, fields?: Record<string, string>) {
  return {
    error: {
      code,
      message: like(message),
      ...(fields ? { fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, like(v)])) } : {}),
    },
  };
}
