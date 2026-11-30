import { describe, expect, it } from "vitest";
import { DESKTOP_TOKEN_PATTERN, generateDesktopToken } from "./token-auth.js";

describe("token desktop", () => {
  it("generateDesktopToken: prefiks tpd_ + 43 karakter base64url", () => {
    for (let i = 0; i < 50; i++) expect(generateDesktopToken()).toMatch(DESKTOP_TOKEN_PATTERN);
  });

  it("pola menolak token CI, panjang salah, dan karakter di luar base64url", () => {
    const body = "A".repeat(43);
    expect(DESKTOP_TOKEN_PATTERN.test(`tpd_${body}`)).toBe(true);
    expect(DESKTOP_TOKEN_PATTERN.test(`tp_${body}`)).toBe(false);
    expect(DESKTOP_TOKEN_PATTERN.test(`tpd_${body}A`)).toBe(false);
    expect(DESKTOP_TOKEN_PATTERN.test(`tpd_${"A".repeat(42)}`)).toBe(false);
    expect(DESKTOP_TOKEN_PATTERN.test(`tpd_${"A".repeat(42)}=`)).toBe(false);
    expect(DESKTOP_TOKEN_PATTERN.test(` tpd_${body}`)).toBe(false);
  });
});
