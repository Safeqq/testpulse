import type { DesktopSummaryDto } from "@testpulse/shared";

export type ConnectionStatus = "signed_out" | "connected" | "offline";

export interface TrayModel {
  icon: "grey" | "green" | "red";
  /** Titik di ikon: ada laporan crowd yang menunggu triase. */
  badge: boolean;
  tooltip: string;
  items: Array<{ label: string; path: string }>;
}

type SummaryProject = DesktopSummaryDto["projects"][number];

function label(project: SummaryProject): string {
  const branch = project.branch ? ` · ${project.branch}` : "";
  const run = project.lastRun;
  const status = run === null ? "belum ada run" : run.status === "failed" ? `gagal ${run.failed} test` : "lulus";
  const flaky = project.flakyCount > 0 ? ` · ${project.flakyCount} flaky` : "";
  const reports = project.awaitingTriage ? ` · ${project.awaitingTriage} laporan` : "";
  return `● ${project.name}${branch}: ${status}${flaky}${reports}`;
}

/** Ikon, tooltip, dan menu project tray (spec §8.2). */
export function trayModel(input: {
  status: ConnectionStatus;
  summary: DesktopSummaryDto | null;
  watched: (slug: string) => boolean;
  paused: boolean;
}): TrayModel {
  const pausedSuffix = input.paused ? " · notifikasi dijeda" : "";
  if (input.status === "signed_out") return { icon: "grey", badge: false, tooltip: "TestPulse · Belum masuk", items: [] };
  const projects = (input.summary?.projects ?? []).filter((p) => input.watched(p.slug));
  const items = projects.map((p) => ({ label: label(p), path: `/p/${encodeURIComponent(p.slug)}` }));
  if (input.status === "offline") return { icon: "grey", badge: false, tooltip: `TestPulse · Tidak terhubung${pausedSuffix}`, items };
  if (input.summary === null) return { icon: "grey", badge: false, tooltip: `TestPulse · Memuat…${pausedSuffix}`, items };

  if (projects.length === 0) {
    const reason = input.summary.projects.length === 0 ? "belum ada project" : "tidak ada project dipantau";
    return { icon: "grey", badge: false, tooltip: `TestPulse · ${reason}${pausedSuffix}`, items };
  }

  const failing = projects.filter((p) => p.lastRun?.status === "failed").length;
  return {
    icon: failing > 0 ? "red" : "green",
    badge: projects.some((p) => (p.awaitingTriage ?? 0) > 0),
    tooltip: `TestPulse · ${failing > 0 ? `${failing} project gagal` : "semua lulus"}${pausedSuffix}`,
    items,
  };
}
