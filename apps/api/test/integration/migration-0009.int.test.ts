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
/** Migrasi 0000–0008 = skema sebelum laporan crowd disembunyikan dari publik (ADR 0009). */
const BEFORE_0009 = 9;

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

describe("migrasi 0009 (laporan crowd tidak publik) di atas data lama", () => {
  const admin = new pg.Pool({ connectionString: inject("databaseUrl"), max: 1 });
  let pool: pg.Pool;
  let tmpFolder: string;
  const dbName = `mig0009_${randomUUID().replaceAll("-", "")}`;
  const ids = { owner: randomUUID(), project: randomUUID(), cycle: randomUUID() };

  const insertReport = (number: number, extra: { column: string; value: string } | null) =>
    pool.query(
      `insert into crowd_reports (project_id, cycle_id, number, reporter_id, title, steps, expected, actual, environment, suggested_severity${extra ? `, ${extra.column}` : ""})
       values ($1, $2, $3, $4, 'Laporan', 'Langkah', 'Berhasil', 'Gagal', 'Chrome', 'major'${extra ? `, ${extra.value}` : ""})`,
      [ids.project, ids.cycle, number, ids.owner],
    );

  beforeAll(async () => {
    await admin.query(`create database ${dbName}`);
    const url = new URL(inject("databaseUrl"));
    url.pathname = `/${dbName}`;
    pool = new pg.Pool({ connectionString: url.toString(), max: 2 });
    tmpFolder = await truncatedMigrations(BEFORE_0009);
    await migrate(drizzle(pool, { schema }), { migrationsFolder: tmpFolder });
    await pool.query("insert into users (id, email, name, password_hash) values ($1, 'pemilik@example.test', 'Pemilik', 'x')", [ids.owner]);
    await pool.query("insert into projects (id, name, slug, created_by) values ($1, 'Lama', 'proyek-lama', $2)", [ids.project, ids.owner]);
    await pool.query("insert into crowd_cycles (id, project_id, number, title, status, created_by) values ($1, $2, 1, 'Uji rilis', 'open', $3)", [
      ids.cycle,
      ids.project,
      ids.owner,
    ]);
    await insertReport(1, null);
    await insertReport(2, { column: "hide_from_known_issues", value: "true" });
    await runMigrations(drizzle(pool, { schema }));
  });

  afterAll(async () => {
    await closePoolAndDropDatabase(admin, pool, dbName);
    await admin.end();
    await rm(tmpFolder, { recursive: true, force: true });
  });

  it("laporan lama dan laporan baru sama-sama tersembunyi dari publik", async () => {
    await insertReport(3, null);
    const rows = await pool.query("select number, hide_from_known_issues as hidden from crowd_reports order by number");
    expect(rows.rows).toEqual([
      { number: 1, hidden: true },
      { number: 2, hidden: true },
      { number: 3, hidden: true },
    ]);
  });
});
