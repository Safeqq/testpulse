import { describe, expect, it } from "vitest";
import {
  COOKIE_HEADERS,
  DESKTOP_TOKEN_ID,
  MISSING_UUID,
  STATE,
  USER_CODE,
  clientFor,
  createPact,
  dateTime,
  errorBody,
} from "./pact.js";

const pact = createPact();
const DEVICES = "/api/v1/devices/codes";
const TOKENS = "/api/v1/me/desktop-tokens";

describe("kontrak device login (web menyetujui kode desktop)", () => {
  it("GET /devices/codes/:userCode menampilkan nama aplikasi yang meminta (200)", async () => {
    await pact
      .addInteraction()
      .given(STATE.budiLoggedIn)
      .given(STATE.deviceCodePending)
      .uponReceiving("info kode device yang menunggu")
      .withRequest("GET", `${DEVICES}/${USER_CODE}`, (b) => b.headers(COOKIE_HEADERS))
      .willRespondWith(200, (b) => b.jsonBody({ clientName: "TestPulse Desktop · Windows", expiresAt: dateTime() }))
      .executeTest(async (server) => {
        const info = await clientFor(server, true).devices.info(USER_CODE);
        expect(info.clientName).toBe("TestPulse Desktop · Windows");
      });
  });

  it("GET /devices/codes/:userCode yang tidak ada -> 404 DEVICE_CODE_NOT_FOUND", async () => {
    await pact
      .addInteraction()
      .given(STATE.budiLoggedIn)
      .uponReceiving("info kode device yang tidak ada")
      .withRequest("GET", `${DEVICES}/${USER_CODE}`, (b) => b.headers(COOKIE_HEADERS))
      .willRespondWith(404, (b) => b.jsonBody(errorBody("DEVICE_CODE_NOT_FOUND", "Kode tidak ditemukan atau sudah kedaluwarsa")))
      .executeTest(async (server) => {
        await expect(clientFor(server, true).devices.info(USER_CODE)).rejects.toMatchObject({ status: 404, code: "DEVICE_CODE_NOT_FOUND" });
      });
  });

  it("POST /devices/codes/:userCode/approve menghubungkan desktop (200)", async () => {
    await pact
      .addInteraction()
      .given(STATE.budiLoggedIn)
      .given(STATE.deviceCodePending)
      .uponReceiving("menyetujui kode device")
      .withRequest("POST", `${DEVICES}/${USER_CODE}/approve`, (b) => b.headers(COOKIE_HEADERS))
      .willRespondWith(200, (b) => b.jsonBody({ clientName: "TestPulse Desktop · Windows" }))
      .executeTest(async (server) => {
        await expect(clientFor(server, true).devices.approve(USER_CODE)).resolves.toEqual({ clientName: "TestPulse Desktop · Windows" });
      });
  });

  it("POST /devices/codes/:userCode/approve saat batas token tercapai -> 409 DESKTOP_TOKEN_LIMIT", async () => {
    await pact
      .addInteraction()
      .given(STATE.budiLoggedIn)
      .given(STATE.deviceCodePending)
      .given(STATE.desktopTokenLimit)
      .uponReceiving("menyetujui kode device saat batas token desktop tercapai")
      .withRequest("POST", `${DEVICES}/${USER_CODE}/approve`, (b) => b.headers(COOKIE_HEADERS))
      .willRespondWith(409, (b) => b.jsonBody(errorBody("DESKTOP_TOKEN_LIMIT", "Maksimal 10 aplikasi desktop terhubung")))
      .executeTest(async (server) => {
        await expect(clientFor(server, true).devices.approve(USER_CODE)).rejects.toMatchObject({ status: 409, code: "DESKTOP_TOKEN_LIMIT" });
      });
  });

  it("POST /devices/codes/:userCode/deny menolak kode (204)", async () => {
    await pact
      .addInteraction()
      .given(STATE.budiLoggedIn)
      .given(STATE.deviceCodePending)
      .uponReceiving("menolak kode device")
      .withRequest("POST", `${DEVICES}/${USER_CODE}/deny`, (b) => b.headers(COOKIE_HEADERS))
      .willRespondWith(204)
      .executeTest(async (server) => {
        await expect(clientFor(server, true).devices.deny(USER_CODE)).resolves.toBeUndefined();
      });
  });
});

describe("kontrak token desktop di halaman akun", () => {
  it("GET /me/desktop-tokens mengembalikan aplikasi yang terhubung (200)", async () => {
    await pact
      .addInteraction()
      .given(STATE.budiLoggedIn)
      .given(STATE.desktopTokenActive)
      .uponReceiving("daftar token desktop")
      .withRequest("GET", TOKENS, (b) => b.headers(COOKIE_HEADERS))
      .willRespondWith(200, (b) =>
        b.jsonBody([{ id: DESKTOP_TOKEN_ID, name: "Laptop kantor", createdAt: "2026-01-01T00:00:00.000Z", lastUsedAt: null }]),
      )
      .executeTest(async (server) => {
        const tokens = await clientFor(server, true).desktopTokens.list();
        expect(tokens.map((t) => t.id)).toEqual([DESKTOP_TOKEN_ID]);
      });
  });

  it("DELETE /me/desktop-tokens/:id mencabut token (204)", async () => {
    await pact
      .addInteraction()
      .given(STATE.budiLoggedIn)
      .given(STATE.desktopTokenActive)
      .uponReceiving("mencabut token desktop")
      .withRequest("DELETE", `${TOKENS}/${DESKTOP_TOKEN_ID}`, (b) => b.headers(COOKIE_HEADERS))
      .willRespondWith(204)
      .executeTest(async (server) => {
        await expect(clientFor(server, true).desktopTokens.revoke(DESKTOP_TOKEN_ID)).resolves.toBeUndefined();
      });
  });

  it("DELETE /me/desktop-tokens/:id yang tidak ada -> 404 DESKTOP_TOKEN_NOT_FOUND", async () => {
    await pact
      .addInteraction()
      .given(STATE.budiLoggedIn)
      .uponReceiving("mencabut token desktop yang tidak ada")
      .withRequest("DELETE", `${TOKENS}/${MISSING_UUID}`, (b) => b.headers(COOKIE_HEADERS))
      .willRespondWith(404, (b) => b.jsonBody(errorBody("DESKTOP_TOKEN_NOT_FOUND", "Aplikasi desktop tidak ditemukan")))
      .executeTest(async (server) => {
        await expect(clientFor(server, true).desktopTokens.revoke(MISSING_UUID)).rejects.toMatchObject({
          status: 404,
          code: "DESKTOP_TOKEN_NOT_FOUND",
        });
      });
  });
});
