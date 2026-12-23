import { FEED_PAGE_SIZE, feedEventDto, type DesktopProjectDto, type DesktopSummaryDto, type FeedEventDto, type FeedPageDto } from "@testpulse/shared";
import type { FastifyInstance } from "fastify";
import { withStatementTimeout } from "../../db/client.js";
import { fieldError } from "../bugs/errors.js";
import { revokeDesktopToken } from "../devices/repository.js";
import { requireDesktopToken } from "../devices/token-auth.js";
import { READ_STATEMENT_TIMEOUT_MS, type ReadRoutesOptions } from "../results/read.routes.js";
import { decodeFeedCursor, encodeFeedCursor, isGap } from "./domain/events.js";
import { headEventId, listFeed, listMemberProjects, projectSummary, type FeedRow } from "./feed.repository.js";

/** Path web tujuan setiap kejadian (spec Tahap 6 §6.1). */
function eventPath(row: FeedRow): string {
  const base = `/p/${encodeURIComponent(row.slug)}`;
  switch (row.kind) {
    case "run_failed":
    case "run_recovered":
      return row.runId ? `${base}/runs/${row.runId}` : `${base}/runs`;
    case "flaky_new":
      return row.branch ? `${base}/flaky?branch=${encodeURIComponent(row.branch)}` : `${base}/flaky`;
    case "crowd_report_submitted":
      return `${base}/crowd-reports/${String(row.payload["number"])}`;
  }
}

function toEventDto(row: FeedRow): FeedEventDto {
  return feedEventDto.parse({
    id: row.id,
    kind: row.kind,
    project: { slug: row.slug, name: row.name },
    branch: row.branch,
    createdAt: row.createdAt.toISOString(),
    path: eventPath(row),
    data: row.payload,
  });
}

/** Endpoint aplikasi desktop; hanya menerima token desktop `tpd_…` (cookie sesi tidak berlaku). */
export async function desktopRoutes(app: FastifyInstance, opts: ReadRoutesOptions = {}): Promise<void> {
  const desktopOnly = { preHandler: [requireDesktopToken] };
  const statementTimeoutMs = opts.statementTimeoutMs ?? READ_STATEMENT_TIMEOUT_MS;

  app.get<{ Querystring: { cursor?: string } }>("/desktop/feed", desktopOnly, async (req): Promise<FeedPageDto> => {
    const now = app.now();
    const raw = req.query.cursor;
    if (raw === undefined || raw === "") {
      const head = await headEventId(app.db);
      return { events: [], nextCursor: encodeFeedCursor(head, now), gap: false };
    }
    const cursor = decodeFeedCursor(raw);
    if (!cursor) throw fieldError("cursor", "Cursor tidak valid");
    const { head, rows } = await withStatementTimeout(app.db, statementTimeoutMs, async (db) => {
      const headId = await headEventId(db);
      return { head: headId, rows: await listFeed(db, req.desktop!.user.id, cursor.id, headId) };
    });
    // Halaman penuh: lanjut dari kejadian terakhir. Selain itu semua sampai `head` sudah diperiksa, termasuk yang bukan
    // untuk pengguna ini, sehingga bergabung ke project atau naik role tidak memunculkan kejadian lama.
    const last = rows.length === FEED_PAGE_SIZE ? rows.at(-1) : undefined;
    return {
      events: rows.map(toEventDto),
      nextCursor: last ? encodeFeedCursor(last.id, last.createdAt) : encodeFeedCursor(head, now),
      gap: isGap(cursor.at, now),
    };
  });

  app.get("/desktop/summary", desktopOnly, async (req): Promise<DesktopSummaryDto> => {
    const projects = await withStatementTimeout(app.db, statementTimeoutMs, async (db) => {
      const member = await listMemberProjects(db, req.desktop!.user.id);
      const result = [];
      for (const project of member) result.push(await projectSummary(db, project));
      return result;
    });
    return { projects };
  });

  app.get("/desktop/projects", desktopOnly, async (req): Promise<DesktopProjectDto[]> => {
    const rows = await listMemberProjects(app.db, req.desktop!.user.id);
    return rows.map(({ slug, name, role }) => ({ slug, name, role }));
  });

  app.delete("/desktop/session", desktopOnly, async (req, reply) => {
    await revokeDesktopToken(app.db, req.desktop!.user.id, req.desktop!.tokenId, app.now());
    return reply.status(204).send();
  });
}
