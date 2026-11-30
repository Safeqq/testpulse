import { MatchersV3 } from "@pact-foundation/pact";
import { describe, expect, it } from "vitest";
import { createApiClient } from "../../src/main/api-client.js";
import {
  BUDI,
  DEVICE_CODE,
  FEED_CURSOR,
  PROJECT_SLUG,
  RUN_ID,
  STATE,
  TESTPULSE_DESKTOP_TOKEN,
  UNKNOWN_DESKTOP_TOKEN,
  createPact,
  errorBody,
} from "./pact.js";

const { like, regex, integer, boolean, uuid, iso8601DateTimeWithMillis } = MatchersV3;

const pact = createPact();
const JSON_HEADERS = { "content-type": "application/json" };
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const dateTime = () => iso8601DateTimeWithMillis("2026-11-30T10:00:00.000Z");

const anonymous = (url: string) => createApiClient(url, () => null);
const connected = (url: string, token = TESTPULSE_DESKTOP_TOKEN) => createApiClient(url, () => token);

function tokenPoll(state: string | null, description: string, status: number, body: unknown) {
  const interaction = pact.addInteraction();
  const given = state ? interaction.given(state) : interaction;
  return given
    .uponReceiving(description)
    .withRequest("POST", "/api/v1/devices/token", (b) => b.headers(JSON_HEADERS).jsonBody({ deviceCode: DEVICE_CODE }))
    .willRespondWith(status, (b) => b.jsonBody(body));
}

describe("kontrak device login (desktop)", () => {
  it("POST /devices/codes membuat kode device (201)", async () => {
    await pact
      .addInteraction()
      .uponReceiving("desktop meminta kode device")
      .withRequest("POST", "/api/v1/devices/codes", (b) => b.headers(JSON_HEADERS).jsonBody({ clientName: "TestPulse Desktop · Windows" }))
      .willRespondWith(201, (b) =>
        b.jsonBody({
          deviceCode: like("Zm9vYmFyLWRldmljZS1jb2RlLXZhbHVlLWZvci1wYWN0"),
          userCode: regex(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/, "ABCD-2345"),
          verificationUrl: regex(/^https?:\/\/[^/]+\/connect\?code=[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/, "http://localhost:5173/connect?code=ABCD-2345"),
          expiresIn: integer(600),
          interval: integer(5),
        }),
      )
      .executeTest(async (server) => {
        const result = await anonymous(server.url).createDeviceCode("TestPulse Desktop · Windows");
        expect(result).toMatchObject({ kind: "ok", data: { userCode: "ABCD-2345", expiresIn: 600, interval: 5 } });
      });
  });

  it("POST /devices/token saat kode belum disetujui → 400 AUTHORIZATION_PENDING", async () => {
    await tokenPoll(STATE.deviceCodePending, "polling token untuk kode yang menunggu", 400, errorBody("AUTHORIZATION_PENDING", "Menunggu persetujuan")).executeTest(
      async (server) => {
        await expect(anonymous(server.url).exchange(DEVICE_CODE)).resolves.toEqual({ type: "pending" });
      },
    );
  });

  it("POST /devices/token terlalu cepat → 400 SLOW_DOWN", async () => {
    await tokenPoll(STATE.deviceCodePolledJustNow, "polling token lebih cepat dari interval", 400, errorBody("SLOW_DOWN", "Polling terlalu cepat")).executeTest(
      async (server) => {
        await expect(anonymous(server.url).exchange(DEVICE_CODE)).resolves.toEqual({ type: "slow_down" });
      },
    );
  });

  it("POST /devices/token untuk kode yang ditolak → 400 ACCESS_DENIED", async () => {
    await tokenPoll(STATE.deviceCodeDenied, "polling token untuk kode yang ditolak", 400, errorBody("ACCESS_DENIED", "Permintaan ditolak")).executeTest(
      async (server) => {
        await expect(anonymous(server.url).exchange(DEVICE_CODE)).resolves.toEqual({ type: "denied" });
      },
    );
  });

  it("POST /devices/token untuk kode yang tidak dikenal → 400 EXPIRED_TOKEN", async () => {
    await tokenPoll(null, "polling token untuk kode yang tidak dikenal", 400, errorBody("EXPIRED_TOKEN", "Kode kedaluwarsa")).executeTest(async (server) => {
      await expect(anonymous(server.url).exchange(DEVICE_CODE)).resolves.toEqual({ type: "expired" });
    });
  });

  it("POST /devices/token untuk kode yang disetujui → 200 token desktop", async () => {
    await tokenPoll(STATE.deviceCodeApproved, "polling token untuk kode yang disetujui", 200, {
      token: regex(/^tpd_[A-Za-z0-9_-]{43}$/, TESTPULSE_DESKTOP_TOKEN),
      tokenId: uuid("21212121-2121-4121-8121-212121212121"),
      user: { id: uuid(BUDI.id), name: like(BUDI.name) },
    }).executeTest(async (server) => {
      await expect(anonymous(server.url).exchange(DEVICE_CODE)).resolves.toEqual({
        type: "success",
        token: TESTPULSE_DESKTOP_TOKEN,
        user: { id: BUDI.id, name: BUDI.name },
      });
    });
  });
});

describe("kontrak endpoint desktop", () => {
  it("GET /desktop/feed tanpa cursor → halaman kosong dan cursor sekarang", async () => {
    await pact
      .addInteraction()
      .given(STATE.desktopConnected)
      .uponReceiving("feed desktop tanpa cursor")
      .withRequest("GET", "/api/v1/desktop/feed", (b) => b.headers(bearer(TESTPULSE_DESKTOP_TOKEN)))
      .willRespondWith(200, (b) => b.jsonBody({ events: [], nextCursor: like(FEED_CURSOR), gap: boolean(false) }))
      .executeTest(async (server) => {
        await expect(connected(server.url).feed(null)).resolves.toEqual({ kind: "ok", page: { events: [], nextCursor: FEED_CURSOR, gap: false } });
      });
  });

  it("GET /desktop/feed dengan cursor → kejadian setelah cursor", async () => {
    await pact
      .addInteraction()
      .given(STATE.desktopConnected)
      .given(STATE.feedWithEvents)
      .uponReceiving("feed desktop dengan cursor setelah kejadian run gagal dan laporan crowd")
      .withRequest("GET", "/api/v1/desktop/feed", (b) => b.headers(bearer(TESTPULSE_DESKTOP_TOKEN)).query({ cursor: FEED_CURSOR }))
      .willRespondWith(200, (b) =>
        b.jsonBody({
          events: [
            {
              id: regex(/^[0-9]+$/, "1"),
              kind: "run_failed",
              project: { slug: PROJECT_SLUG, name: like("Pact Project") },
              branch: "main",
              createdAt: dateTime(),
              path: `/p/${PROJECT_SLUG}/runs/${RUN_ID}`,
              data: { runName: like("CI #12"), failed: integer(1), total: integer(2), version: like("1.0.0") },
            },
            {
              id: regex(/^[0-9]+$/, "2"),
              kind: "crowd_report_submitted",
              project: { slug: PROJECT_SLUG, name: like("Pact Project") },
              branch: null,
              createdAt: dateTime(),
              path: `/p/${PROJECT_SLUG}/crowd-reports/1`,
              data: { number: 1, title: like("Tombol bayar error"), cycleNumber: integer(1), cycleTitle: like("Uji checkout") },
            },
          ],
          nextCursor: like(FEED_CURSOR),
          gap: boolean(false),
        }),
      )
      .executeTest(async (server) => {
        const result = await connected(server.url).feed(FEED_CURSOR);
        expect(result.kind).toBe("ok");
        if (result.kind !== "ok") return;
        expect(result.page.events.map((e) => e.kind)).toEqual(["run_failed", "crowd_report_submitted"]);
      });
  });

  it("GET /desktop/feed dengan token yang tidak dikenal → 401", async () => {
    await pact
      .addInteraction()
      .uponReceiving("feed desktop dengan token desktop yang tidak dikenal")
      .withRequest("GET", "/api/v1/desktop/feed", (b) => b.headers(bearer(UNKNOWN_DESKTOP_TOKEN)))
      .willRespondWith(401, (b) => b.jsonBody(errorBody("UNAUTHENTICATED", "Harus login")))
      .executeTest(async (server) => {
        await expect(connected(server.url, UNKNOWN_DESKTOP_TOKEN).feed(null)).resolves.toEqual({ kind: "unauthorized" });
      });
  });

  it("GET /desktop/summary → ringkasan project anggota", async () => {
    await pact
      .addInteraction()
      .given(STATE.desktopConnected)
      .given(STATE.feedWithEvents)
      .uponReceiving("ringkasan desktop")
      .withRequest("GET", "/api/v1/desktop/summary", (b) => b.headers(bearer(TESTPULSE_DESKTOP_TOKEN)))
      .willRespondWith(200, (b) =>
        b.jsonBody({
          projects: [
            {
              slug: PROJECT_SLUG,
              name: like("Pact Project"),
              role: "admin",
              branch: "main",
              lastRun: {
                id: uuid(RUN_ID),
                status: "failed",
                failed: integer(1),
                total: integer(2),
                createdAt: dateTime(),
                path: `/p/${PROJECT_SLUG}/runs/${RUN_ID}`,
              },
              flakyCount: integer(1),
              awaitingTriage: integer(1),
            },
          ],
        }),
      )
      .executeTest(async (server) => {
        const result = await connected(server.url).summary();
        expect(result).toMatchObject({ kind: "ok", data: { projects: [{ slug: PROJECT_SLUG, branch: "main", lastRun: { status: "failed" } }] } });
      });
  });

  it("GET /desktop/projects → project anggota", async () => {
    await pact
      .addInteraction()
      .given(STATE.desktopConnected)
      .uponReceiving("daftar project desktop")
      .withRequest("GET", "/api/v1/desktop/projects", (b) => b.headers(bearer(TESTPULSE_DESKTOP_TOKEN)))
      .willRespondWith(200, (b) => b.jsonBody([{ slug: PROJECT_SLUG, name: like("Pact Project"), role: "admin" }]))
      .executeTest(async (server) => {
        await expect(connected(server.url).projects()).resolves.toEqual({ kind: "ok", data: [{ slug: PROJECT_SLUG, name: "Pact Project", role: "admin" }] });
      });
  });

  it("DELETE /desktop/session mencabut token pembawanya (204)", async () => {
    await pact
      .addInteraction()
      .given(STATE.desktopConnected)
      .uponReceiving("desktop keluar")
      .withRequest("DELETE", "/api/v1/desktop/session", (b) => b.headers(bearer(TESTPULSE_DESKTOP_TOKEN)))
      .willRespondWith(204)
      .executeTest(async (server) => {
        await expect(connected(server.url).signOut()).resolves.toBeUndefined();
      });
  });
});
