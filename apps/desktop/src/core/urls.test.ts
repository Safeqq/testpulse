import { describe, expect, it } from "vitest";
import { resolveWebUrl } from "./urls.js";

const BASE = "https://testpulse.example.com";

describe("resolveWebUrl", () => {
  it("path relatif satu garis miring → URL di origin baseUrl", () => {
    expect(resolveWebUrl(BASE, "/p/toko-demo")).toBe("https://testpulse.example.com/p/toko-demo");
    expect(resolveWebUrl(BASE, "/p/toko-demo/runs/abc?tab=gagal#x")).toBe("https://testpulse.example.com/p/toko-demo/runs/abc?tab=gagal#x");
    expect(resolveWebUrl("http://localhost:8080", "/p/a")).toBe("http://localhost:8080/p/a");
  });

  it("Review Focus 5: URL absolut, //host, /\\host, dan javascript: → null", () => {
    expect(resolveWebUrl(BASE, "https://evil.test/x")).toBeNull();
    expect(resolveWebUrl(BASE, "//evil.test")).toBeNull();
    expect(resolveWebUrl(BASE, "/\\evil.test")).toBeNull();
    expect(resolveWebUrl(BASE, "\\\\evil.test")).toBeNull();
    expect(resolveWebUrl(BASE, "javascript:alert(1)")).toBeNull();
  });

  it("karakter yang dibuang parser URL tidak bisa menyelundupkan host lain", () => {
    expect(resolveWebUrl(BASE, "/\t/evil.test")).toBeNull();
    expect(resolveWebUrl(BASE, "/\n/evil.test")).toBeNull();
  });

  it("origin berbeda (port lain) → null", () => {
    // Path relatif selalu jatuh di origin baseUrl; yang bisa beda port hanya URL absolut, dan itu ditolak.
    expect(resolveWebUrl(BASE, "https://testpulse.example.com:8443/p/a")).toBeNull();
    expect(resolveWebUrl("http://localhost:8080", "http://localhost:9090/p/a")).toBeNull();
    expect(resolveWebUrl("http://localhost:8080", "http://localhost:8080/p/a")).toBeNull();
    // baseUrl dengan path tidak mengubah aturan origin.
    expect(resolveWebUrl("https://testpulse.example.com/app", "/p/a")).toBe("https://testpulse.example.com/p/a");
  });

  it("path kosong, bukan string, atau baseUrl tidak sah → null", () => {
    expect(resolveWebUrl(BASE, "")).toBeNull();
    expect(resolveWebUrl(BASE, "p/a")).toBeNull();
    expect(resolveWebUrl(BASE, 42 as unknown as string)).toBeNull();
    expect(resolveWebUrl(BASE, { toString: () => "/p/a" } as unknown as string)).toBeNull();
    expect(resolveWebUrl("bukan url", "/p/a")).toBeNull();
  });
});
