import { describe, expect, it, vi } from "vitest";
import { createIpcHandler, openWebHandler, type IpcHandlers } from "./ipc.js";

function handlers(over: Partial<IpcHandlers> = {}): IpcHandlers {
  return {
    "state:get": vi.fn(() => ({ ok: true })),
    "auth:start": vi.fn(),
    "auth:cancel": vi.fn(),
    "auth:signOut": vi.fn(),
    "settings:get": vi.fn(),
    "settings:set": vi.fn((patch) => patch),
    "projects:list": vi.fn(),
    "app:openWeb": vi.fn(),
    ...over,
  };
}

describe("createIpcHandler", () => {
  it("kanal yang tidak dikenal ditolak", async () => {
    const h = handlers();
    const handle = createIpcHandler(h);
    await expect(handle("fs:read", { path: "C:/rahasia" })).rejects.toThrow(/tidak dikenal/);
    await expect(handle("__proto__", undefined)).rejects.toThrow(/tidak dikenal/);
    await expect(handle("toString", undefined)).rejects.toThrow(/tidak dikenal/);
  });

  it("payload yang tidak cocok dengan schema ditolak tanpa memanggil handler", async () => {
    const h = handlers();
    const handle = createIpcHandler(h);
    await expect(handle("settings:set", { pollSeconds: 5 })).rejects.toThrow(/tidak valid/);
    await expect(handle("settings:set", { baseUrl: "http://example.com" })).rejects.toThrow(/tidak valid/);
    await expect(handle("settings:set", { kinds: { runs: true }, rahasia: 1 })).rejects.toThrow(/tidak valid/);
    await expect(handle("auth:start", { apa: "saja" })).rejects.toThrow(/tidak valid/);
    await expect(handle("app:openWeb", { path: 42 })).rejects.toThrow(/tidak valid/);
    expect(h["settings:set"]).not.toHaveBeenCalled();
    expect(h["auth:start"]).not.toHaveBeenCalled();
  });

  it("payload sah diteruskan ke handler setelah di-parse", async () => {
    const h = handlers();
    const handle = createIpcHandler(h);
    await expect(handle("settings:set", { pollSeconds: 120, baseUrl: "http://localhost:8080/" })).resolves.toEqual({
      pollSeconds: 120,
      baseUrl: "http://localhost:8080",
    });
    await expect(handle("state:get", undefined)).resolves.toEqual({ ok: true });
  });
});

describe("openWebHandler", () => {
  const base = () => "http://localhost:8080";

  it("path dari origin baseUrl dibuka", () => {
    const open = vi.fn();
    expect(openWebHandler({ baseUrl: base, open })({ path: "/p/toko-demo" })).toEqual({ opened: true });
    expect(open).toHaveBeenCalledWith("http://localhost:8080/p/toko-demo");
  });

  it("Review Focus 5: //evil, URL absolut, dan javascript: tidak dibuka", () => {
    const open = vi.fn();
    const openWeb = openWebHandler({ baseUrl: base, open });
    for (const path of ["//evil.test", "https://evil.test/x", "javascript:alert(1)", "/\\evil.test"]) {
      expect(openWeb({ path })).toEqual({ opened: false });
    }
    expect(open).not.toHaveBeenCalled();
  });

  it("app:openWeb lewat createIpcHandler juga melewati resolveWebUrl", async () => {
    const open = vi.fn();
    const handle = createIpcHandler(handlers({ "app:openWeb": openWebHandler({ baseUrl: base, open }) }));
    await expect(handle("app:openWeb", { path: "//evil" })).resolves.toEqual({ opened: false });
    expect(open).not.toHaveBeenCalled();
  });
});
