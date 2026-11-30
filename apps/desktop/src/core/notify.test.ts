import type { FeedEventDto } from "@testpulse/shared";
import { describe, expect, it } from "vitest";
import { buildNotifications, type NotifyContext } from "./notify.js";

const TOKO = { slug: "toko-demo", name: "Toko Demo" };
const LAIN = { slug: "lain", name: "Project Lain" };
const NOW = new Date("2026-11-30T10:00:00.000Z");

let seq = 0;
function base(project = TOKO, branch: string | null = "main") {
  seq += 1;
  return { id: String(seq), project, branch, createdAt: NOW.toISOString(), path: `/p/${project.slug}/x/${seq}` };
}
const failed = (over: Partial<{ project: typeof TOKO; branch: string | null; runName: string | null; failed: number }> = {}): FeedEventDto => ({
  ...base(over.project, over.branch === undefined ? "main" : over.branch),
  kind: "run_failed",
  data: { runName: over.runName === undefined ? "CI #12" : over.runName, failed: over.failed ?? 3, total: 40, version: null },
});
const recovered = (project = TOKO, branch: string | null = "main"): FeedEventDto => ({
  ...base(project, branch),
  kind: "run_recovered",
  data: { runName: "CI #13", failed: 0, total: 40, version: null },
});
const flaky = (count: number, names: string[], project = TOKO): FeedEventDto => ({ ...base(project), kind: "flaky_new", data: { count, names } });
const crowd = (n: number, project = TOKO): FeedEventDto => ({
  ...base(project, null),
  kind: "crowd_report_submitted",
  data: { number: n, title: `Tombol bayar ${n} tidak merespons`, cycleNumber: 1, cycleTitle: "Siklus 1" },
});

function ctx(over: Partial<NotifyContext> = {}): NotifyContext {
  return {
    kinds: { runs: true, flaky: true, crowd: true },
    watched: () => true,
    defaultBranch: () => "main",
    pausedUntil: null,
    now: NOW,
    ...over,
  };
}

describe("buildNotifications: teks (spec §8.2)", () => {
  it("run_failed", () => {
    const e = failed();
    expect(buildNotifications([e], ctx())).toEqual([{ title: "CI gagal · Toko Demo", body: "main: 3 test gagal (CI #12)", path: e.path }]);
  });

  it("run_failed tanpa nama run tidak menampilkan tanda kurung", () => {
    expect(buildNotifications([failed({ runName: null, failed: 1 })], ctx())[0]?.body).toBe("main: 1 test gagal");
  });

  it("kejadian run tanpa branch tidak menulis awalan branch", () => {
    const noDefault = ctx({ defaultBranch: () => null });
    expect(buildNotifications([failed({ branch: null })], noDefault)[0]?.body).toBe("3 test gagal (CI #12)");
    expect(buildNotifications([recovered(TOKO, null)], noDefault)[0]?.body).toBe("semua test lulus");
  });

  it("run_recovered", () => {
    const e = recovered();
    expect(buildNotifications([e], ctx())).toEqual([{ title: "Kembali hijau · Toko Demo", body: "main: semua test lulus", path: e.path }]);
  });

  it("flaky_new: maksimal 2 nama lalu 'dan n lainnya'", () => {
    expect(buildNotifications([flaky(1, ["login"])], ctx())[0]).toMatchObject({ title: "Test flaky baru · Toko Demo", body: "login" });
    expect(buildNotifications([flaky(2, ["login", "bayar"])], ctx())[0]?.body).toBe("login, bayar");
    expect(buildNotifications([flaky(3, ["login", "bayar", "keranjang"])], ctx())[0]?.body).toBe("login, bayar dan 1 lainnya");
    expect(buildNotifications([flaky(9, ["a", "b", "c", "d", "e"])], ctx())[0]?.body).toBe("a, b dan 7 lainnya");
  });

  it("crowd_report_submitted", () => {
    const e = crowd(7);
    expect(buildNotifications([e], ctx())).toEqual([{ title: "Laporan crowd baru · Toko Demo", body: "CR-7 · Tombol bayar 7 tidak merespons", path: e.path }]);
  });
});

describe("buildNotifications: agregasi", () => {
  it("3 kejadian sejenis di satu project tetap terpisah", () => {
    const out = buildNotifications([crowd(1), crowd(2), crowd(3)], ctx());
    expect(out.map((n) => n.body)).toEqual([
      "CR-1 · Tombol bayar 1 tidak merespons",
      "CR-2 · Tombol bayar 2 tidak merespons",
      "CR-3 · Tombol bayar 3 tidak merespons",
    ]);
  });

  it("4 kejadian sejenis digabung menjadi satu notifikasi ke dashboard project", () => {
    expect(buildNotifications([crowd(1), crowd(2), crowd(3), crowd(4)], ctx())).toEqual([
      { title: "4 laporan crowd baru · Toko Demo", body: "Buka TestPulse untuk melihat semuanya.", path: "/p/toko-demo" },
    ]);
    expect(buildNotifications([flaky(1, ["a"]), flaky(1, ["b"]), flaky(1, ["c"]), flaky(1, ["d"])], ctx())[0]?.title).toBe("4 test flaky baru · Toko Demo");
  });

  it("run_failed dan run_recovered dihitung sebagai satu jenis: kejadian CI", () => {
    const out = buildNotifications([failed(), recovered(), failed(), recovered()], ctx());
    expect(out).toEqual([{ title: "4 kejadian CI · Toko Demo", body: "Buka TestPulse untuk melihat semuanya.", path: "/p/toko-demo" }]);
  });

  it("agregasi per project dan per jenis; urutan mengikuti kejadian pertama tiap kelompok", () => {
    const events = [crowd(1, LAIN), failed(), crowd(1), crowd(2), crowd(3), crowd(4), crowd(2, LAIN)];
    const out = buildNotifications(events, ctx());
    expect(out.map((n) => n.title)).toEqual([
      "Laporan crowd baru · Project Lain",
      "CI gagal · Toko Demo",
      "4 laporan crowd baru · Toko Demo",
      "Laporan crowd baru · Project Lain",
    ]);
  });
});

describe("buildNotifications: penyaringan", () => {
  it("hanya kejadian run di branch default", () => {
    const out = buildNotifications([failed({ branch: "fitur-x" }), recovered(TOKO, "main"), failed({ branch: null })], ctx());
    expect(out.map((n) => n.title)).toEqual(["Kembali hijau · Toko Demo"]);
  });

  it("branch default belum diketahui → kejadian run tidak disaring", () => {
    const out = buildNotifications([failed({ branch: "fitur-x" })], ctx({ defaultBranch: () => null }));
    expect(out).toHaveLength(1);
  });

  it("branch tidak menyaring flaky dan crowd", () => {
    const out = buildNotifications([flaky(1, ["a"]), crowd(1)], ctx({ defaultBranch: () => "lain" }));
    expect(out).toHaveLength(2);
  });

  it("project yang tidak dipantau dibuang", () => {
    const out = buildNotifications([crowd(1), crowd(2, LAIN)], ctx({ watched: (slug) => slug === "lain" }));
    expect(out.map((n) => n.title)).toEqual(["Laporan crowd baru · Project Lain"]);
  });

  it("jenis notifikasi yang dimatikan dibuang", () => {
    const events = [failed(), recovered(), flaky(1, ["a"]), crowd(1)];
    expect(buildNotifications(events, ctx({ kinds: { runs: false, flaky: true, crowd: true } })).map((n) => n.title)).toEqual([
      "Test flaky baru · Toko Demo",
      "Laporan crowd baru · Toko Demo",
    ]);
    expect(buildNotifications(events, ctx({ kinds: { runs: true, flaky: false, crowd: true } }))).toHaveLength(3);
    expect(buildNotifications(events, ctx({ kinds: { runs: true, flaky: true, crowd: false } }))).toHaveLength(3);
  });

  it("jeda: selama now < pausedUntil tidak ada notifikasi; tepat di batasnya jalan lagi", () => {
    const until = new Date(NOW.getTime() + 1);
    expect(buildNotifications([crowd(1)], ctx({ pausedUntil: until }))).toEqual([]);
    expect(buildNotifications([crowd(1)], ctx({ pausedUntil: NOW }))).toHaveLength(1);
    expect(buildNotifications([crowd(1)], ctx({ pausedUntil: new Date(NOW.getTime() - 1) }))).toHaveLength(1);
  });

  it("agregasi dihitung setelah penyaringan", () => {
    const events = [crowd(1), crowd(2), crowd(3), crowd(4, LAIN)];
    expect(buildNotifications(events, ctx({ watched: (slug) => slug === "toko-demo" }))).toHaveLength(3);
  });

  it("tanpa kejadian → tanpa notifikasi", () => {
    expect(buildNotifications([], ctx())).toEqual([]);
  });
});
