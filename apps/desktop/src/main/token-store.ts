import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plain: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export interface TokenStore {
  load(): string | null;
  save(token: string): { persisted: boolean };
  clear(): void;
}

/**
 * Token desktop dienkripsi safeStorage ke `userData/token.bin` (spec §8.2). Bila enkripsi tidak tersedia, token
 * hanya di memori. Token tidak pernah ditulis sebagai teks biasa dan tidak pernah dicatat di log.
 */
export function createTokenStore(deps: { safeStorage: SafeStorageLike; userDataDir: string }): TokenStore {
  const file = join(deps.userDataDir, "token.bin");
  let memory: string | null = null;

  return {
    load() {
      if (memory !== null) return memory;
      if (!deps.safeStorage.isEncryptionAvailable()) return null;
      try {
        memory = deps.safeStorage.decryptString(readFileSync(file));
      } catch {
        memory = null;
      }
      return memory;
    },
    save(token) {
      memory = token;
      if (!deps.safeStorage.isEncryptionAvailable()) return { persisted: false };
      try {
        writeFileSync(file, deps.safeStorage.encryptString(token), { mode: 0o600 });
        return { persisted: true };
      } catch {
        return { persisted: false };
      }
    },
    clear() {
      memory = null;
      try {
        rmSync(file, { force: true });
      } catch {
        // Berkas terkunci: tokennya sudah dicabut di server, jadi yang tersisa di disk tidak berlaku lagi.
      }
    },
  };
}
