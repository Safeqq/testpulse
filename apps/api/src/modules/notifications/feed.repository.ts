import { FEED_PAGE_SIZE, type Role } from "@testpulse/shared";
import { and, asc, count, desc, eq, sql } from "drizzle-orm";
import type { Queryable } from "../../db/client.js";
import { crowdReports, memberships, notificationEvents, projects, runs } from "../../db/schema.js";
import { MAX_FLAKY_TESTS } from "../results/read.routes.js";
import { latestBranch, listFlakyTests } from "../results/repository.js";

export interface FeedRow {
  id: string;
  kind: "run_failed" | "run_recovered" | "flaky_new" | "crowd_report_submitted";
  branch: string | null;
  runId: string | null;
  payload: Record<string, unknown>;
  createdAt: Date;
  slug: string;
  name: string;
}

/** Id kejadian terbesar saat ini (cursor "sekarang"); id bigserial naik secara global. */
export async function headEventId(db: Queryable): Promise<string> {
  const [row] = await db.select({ id: sql<string>`coalesce(max(${notificationEvents.id}), 0)::text` }).from(notificationEvents);
  return row!.id;
}

/**
 * Kejadian dengan `afterId` < id <= `headId` dari project tempat pengguna saat ini menjadi anggota, sejak ia bergabung.
 * Kejadian crowd hanya untuk tester dan admin (spec Tahap 6 §6.1); keanggotaan dibaca setiap panggilan, jadi perubahan
 * role langsung berlaku.
 */
export async function listFeed(db: Queryable, userId: string, afterId: string, headId: string): Promise<FeedRow[]> {
  const rows = await db
    .select({
      id: sql<string>`${notificationEvents.id}::text`,
      kind: notificationEvents.kind,
      branch: notificationEvents.branch,
      runId: notificationEvents.runId,
      payload: notificationEvents.payload,
      createdAt: notificationEvents.createdAt,
      slug: projects.slug,
      name: projects.name,
    })
    .from(notificationEvents)
    .innerJoin(projects, eq(projects.id, notificationEvents.projectId))
    .innerJoin(memberships, and(eq(memberships.projectId, notificationEvents.projectId), eq(memberships.userId, userId)))
    .where(
      and(
        sql`${notificationEvents.id} > ${afterId}::bigint`,
        sql`${notificationEvents.id} <= ${headId}::bigint`,
        sql`${notificationEvents.createdAt} >= ${memberships.createdAt}`,
        sql`(${notificationEvents.kind} <> 'crowd_report_submitted' or ${memberships.role} in ('tester', 'admin'))`,
      ),
    )
    .orderBy(asc(notificationEvents.id))
    .limit(FEED_PAGE_SIZE);
  return rows;
}

export async function listMemberProjects(db: Queryable, userId: string) {
  return db
    .select({ id: projects.id, slug: projects.slug, name: projects.name, role: memberships.role })
    .from(memberships)
    .innerJoin(projects, eq(projects.id, memberships.projectId))
    .where(eq(memberships.userId, userId))
    .orderBy(asc(projects.name), asc(projects.slug)) as Promise<Array<{ id: string; slug: string; name: string; role: Role }>>;
}

/** Branch default = `main` bila ada run di `main`, selain itu branch run terbaru (aturan dashboard). */
async function defaultBranch(db: Queryable, projectId: string): Promise<string | null> {
  const [main] = await db.select({ id: runs.id }).from(runs).where(and(eq(runs.projectId, projectId), eq(runs.branch, "main"))).limit(1);
  return main ? "main" : latestBranch(db, projectId);
}

export async function projectSummary(db: Queryable, project: { id: string; slug: string; name: string; role: Role }) {
  const branch = await defaultBranch(db, project.id);
  let lastRun = null;
  let flakyCount = 0;
  if (branch !== null) {
    const [run] = await db
      .select({ id: runs.id, failed: runs.failed, total: runs.total, createdAt: runs.createdAt })
      .from(runs)
      .where(and(eq(runs.projectId, project.id), eq(runs.branch, branch)))
      .orderBy(desc(runs.createdAt), desc(runs.id))
      .limit(1);
    if (run) {
      lastRun = {
        id: run.id,
        status: run.failed > 0 ? ("failed" as const) : ("passed" as const),
        failed: run.failed,
        total: run.total,
        createdAt: run.createdAt.toISOString(),
        path: `/p/${encodeURIComponent(project.slug)}/runs/${run.id}`,
      };
    }
    flakyCount = (await listFlakyTests(db, project.id, branch, MAX_FLAKY_TESTS)).length;
  }
  let awaitingTriage: number | null = null;
  if (project.role !== "viewer") {
    const [row] = await db
      .select({ n: count() })
      .from(crowdReports)
      .where(and(eq(crowdReports.projectId, project.id), eq(crowdReports.status, "submitted")));
    awaitingTriage = row?.n ?? 0;
  }
  return { slug: project.slug, name: project.name, role: project.role, branch, lastRun, flakyCount, awaitingTriage };
}
