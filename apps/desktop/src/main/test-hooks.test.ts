import { afterEach, describe, expect, it } from "vitest";
import { readTestConfig } from "./test-hooks.js";

const ENV = { TESTPULSE_DESKTOP_TEST: "1", TESTPULSE_DESKTOP_USER_DATA: "/tmp/tp" };

describe("readTestConfig", () => {
  afterEach(() => {
    globalThis.__testpulseDesktop = undefined;
  });

  it("aplikasi terpaket mengabaikan mode test tanpa TESTPULSE_DESKTOP_SMOKE", () => {
    expect(readTestConfig(ENV, true)).toBeNull();
    expect(globalThis.__testpulseDesktop).toBeUndefined();
    expect(readTestConfig({ ...ENV, TESTPULSE_DESKTOP_SMOKE: "1" }, true)).not.toBeNull();
  });

  it("base URL mengikuti aturan yang sama dengan pengaturan: https, atau http hanya untuk mesin lokal", () => {
    const baseUrl = (value: string) => readTestConfig({ ...ENV, TESTPULSE_DESKTOP_BASE_URL: value }, false)?.baseUrl;
    expect(baseUrl("http://localhost:8080/")).toBe("http://localhost:8080");
    expect(baseUrl("")).toBeNull();
    expect(() => baseUrl("http://jahat.example")).toThrow("TESTPULSE_DESKTOP_BASE_URL");
    expect(() => baseUrl("bukan url")).toThrow("TESTPULSE_DESKTOP_BASE_URL");
  });
});
