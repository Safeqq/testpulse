import { describe, expect, it } from "vitest";
import { autoStartSupported, startsHidden } from "./startup.js";

describe("mulai bersama komputer", () => {
  it("Windows memakai argumen --hidden; macOS mengabaikan argumen, jadi memakai tanda dari sistem", () => {
    const never = () => {
      throw new Error("tidak boleh dibaca di luar macOS");
    };
    expect(startsHidden("win32", ["app.exe", "--hidden"], never)).toBe(true);
    expect(startsHidden("win32", ["app.exe"], never)).toBe(false);
    expect(startsHidden("darwin", ["app"], () => true)).toBe(true);
    expect(startsHidden("darwin", ["app"], () => false)).toBe(false);
  });

  it("opsi hanya ditawarkan di sistem yang didukung Electron", () => {
    expect(autoStartSupported("win32")).toBe(true);
    expect(autoStartSupported("darwin")).toBe(true);
    expect(autoStartSupported("linux")).toBe(false);
  });
});
