import { describe, expect, it } from "vitest";
import { interpretTokenResponse } from "./device-login.js";

const TOKEN = `tpd_${"a".repeat(43)}`;
const err = (code: string, message = "pesan server") => ({ error: { code, message } });

describe("interpretTokenResponse", () => {
  it("200 dengan token dan user → success", () => {
    expect(interpretTokenResponse(200, { token: TOKEN, tokenId: "t1", user: { id: "u1", name: "Budi" } })).toEqual({
      type: "success",
      token: TOKEN,
      user: { id: "u1", name: "Budi" },
    });
  });

  it("200 dengan bentuk salah atau token bukan tpd_ → error", () => {
    expect(interpretTokenResponse(200, { token: "tp_abc", user: { id: "u1", name: "Budi" } }).type).toBe("error");
    expect(interpretTokenResponse(200, { token: TOKEN }).type).toBe("error");
    expect(interpretTokenResponse(200, null).type).toBe("error");
    expect(interpretTokenResponse(200, { token: TOKEN, user: { id: 1, name: "Budi" } }).type).toBe("error");
    const user = { id: "u1", name: "Budi" };
    expect(interpretTokenResponse(200, { token: `x${TOKEN}`, user }).type).toBe("error");
    expect(interpretTokenResponse(200, { token: `${TOKEN}x`, user }).type).toBe("error");
  });

  it("kode error 400 dipetakan ke keadaan device login", () => {
    expect(interpretTokenResponse(400, err("AUTHORIZATION_PENDING"))).toEqual({ type: "pending" });
    expect(interpretTokenResponse(400, err("SLOW_DOWN"))).toEqual({ type: "slow_down" });
    expect(interpretTokenResponse(400, err("ACCESS_DENIED"))).toEqual({ type: "denied" });
    expect(interpretTokenResponse(400, err("EXPIRED_TOKEN"))).toEqual({ type: "expired" });
  });

  it("429 diperlakukan sebagai slow_down", () => {
    expect(interpretTokenResponse(429, err("RATE_LIMITED"))).toEqual({ type: "slow_down" });
  });

  it("kode lain memakai pesan server bila ada", () => {
    expect(interpretTokenResponse(400, err("VALIDATION_FAILED", "Data tidak valid."))).toEqual({ type: "error", message: "Data tidak valid." });
  });

  it("tanpa pesan server → pesan umum dengan status HTTP", () => {
    expect(interpretTokenResponse(404, "<html>Not found</html>")).toEqual({ type: "error", message: "Gagal menghubungi TestPulse (HTTP 404). Coba lagi." });
    expect(interpretTokenResponse(403, { error: { code: "FORBIDDEN", message: 5 } })).toEqual({
      type: "error",
      message: "Gagal menghubungi TestPulse (HTTP 403). Coba lagi.",
    });
    expect(interpretTokenResponse(400, {})).toEqual({ type: "error", message: "Gagal menghubungi TestPulse (HTTP 400). Coba lagi." });
  });

  it("kode keadaan hanya berlaku pada status 400", () => {
    expect(interpretTokenResponse(499, err("AUTHORIZATION_PENDING")).type).toBe("error");
  });

  it("5xx (server bangun atau sibuk) → retry: persetujuan pengguna tidak hangus", () => {
    for (const status of [500, 502, 503]) expect(interpretTokenResponse(status, err("INTERNAL_ERROR"))).toEqual({ type: "retry" });
  });
});
