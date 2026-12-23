import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTokenStore, type SafeStorageLike } from "./token-store.js";

const TOKEN = `tpd_${"a".repeat(43)}`;

/** Keyring palsu: "enkripsi" yang bisa dibalik, sehingga teks biasa di berkas pasti kesalahan kode kita. */
const keyring = (available = true): SafeStorageLike => ({
  isEncryptionAvailable: () => available,
  encryptString: (plain) => Buffer.from(`enc:${Buffer.from(plain).toString("hex")}`),
  decryptString: (encrypted) => {
    const text = encrypted.toString();
    if (!text.startsWith("enc:")) throw new Error("bukan data terenkripsi");
    return Buffer.from(text.slice(4), "hex").toString();
  },
});

describe("createTokenStore", () => {
  let userDataDir: string;
  beforeEach(() => {
    userDataDir = mkdtempSync(join(tmpdir(), "tp-token-"));
  });
  afterEach(() => rmSync(userDataDir, { recursive: true, force: true }));

  it("token tersimpan terenkripsi dan terbaca lagi setelah aplikasi dibuka ulang", () => {
    expect(createTokenStore({ safeStorage: keyring(), userDataDir }).save(TOKEN)).toEqual({ persisted: true });
    expect(readFileSync(join(userDataDir, "token.bin"), "utf8")).not.toContain(TOKEN);
    expect(createTokenStore({ safeStorage: keyring(), userDataDir }).load()).toBe(TOKEN);
  });

  it("tanpa enkripsi: hanya di memori, tidak ada berkas yang ditulis", () => {
    const store = createTokenStore({ safeStorage: keyring(false), userDataDir });
    expect(store.save(TOKEN)).toEqual({ persisted: false });
    expect(store.load()).toBe(TOKEN);
    expect(readdirSync(userDataDir)).toEqual([]);
    expect(createTokenStore({ safeStorage: keyring(false), userDataDir }).load()).toBeNull();
  });

  it("clear menghapus token dari memori dan disk; aman bila belum ada berkas", () => {
    const store = createTokenStore({ safeStorage: keyring(), userDataDir });
    store.clear();
    store.save(TOKEN);
    store.clear();
    expect(store.load()).toBeNull();
    expect(existsSync(join(userDataDir, "token.bin"))).toBe(false);
  });

  it("berkas tidak bisa ditulis atau dihapus: token tetap di memori, tanpa melempar", () => {
    mkdirSync(join(userDataDir, "token.bin", "isi"), { recursive: true });
    const store = createTokenStore({ safeStorage: keyring(), userDataDir });
    expect(store.save(TOKEN)).toEqual({ persisted: false });
    expect(store.load()).toBe(TOKEN);
    expect(() => store.clear()).not.toThrow();
    expect(store.load()).toBeNull();
  });

  it("berkas rusak atau dari keyring lain → belum masuk, bukan galat", () => {
    writeFileSync(join(userDataDir, "token.bin"), "rusak");
    expect(createTokenStore({ safeStorage: keyring(), userDataDir }).load()).toBeNull();
  });
});
