import type { FeedEvent } from "./poller.js";

export interface NotifyContext {
  kinds: { runs: boolean; flaky: boolean; crowd: boolean };
  watched: (slug: string) => boolean;
  /** Branch default project (dari ringkasan); null bila belum diketahui. */
  defaultBranch: (slug: string) => string | null;
  pausedUntil: Date | null;
  now: Date;
}

export interface Notification {
  title: string;
  body: string;
  path: string;
}

type Category = keyof NotifyContext["kinds"];

/** Lebih dari sekian kejadian sejenis di satu project dalam satu polling digabung (spec §8.2). */
const AGGREGATE_ABOVE = 3;

function category(event: FeedEvent): Category {
  switch (event.kind) {
    case "run_failed":
    case "run_recovered":
      return "runs";
    case "flaky_new":
      return "flaky";
    case "crowd_report_submitted":
      return "crowd";
  }
}

const AGGREGATE_TITLE: Record<Category, (n: number, project: string) => string> = {
  runs: (n, project) => `${n} kejadian CI · ${project}`,
  flaky: (n, project) => `${n} test flaky baru · ${project}`,
  crowd: (n, project) => `${n} laporan crowd baru · ${project}`,
};

function single(event: FeedEvent): Notification {
  const project = event.project.name;
  const branch = event.branch ? `${event.branch}: ` : "";
  switch (event.kind) {
    case "run_failed": {
      const runName = event.data.runName ? ` (${event.data.runName})` : "";
      return { title: `CI gagal · ${project}`, body: `${branch}${event.data.failed} test gagal${runName}`, path: event.path };
    }
    case "run_recovered":
      return { title: `Kembali hijau · ${project}`, body: `${branch}semua test lulus`, path: event.path };
    case "flaky_new": {
      const shown = event.data.names.slice(0, 2);
      const rest = event.data.count - shown.length;
      const body = rest > 0 ? `${shown.join(", ")} dan ${rest} lainnya` : shown.join(", ");
      return { title: `Test flaky baru · ${project}`, body, path: event.path };
    }
    case "crowd_report_submitted":
      return { title: `Laporan crowd baru · ${project}`, body: `CR-${event.data.number} · ${event.data.title}`, path: event.path };
  }
}

function wanted(event: FeedEvent, ctx: NotifyContext): boolean {
  const cat = category(event);
  if (!ctx.kinds[cat] || !ctx.watched(event.project.slug)) return false;
  if (cat !== "runs") return true;
  // Hanya kejadian run di branch default; bila branch default belum diketahui, kejadian ini yang menentukannya.
  const defaultBranch = ctx.defaultBranch(event.project.slug);
  return defaultBranch === null || event.branch === defaultBranch;
}

/** Notifikasi untuk kejadian satu polling, setelah jeda, project yang dipantau, jenis, dan branch default disaring. */
export function buildNotifications(events: FeedEvent[], ctx: NotifyContext): Notification[] {
  if (ctx.pausedUntil && ctx.now < ctx.pausedUntil) return [];
  const kept = events.filter((event) => wanted(event, ctx));
  const groupKey = (event: FeedEvent) => `${event.project.slug}\u0000${category(event)}`;
  const counts = new Map<string, number>();
  for (const event of kept) counts.set(groupKey(event), (counts.get(groupKey(event)) ?? 0) + 1);

  const out: Notification[] = [];
  const aggregated = new Set<string>();
  for (const event of kept) {
    const key = groupKey(event);
    const count = counts.get(key) as number;
    if (count <= AGGREGATE_ABOVE) {
      out.push(single(event));
    } else if (!aggregated.has(key)) {
      aggregated.add(key);
      out.push({
        title: AGGREGATE_TITLE[category(event)](count, event.project.name),
        body: "Buka TestPulse untuk melihat semuanya.",
        path: `/p/${encodeURIComponent(event.project.slug)}`,
      });
    }
  }
  return out;
}
