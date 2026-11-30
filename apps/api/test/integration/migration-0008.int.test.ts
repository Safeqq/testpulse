import { randomUUID } from "node:crypto";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { runMigrations } from "../../src/db/migrate.js";
import * as schema from "../../src/db/schema.js";
import { closePoolAndDropDatabase } from "./drop-database.js";

const drizzleFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));
/** Migrasi 0000–0007 = skema Tahap 5 lengkap; 0008 menambah tabel desktop (spec Tahap 6 §7). */
const BEFORE_0008 = 8;

interface Journal {
  entries: { tag: string }[];
}

async function truncatedMigrations(count: number): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "tp-migrations-"));
  await cp(drizzleFolder, dir, { recursive: true });
  const journalPath = path.join(dir, "meta", "_journal.json");
  const journal = JSON.parse(await readFile(journalPath, "utf8")) as Journal;
  journal.entries = journal.entries.slice(0, count);
  await writeFile(journalPath, JSON.stringify(journal));
  return dir;
}

const pgCode = (error: unknown) => (error as { code?: string }).code;

describe("migrasi 0008 (desktop) di atas data Tahap 5", () => {
  const admin = new pg.Pool({ connectionString: inject("databaseUrl"), max: 1 });
  let pool: pg.Pool;
  let tmpFolder: string;
  const dbName = `mig0008_${randomUUID().replaceAll("-", "")}`;
  const ids = {
    owner: randomUUID(),
    project: randomUUID(),
    run: randomUUID(),
    cycle: randomUUID(),
    report: randomUUID(),
  };

  beforeAll(async () => {
    await admin.query(`create database ${dbName}`);
    const url = new URL(inject("databaseUrl"));
    url.pathname = `/${dbName}`;
    pool = new pg.Pool({ connectionString: url.toString(), max: 2 });

    // 1. DB sampai skema 0007 dengan data Tahap 5 (run, cycle, laporan crowd).
    tmpFolder = await truncatedMigrations(BEFORE_0008);
    await migrate(drizzle(pool, { schema }), { migrationsFolder: tmpFolder });
    await pool.query("insert into users (id, email, name, password_hash) values ($1, 'pemilik@example.test', 'Pemilik', 'x')", [ids.owner]);
    await pool.query("insert into projects (id, name, slug, created_by, cycle_seq, crowd_report_seq) values ($1, 'Lama', 'proyek-lama', $2, 1, 1)", [
      ids.project,
      ids.owner,
    ]);
    await pool.query(
      "insert into runs (id, project_id, branch, duration_ms, total, passed, failed, skipped, flaky) values ($1, $2, 'main', 10, 2, 1, 1, 0, 0)",
      [ids.run, ids.project],
    );
    await pool.query(
      "insert into crowd_cycles (id, project_id, number, title, status, created_by) values ($1, $2, 1, 'Uji rilis', 'open', $3)",
      [ids.cycle, ids.project, ids.owner],
    );
    await pool.query(
      `insert into crowd_reports (id, project_id, cycle_id, number, reporter_id, title, steps, expected, actual, environment, suggested_severity)
       values ($1, $2, $3, 1, $4, 'Laporan lama', 'Langkah satu dua', 'Berhasil', 'Gagal', 'Chrome', 'major')`,
      [ids.report, ids.project, ids.cycle, ids.owner],
    );

    // 2. Terapkan semua migrasi (menambah 0008).
    await runMigrations(drizzle(pool, { schema }));
  });

  afterAll(async () => {
    await closePoolAndDropDatabase(admin, pool, dbName);
    await admin.end();
    await rm(tmpFolder, { recursive: true, force: true });
  });

  it("data Tahap 5 utuh; tabel desktop ada dan kosong", async () => {
    expect((await pool.query("select count(*)::int as n from runs where id = $1", [ids.run])).rows[0]).toEqual({ n: 1 });
    expect((await pool.query("select title from crowd_reports where id = $1", [ids.report])).rows[0]).toEqual({ title: "Laporan lama" });
    for (const table of ["device_codes", "desktop_tokens", "notification_events"]) {
      expect((await pool.query(`select count(*)::int as n from ${table}`)).rows[0]).toEqual({ n: 0 });
    }
  });

  it("user_code unik hanya di antara kode yang masih aktif (pending/approved)", async () => {
    const insert = (status: string) =>
      pool.query(
        "insert into device_codes (device_code_hash, user_code, client_name, status, expires_at) values ($1, 'ABCD-2345', 'Desktop', $2, now() + interval '10 minutes')",
        [randomUUID(), status],
      );
    await insert("consumed");
    await insert("pending");
    await insert("denied");
    const duplicate = await insert("approved").catch((error: unknown) => error);
    expect(pgCode(duplicate)).toBe("23505");
    const badStatus = await insert("unknown").catch((error: unknown) => error);
    expect(pgCode(badStatus)).toBe("23514");
  });

  it("kejadian notifikasi: jenis dicek, run dan laporan set null, project cascade", async () => {
    const event = (kind: string) =>
      pool.query(
        "insert into notification_events (project_id, kind, branch, run_id, crowd_report_id, payload) values ($1, $2, 'main', $3, $4, '{}'::jsonb) returning id",
        [ids.project, kind, ids.run, ids.report],
      );
    await event("run_failed");
    const badKind = await event("bug_assigned").catch((error: unknown) => error);
    expect(pgCode(badKind)).toBe("23514");

    await pool.query("delete from runs where id = $1", [ids.run]);
    expect((await pool.query("select run_id, crowd_report_id from notification_events")).rows[0]).toEqual({
      run_id: null,
      crowd_report_id: ids.report,
    });
    await pool.query("delete from projects where id = $1", [ids.project]);
    expect((await pool.query("select count(*)::int as n from notification_events")).rows[0]).toEqual({ n: 0 });
  });

  it("token desktop: hash unik, terhapus bersama user", async () => {
    const user = randomUUID();
    await pool.query("insert into users (id, email, name, password_hash) values ($1, 'desk@example.test', 'Desk', 'x')", [user]);
    await pool.query("insert into desktop_tokens (user_id, token_hash, name) values ($1, 'h1', 'Desktop')", [user]);
    const duplicate = await pool
      .query("insert into desktop_tokens (user_id, token_hash, name) values ($1, 'h1', 'Desktop 2')", [user])
      .catch((error: unknown) => error);
    expect(pgCode(duplicate)).toBe("23505");
    await pool.query("delete from users where id = $1", [user]);
    expect((await pool.query("select count(*)::int as n from desktop_tokens")).rows[0]).toEqual({ n: 0 });
  });
});
