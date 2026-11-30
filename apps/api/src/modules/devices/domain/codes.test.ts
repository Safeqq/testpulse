import { describe, expect, it } from "vitest";
import { deviceCodeDecision, generateUserCode, normalizeUserCode, pollOutcome, type DeviceCodeStatus } from "./codes.js";

const NOW = new Date("2026-11-30T10:00:00.000Z");
const later = (ms: number) => new Date(NOW.getTime() + ms);
const CODE_PATTERN = /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

/** Sumber byte tetap: mengembalikan byte dari `values` secara berurutan (berputar). */
function fixedBytes(values: number[]): (n: number) => Buffer {
  let i = 0;
  return (n) => Buffer.from(Array.from({ length: n }, () => values[i++ % values.length]!));
}

describe("generateUserCode", () => {
  it("byte 0..7 dipetakan langsung ke alfabet", () => {
    expect(generateUserCode(fixedBytes([0, 1, 2, 3, 4, 5, 6, 7]))).toBe("ABCD-EFGH");
  });

  it("memakai 5 bit terbawah dari byte yang lolos (indeks 31 = 9)", () => {
    expect(generateUserCode(fixedBytes([31, 63, 95, 127, 159, 191, 223, 30]))).toBe("9999-9998");
  });

  it("setiap byte dipetakan lewat byte % 32 (256 habis dibagi 32: tanpa bias, tidak ada byte yang dibuang)", () => {
    expect(generateUserCode(fixedBytes([224, 255, 32, 33, 64, 65, 96, 97]))).toBe("A9AB-ABAB");
  });

  it("acak sungguhan selalu sesuai format", () => {
    for (let i = 0; i < 200; i++) expect(generateUserCode()).toMatch(CODE_PATTERN);
  });
});

describe("normalizeUserCode", () => {
  it.each([
    ["abcd2345", "ABCD-2345"],
    [" ab cd-23 45 ", "ABCD-2345"],
    ["ABCD-2345", "ABCD-2345"],
  ])("%j → %j", (input, expected) => {
    expect(normalizeUserCode(input)).toBe(expected);
  });

  it.each(["ABCD-234O", "ABCD-2341", "ABCD-234I", "ABCD-2340", "ABC-2345", "ABCD-23456", "", "ABCD_2345"])("%j → null", (input) => {
    expect(normalizeUserCode(input)).toBeNull();
  });
});

describe("pollOutcome", () => {
  const row = (status: DeviceCodeStatus, expiresInMs = 60_000, lastPolledAt: Date | null = null) => ({
    status,
    expiresAt: later(expiresInMs),
    lastPolledAt,
  });

  it("kedaluwarsa dicek lebih dulu (tepat di batas dianggap kedaluwarsa), untuk semua status", () => {
    for (const status of ["pending", "approved", "denied", "consumed"] as const) {
      expect(pollOutcome(row(status, 0), NOW)).toBe("expired");
      expect(pollOutcome(row(status, -1), NOW)).toBe("expired");
    }
  });

  it("status yang belum kedaluwarsa", () => {
    expect(pollOutcome(row("consumed"), NOW)).toBe("expired");
    expect(pollOutcome(row("denied"), NOW)).toBe("denied");
    expect(pollOutcome(row("approved"), NOW)).toBe("issue");
    expect(pollOutcome(row("pending"), NOW)).toBe("pending");
  });

  it("slow_down hanya untuk pending yang di-polling kurang dari interval", () => {
    expect(pollOutcome(row("pending", 60_000, later(-5000)), NOW)).toBe("pending");
    expect(pollOutcome(row("pending", 60_000, later(-4999)), NOW)).toBe("slow_down");
    expect(pollOutcome(row("pending", 60_000, later(-1000)), NOW, 1)).toBe("pending");
    // Kode yang sudah disetujui langsung ditukar walau polling terakhir baru saja.
    expect(pollOutcome(row("approved", 60_000, later(-1000)), NOW)).toBe("issue");
  });
});

describe("deviceCodeDecision", () => {
  const row = (status: DeviceCodeStatus, expiresInMs = 60_000) => ({ status, expiresAt: later(expiresInMs) });

  it("hanya kode pending yang belum kedaluwarsa bisa diputuskan", () => {
    expect(deviceCodeDecision(row("pending"), "approve", NOW)).toBe("approved");
    expect(deviceCodeDecision(row("pending"), "deny", NOW)).toBe("denied");
    for (const status of ["approved", "denied", "consumed"] as const) {
      for (const action of ["approve", "deny"] as const) expect(deviceCodeDecision(row(status), action, NOW)).toBe("not_found");
    }
    for (const action of ["approve", "deny"] as const) {
      expect(deviceCodeDecision(row("pending", 0), action, NOW)).toBe("not_found");
    }
  });
});
