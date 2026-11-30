import { and, desc, eq, ne, sql } from "drizzle-orm";
import type { Queryable } from "../../db/client.js";
import { notificationEvents, runs, testCases, testResults } from "../../db/schema.js";
import { newFlakyTests, runStatus, runTransition } from "./domain/events.js";

/**
 * Kunci transaksi per (project, branch) untuk ingest: upload ke branch yang sama diserialkan sehingga "run sebelumnya"
 * selalu run yang commit lebih dulu (Review Focus 2). Diambil sebagai pernyataan pertama transaksi ingest, sebelum
 * kunci baris project (urutan kunci: branch → project).
 */
export async function lockBranch(tx: Queryable, projectId: string, branch: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`ingest:${projectId}:${branch}`}, 0))`);
}

/** Menghapus kejadian project ini yang lebih tua dari 30 hari (waktu database). */
export async function purgeOldEvents(tx: Queryable, projectId: string): Promise<void> {
  await tx
    .delete(notificationEvents)
    .where(and(eq(notificationEvents.projectId, projectId), sql`${notificationEvents.createdAt} < now() - interval '30 days'`));
}

/**
 * Kejadian dari satu run yang baru disimpan (spec Tahap 6 §5.2): transisi status branch dan test flaky baru.
 * Pemanggil sudah memegang `lockBranch` untuk branch ini.
 */
export async function recordRunEvents(
  tx: Queryable,
  input: {
    projectId: string;
    branch: string;
    runId: string;
    runName: string | null;
    version: string | null;
    totals: { failed: number; total: number };
  },
): Promise<void> {
  const { projectId, branch, runId } = input;
  const [previous] = await tx
    .select({ failed: runs.failed })
    .from(runs)
    .where(and(eq(runs.projectId, projectId), eq(runs.branch, branch), ne(runs.id, runId)))
    .orderBy(desc(runs.createdAt), desc(runs.id))
    .limit(1);
  const transition = runTransition(previous ? runStatus(previous) : null, runStatus(input.totals));
  if (transition) {
    await tx.insert(notificationEvents).values({
      projectId,
      kind: transition,
      branch,
      runId,
      payload: { runName: input.runName, failed: input.totals.failed, total: input.totals.total, version: input.version },
    });
  }

  const flaky = await tx
    .select({ testCaseId: testResults.testCaseId, suite: testCases.suite, name: testCases.name })
    .from(testResults)
    .innerJoin(testCases, eq(testCases.id, testResults.testCaseId))
    .where(and(eq(testResults.runId, runId), eq(testResults.flakyInRun, true)));
  if (flaky.length > 0) {
    // Hasil flaky lain di branch yang sama dalam 30 hari sebelum run ini.
    const recent = await tx.execute<{ test_case_id: string }>(sql`
      select distinct tr.test_case_id
      from ${testResults} tr
      join ${runs} r on r.id = tr.run_id
      where r.project_id = ${projectId} and r.branch = ${branch} and r.id <> ${runId} and tr.flaky_in_run
        and r.created_at >= (select created_at from ${runs} where id = ${runId}) - interval '30 days'
        and tr.test_case_id in (select test_case_id from ${testResults} where run_id = ${runId} and flaky_in_run)`);
    const fresh = newFlakyTests(flaky, new Set(recent.rows.map((r) => r.test_case_id)));
    if (fresh) {
      await tx.insert(notificationEvents).values({ projectId, kind: "flaky_new", branch, runId, payload: fresh });
    }
  }
  await purgeOldEvents(tx, projectId);
}

/** Kejadian laporan crowd baru, ditulis di transaksi pengiriman laporan. */
export async function recordCrowdReportEvent(
  tx: Queryable,
  input: { projectId: string; crowdReportId: string; number: number; title: string; cycleNumber: number; cycleTitle: string },
): Promise<void> {
  await tx.insert(notificationEvents).values({
    projectId: input.projectId,
    kind: "crowd_report_submitted",
    crowdReportId: input.crowdReportId,
    payload: { number: input.number, title: input.title, cycleNumber: input.cycleNumber, cycleTitle: input.cycleTitle },
  });
  await purgeOldEvents(tx, input.projectId);
}
