import pg from "pg";
import { inject } from "vitest";

/** Batas query baca untuk test ini: cukup longgar untuk kueri tanpa hambatan di runner sibuk, cukup singkat untuk file lain. */
export const LOCKED_READ_TIMEOUT_MS = 500;

/** Kunci advisory sesi (bentuk dua bilangan, terpisah dari kunci advisory aplikasi). */
const TABLE_LOCK_TESTS = [8128, 1] as const;

/**
 * Menjalankan test yang mengunci satu tabel penuh. Semua file integration berbagi satu database dan berjalan paralel,
 * jadi kunci tabel satu file ikut menahan query baca file lain. Karena itu hanya satu test semacam ini yang berjalan
 * pada satu waktu, termasuk pemeriksaan "tanpa hambatan → 200" setelah kuncinya dilepas: lakukan pemeriksaan itu di
 * dalam `run`. `whileLocked` menjalankan `check` selama `table` dikunci, lalu melepas kuncinya.
 */
export async function withTableLocks(run: (whileLocked: (table: string, check: () => Promise<void>) => Promise<void>) => Promise<void>): Promise<void> {
  const locker = new pg.Client({ connectionString: inject("databaseUrl") });
  await locker.connect();
  try {
    await locker.query("select pg_advisory_lock($1, $2)", [...TABLE_LOCK_TESTS]);
    await run(async (table, check) => {
      await locker.query("begin");
      try {
        await locker.query(`lock table ${table} in access exclusive mode`);
        await check();
      } finally {
        await locker.query("rollback");
      }
    });
  } finally {
    // Menutup koneksi juga melepas kunci advisory sesinya.
    await locker.end();
  }
}
