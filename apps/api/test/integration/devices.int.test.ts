import { createHash } from "node:crypto";
import {
  DEVICE_APPROVALS_PER_HOUR,
  MAX_DESKTOP_TOKENS,
  desktopTokenDto,
  deviceApprovalDto,
  deviceCodeDto,
  deviceCodeInfoDto,
  deviceTokenDto,
  type DeviceCodeDto,
} from "@testpulse/shared";
import { eq, inArray, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { beforeAll, describe, expect, it } from "vitest";
import { deviceCodes, desktopTokens } from "../../src/db/schema.js";
import { expectError, expectNoEmail } from "./crowd-helpers.js";
import { createTestApp, registerUser, type RegisteredUser } from "./helpers.js";

const API = "/api/v1";
/**
 * Jam yang bisa dimajukan test (opsi `now` di buildApp). Mulai dari waktu sungguhan dan tidak pernah maju mendekati 24 jam:
 * database dipakai bersama file lain, dan pembuatan kode di mana pun menghapus kode yang lebih tua dari 24 jam.
 */
let clock = new Date();
const advance = (ms: number) => {
  clock = new Date(clock.getTime() + ms);
};

describe("device login dan token desktop (spec Tahap 6 §3–4)", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await createTestApp({ appOrigin: "http://localhost:5173" }, { now: () => clock });
  });

  async function createCode(clientName = "TestPulse Desktop · Windows"): Promise<DeviceCodeDto> {
    const res = await app.inject({ method: "POST", url: `${API}/devices/codes`, payload: { clientName } });
    expect(res.statusCode, res.body).toBe(201);
    return deviceCodeDto.parse(res.json());
  }
  const lookup = (user: RegisteredUser, userCode: string) =>
    app.inject({ method: "GET", url: `${API}/devices/codes/${encodeURIComponent(userCode)}`, headers: { cookie: user.cookie } });
  const decide = (user: RegisteredUser, userCode: string, action: "approve" | "deny") =>
    app.inject({ method: "POST", url: `${API}/devices/codes/${encodeURIComponent(userCode)}/${action}`, headers: { cookie: user.cookie } });
  const exchange = (deviceCode: string) => app.inject({ method: "POST", url: `${API}/devices/token`, payload: { deviceCode } });

  async function connect(user: RegisteredUser) {
    const code = await createCode();
    expect((await decide(user, code.userCode, "approve")).statusCode).toBe(200);
    const res = await exchange(code.deviceCode);
    expect(res.statusCode, res.body).toBe(200);
    return deviceTokenDto.parse(res.json());
  }

  it("alur lengkap: kode → lookup → setujui → tukar menjadi token; hanya hash yang disimpan", async () => {
    const user = await registerUser(app);
    const code = await createCode();
    expect(code).toMatchObject({ expiresIn: 600, interval: 5 });
    expect(code.userCode).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(code.verificationUrl).toBe(`http://localhost:5173/connect?code=${code.userCode}`);

    const info = await lookup(user, code.userCode);
    expect(info.statusCode, info.body).toBe(200);
    expect(deviceCodeInfoDto.parse(info.json())).toEqual({
      clientName: "TestPulse Desktop · Windows",
      expiresAt: new Date(clock.getTime() + 600_000).toISOString(),
    });

    const approved = await decide(user, code.userCode, "approve");
    expect(approved.statusCode, approved.body).toBe(200);
    expect(deviceApprovalDto.parse(approved.json())).toEqual({ clientName: "TestPulse Desktop · Windows" });

    const res = await exchange(code.deviceCode);
    expect(res.statusCode, res.body).toBe(200);
    const token = deviceTokenDto.parse(res.json());
    expect(token.token).toMatch(/^tpd_[A-Za-z0-9_-]{43}$/);
    expect(token.user).toEqual({ id: user.user.id, name: user.user.name });
    expectNoEmail(res);

    const [row] = await app.db.select().from(desktopTokens).where(sql`${desktopTokens.id} = ${token.tokenId}`);
    expect(row).toMatchObject({ userId: user.user.id, name: "TestPulse Desktop · Windows", revokedAt: null });
    expect(row!.tokenHash).toBe(createHash("sha256").update(token.token).digest("hex"));
    const raw = await app.db.execute(sql`select count(*)::int as n from desktop_tokens t, device_codes d
      where t.token_hash = ${token.token} or d.device_code_hash = ${code.deviceCode} or d.user_code = ${token.token}`);
    expect(raw.rows[0]).toEqual({ n: 0 });
  });

  it("menunggu → AUTHORIZATION_PENDING; polling terlalu cepat → SLOW_DOWN; setelah interval kembali pending", async () => {
    const code = await createCode();
    expectError(await exchange(code.deviceCode), 400, "AUTHORIZATION_PENDING");
    advance(1000);
    expectError(await exchange(code.deviceCode), 400, "SLOW_DOWN");
    advance(5000);
    expectError(await exchange(code.deviceCode), 400, "AUTHORIZATION_PENDING");
  });

  it("ditolak → ACCESS_DENIED; kode tidak bisa disetujui lagi", async () => {
    const user = await registerUser(app);
    const code = await createCode();
    expect((await decide(user, code.userCode, "deny")).statusCode).toBe(204);
    expectError(await exchange(code.deviceCode), 400, "ACCESS_DENIED");
    expectError(await decide(user, code.userCode, "approve"), 404, "DEVICE_CODE_NOT_FOUND");
  });

  it("kedaluwarsa tepat 600 detik: lookup 404, penukaran EXPIRED_TOKEN; kode tidak dikenal juga EXPIRED_TOKEN", async () => {
    const user = await registerUser(app);
    const code = await createCode();
    advance(600_000);
    expectError(await lookup(user, code.userCode), 404, "DEVICE_CODE_NOT_FOUND");
    expectError(await decide(user, code.userCode, "approve"), 404, "DEVICE_CODE_NOT_FOUND");
    expectError(await exchange(code.deviceCode), 400, "EXPIRED_TOKEN");
    expectError(await exchange("tidak-dikenal"), 400, "EXPIRED_TOKEN");
  });

  it("sekali pakai: penukaran kedua setelah berhasil → EXPIRED_TOKEN", async () => {
    const user = await registerUser(app);
    const code = await createCode();
    await decide(user, code.userCode, "approve");
    expect((await exchange(code.deviceCode)).statusCode).toBe(200);
    expectError(await exchange(code.deviceCode), 400, "EXPIRED_TOKEN");
  });

  // Review Focus 1.
  it("dua penukaran paralel atas kode yang sama → tepat satu token", async () => {
    const user = await registerUser(app);
    const code = await createCode();
    await decide(user, code.userCode, "approve");
    const results = await Promise.all([exchange(code.deviceCode), exchange(code.deviceCode)]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 400]);
    expect(results.find((r) => r.statusCode === 400)!.json().error.code).toBe("EXPIRED_TOKEN");
    const tokens = await app.db.select().from(desktopTokens).where(sql`${desktopTokens.userId} = ${user.user.id}`);
    expect(tokens).toHaveLength(1);
  });

  it(`batas ${MAX_DESKTOP_TOKENS} token aktif: persetujuan berikutnya → 409 DESKTOP_TOKEN_LIMIT dan kode tetap menunggu`, async () => {
    const user = await registerUser(app);
    for (let i = 0; i < MAX_DESKTOP_TOKENS; i++) await connect(user);
    const code = await createCode();
    expectError(await decide(user, code.userCode, "approve"), 409, "DESKTOP_TOKEN_LIMIT");
    expectError(await exchange(code.deviceCode), 400, "AUTHORIZATION_PENDING");
  });

  it(`percobaan kode ke-${DEVICE_APPROVALS_PER_HOUR + 1} per jam oleh pengguna yang sama → 429 RATE_LIMITED`, async () => {
    const user = await registerUser(app);
    for (let i = 0; i < DEVICE_APPROVALS_PER_HOUR; i++) {
      expectError(await decide(user, "ZZZZ-ZZZZ", "approve"), 404, "DEVICE_CODE_NOT_FOUND");
    }
    expectError(await decide(user, "ZZZZ-ZZZZ", "approve"), 429, "RATE_LIMITED");
    advance(3_600_000);
    expectError(await decide(user, "ZZZZ-ZZZZ", "approve"), 404, "DEVICE_CODE_NOT_FOUND");
  });

  it("lookup dan persetujuan menerima huruf kecil dan tanpa tanda hubung; format salah → 404", async () => {
    const user = await registerUser(app);
    const code = await createCode();
    const loose = code.userCode.replace("-", "").toLowerCase();
    expect((await lookup(user, loose)).statusCode).toBe(200);
    expect((await decide(user, loose, "approve")).statusCode).toBe(200);
    expectError(await lookup(user, "bukan-kode"), 404, "DEVICE_CODE_NOT_FOUND");
  });

  it("anonim tidak bisa lookup/menyetujui/menolak (401); clientName divalidasi", async () => {
    const code = await createCode();
    for (const res of [
      await app.inject({ method: "GET", url: `${API}/devices/codes/${code.userCode}` }),
      await app.inject({ method: "POST", url: `${API}/devices/codes/${code.userCode}/approve` }),
      await app.inject({ method: "POST", url: `${API}/devices/codes/${code.userCode}/deny` }),
      await app.inject({ method: "GET", url: `${API}/me/desktop-tokens` }),
    ]) {
      expectError(res, 401, "UNAUTHENTICATED");
    }
    expectError(await app.inject({ method: "POST", url: `${API}/devices/codes`, payload: { clientName: "" } }), 400, "VALIDATION_ERROR", "clientName");
  });

  it("kode lebih dari 24 jam dihapus saat kode baru dibuat", async () => {
    const old = await createCode();
    const recent = await createCode();
    const ageTo = (userCode: string, ms: number) =>
      app.db.update(deviceCodes).set({ createdAt: new Date(clock.getTime() - ms) }).where(eq(deviceCodes.userCode, userCode));
    await ageTo(old.userCode, 24 * 3_600_000 + 1);
    await ageTo(recent.userCode, 23 * 3_600_000);
    await createCode();
    const rows = await app.db.select({ userCode: deviceCodes.userCode }).from(deviceCodes).where(inArray(deviceCodes.userCode, [old.userCode, recent.userCode]));
    expect(rows).toEqual([{ userCode: recent.userCode }]);
  });

  it("daftar token: hanya milik sendiri yang aktif, terbaru dulu; cabut token orang lain → 404", async () => {
    const owner = await registerUser(app);
    const other = await registerUser(app);
    const first = await connect(owner);
    advance(10_000);
    const second = await connect(owner);
    const theirs = await connect(other);

    const list = await app.inject({ method: "GET", url: `${API}/me/desktop-tokens`, headers: { cookie: owner.cookie } });
    expect(list.statusCode).toBe(200);
    expectNoEmail(list);
    const tokens = list.json().map((t: unknown) => desktopTokenDto.parse(t));
    expect(tokens.map((t: { id: string }) => t.id)).toEqual([second.tokenId, first.tokenId]);

    expectError(
      await app.inject({ method: "DELETE", url: `${API}/me/desktop-tokens/${theirs.tokenId}`, headers: { cookie: owner.cookie } }),
      404,
      "DESKTOP_TOKEN_NOT_FOUND",
    );
    expectError(
      await app.inject({ method: "DELETE", url: `${API}/me/desktop-tokens/bukan-uuid`, headers: { cookie: owner.cookie } }),
      404,
      "DESKTOP_TOKEN_NOT_FOUND",
    );
    const revoked = await app.inject({ method: "DELETE", url: `${API}/me/desktop-tokens/${first.tokenId}`, headers: { cookie: owner.cookie } });
    expect(revoked.statusCode).toBe(204);
    const after = await app.inject({ method: "GET", url: `${API}/me/desktop-tokens`, headers: { cookie: owner.cookie } });
    expect(after.json().map((t: { id: string }) => t.id)).toEqual([second.tokenId]);
  });
});
