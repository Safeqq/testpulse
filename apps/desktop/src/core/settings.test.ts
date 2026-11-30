import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, parseSettings } from "./settings.js";

describe("parseSettings", () => {
  it("berkas belum ada (undefined/null) → default tanpa peringatan", () => {
    expect(parseSettings(undefined)).toEqual({ settings: DEFAULT_SETTINGS, warning: null });
    expect(parseSettings(null)).toEqual({ settings: DEFAULT_SETTINGS, warning: null });
  });

  it("nilai default sesuai spec §8.2", () => {
    expect(DEFAULT_SETTINGS).toEqual({
      baseUrl: "https://testpulse-d2p.pages.dev",
      watchedProjects: null,
      kinds: { runs: true, flaky: true, crowd: true },
      pollSeconds: 60,
      autoStart: false,
      pausedUntil: null,
    });
  });

  it("JSON rusak → default dengan peringatan", () => {
    const result = parseSettings("{ ini bukan json");
    expect(result.settings).toEqual(DEFAULT_SETTINGS);
    expect(result.warning).toMatch(/rusak/);
  });

  it("bentuk salah → default dengan peringatan", () => {
    const result = parseSettings({ pollSeconds: "cepat" });
    expect(result.settings).toEqual(DEFAULT_SETTINGS);
    expect(result.warning).toMatch(/tidak valid/);
    // Log menyebut field yang salah, tanpa nilainya.
    expect(result.warning).toContain("pollSeconds");
    expect(result.warning).not.toContain("cepat");
    expect(parseSettings(42).warning).toBe("Pengaturan tidak valid ((akar)); memakai pengaturan bawaan.");
    expect(parseSettings({ kinds: { crowd: "tidak" } }).warning).toContain("(kinds.crowd)");
    expect(parseSettings({ pollSeconds: 5, autoStart: "ya" }).warning).toBe("Pengaturan tidak valid (pollSeconds, autoStart); memakai pengaturan bawaan.");
    expect(parseSettings("[1,2]").warning).toMatch(/tidak valid/);
  });

  it("menerima string JSON maupun objek; field yang hilang diisi default", () => {
    const fromString = parseSettings(JSON.stringify({ pollSeconds: 120, watchedProjects: ["toko-demo"] }));
    expect(fromString).toEqual({ settings: { ...DEFAULT_SETTINGS, pollSeconds: 120, watchedProjects: ["toko-demo"] }, warning: null });
    const fromObject = parseSettings({ kinds: { crowd: false }, autoStart: true, pausedUntil: "2026-11-30T10:00:00.000Z" });
    expect(fromObject.settings).toEqual({
      ...DEFAULT_SETTINGS,
      kinds: { runs: true, flaky: true, crowd: false },
      autoStart: true,
      pausedUntil: "2026-11-30T10:00:00.000Z",
    });
  });

  it("setiap jenis notifikasi yang tidak disebut tetap aktif", () => {
    expect(parseSettings({ kinds: { runs: false } }).settings.kinds).toEqual({ runs: false, flaky: true, crowd: true });
  });

  it("pollSeconds bilangan bulat 30–900", () => {
    expect(parseSettings({ pollSeconds: 30 }).settings.pollSeconds).toBe(30);
    expect(parseSettings({ pollSeconds: 900 }).settings.pollSeconds).toBe(900);
    for (const bad of [29, 901, 60.5]) {
      const result = parseSettings({ pollSeconds: bad });
      expect(result.settings).toEqual(DEFAULT_SETTINGS);
      expect(result.warning).not.toBeNull();
    }
  });

  it("baseUrl wajib https kecuali localhost dan 127.0.0.1", () => {
    expect(parseSettings({ baseUrl: "http://example.com" }).warning).not.toBeNull();
    expect(parseSettings({ baseUrl: "http://example.com" }).settings.baseUrl).toBe(DEFAULT_SETTINGS.baseUrl);
    expect(parseSettings({ baseUrl: "ftp://example.com" }).warning).toContain("baseUrl");
    expect(parseSettings({ baseUrl: "ftp://localhost" }).warning).not.toBeNull();
    expect(parseSettings({ baseUrl: "ws://127.0.0.1:8080" }).warning).not.toBeNull();
    expect(parseSettings({ baseUrl: "bukan url" }).warning).not.toBeNull();
    expect(parseSettings({ baseUrl: "http://localhost.evil.test" }).warning).not.toBeNull();
    expect(parseSettings({ baseUrl: "http://localhost:8080" })).toEqual({ settings: { ...DEFAULT_SETTINGS, baseUrl: "http://localhost:8080" }, warning: null });
    expect(parseSettings({ baseUrl: "http://127.0.0.1:5173" }).settings.baseUrl).toBe("http://127.0.0.1:5173");
    expect(parseSettings({ baseUrl: "https://testpulse.example.com" }).settings.baseUrl).toBe("https://testpulse.example.com");
  });

  it("baseUrl dinormalkan menjadi origin (tanpa path atau garis miring akhir)", () => {
    expect(parseSettings({ baseUrl: "https://testpulse.example.com/" }).settings.baseUrl).toBe("https://testpulse.example.com");
    expect(parseSettings({ baseUrl: "https://testpulse.example.com/app?x=1" }).settings.baseUrl).toBe("https://testpulse.example.com");
  });

  it("pausedUntil harus waktu ISO; watchedProjects daftar slug atau null", () => {
    expect(parseSettings({ pausedUntil: "besok" }).warning).not.toBeNull();
    expect(parseSettings({ watchedProjects: "toko-demo" }).warning).not.toBeNull();
    expect(parseSettings({ watchedProjects: [] }).settings.watchedProjects).toEqual([]);
  });
});
