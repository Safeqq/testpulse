import type { DesktopSummaryDto } from "@testpulse/shared";
import { describe, expect, it } from "vitest";
import { trayModel } from "./tray-state.js";

type Project = DesktopSummaryDto["projects"][number];

function project(over: Partial<Project> & { slug: string; name: string }): Project {
  return { role: "admin", branch: "main", lastRun: null, flakyCount: 0, awaitingTriage: null, ...over };
}
function run(status: "passed" | "failed", failed = 0): NonNullable<Project["lastRun"]> {
  return { id: "r1", status, failed, total: 40, createdAt: "2026-11-30T10:00:00.000Z", path: "/p/x/runs/r1" };
}

const TOKO = project({ slug: "toko-demo", name: "Toko Demo", lastRun: run("failed", 3), flakyCount: 2, awaitingTriage: 1 });
const BLOG = project({ slug: "blog", name: "Blog", lastRun: run("passed") });
const all = () => true;

describe("trayModel", () => {
  it("belum masuk: abu-abu, tanpa menu project", () => {
    expect(trayModel({ status: "signed_out", summary: { projects: [TOKO] }, watched: all, paused: false })).toEqual({
      icon: "grey",
      badge: false,
      tooltip: "TestPulse · Belum masuk",
      items: [],
    });
  });

  it("label per project mengikuti spec §8.2 dan membuka dashboard project", () => {
    const model = trayModel({ status: "connected", summary: { projects: [TOKO, BLOG] }, watched: all, paused: false });
    expect(model.items).toEqual([
      { label: "● Toko Demo · main: gagal 3 test · 2 flaky · 1 laporan", path: "/p/toko-demo" },
      { label: "● Blog · main: lulus", path: "/p/blog" },
    ]);
  });

  it("project tanpa run dan tanpa branch", () => {
    const fresh = project({ slug: "baru", name: "Baru", branch: null });
    expect(trayModel({ status: "connected", summary: { projects: [fresh] }, watched: all, paused: false }).items).toEqual([
      { label: "● Baru: belum ada run", path: "/p/baru" },
    ]);
  });

  it("merah bila ada project dipantau yang gagal, titik bila ada laporan menunggu triase", () => {
    const model = trayModel({ status: "connected", summary: { projects: [TOKO, BLOG] }, watched: all, paused: false });
    expect(model.icon).toBe("red");
    expect(model.badge).toBe(true);
    expect(model.tooltip).toBe("TestPulse · 1 project gagal");
  });

  it("hijau bila semua project yang dipantau lulus (project gagal yang tidak dipantau diabaikan)", () => {
    const model = trayModel({ status: "connected", summary: { projects: [TOKO, BLOG] }, watched: (s) => s === "blog", paused: false });
    expect(model).toEqual({ icon: "green", badge: false, tooltip: "TestPulse · semua lulus", items: [{ label: "● Blog · main: lulus", path: "/p/blog" }] });
  });

  it("awaitingTriage null (viewer) atau 0 tidak memberi titik dan tidak ditulis", () => {
    const viewer = project({ slug: "v", name: "V", lastRun: run("passed"), awaitingTriage: 0 });
    const model = trayModel({ status: "connected", summary: { projects: [viewer, BLOG] }, watched: all, paused: false });
    expect(model.badge).toBe(false);
    expect(model.items[0]?.label).toBe("● V · main: lulus");
  });

  it("tidak terhubung: abu-abu, ringkasan terakhir tetap ditampilkan", () => {
    const model = trayModel({ status: "offline", summary: { projects: [TOKO] }, watched: all, paused: false });
    expect(model.icon).toBe("grey");
    expect(model.badge).toBe(false);
    expect(model.tooltip).toBe("TestPulse · Tidak terhubung");
    expect(model.items).toHaveLength(1);
  });

  it("terhubung tetapi ringkasan belum ada: abu-abu tanpa item", () => {
    expect(trayModel({ status: "connected", summary: null, watched: all, paused: false })).toEqual({
      icon: "grey",
      badge: false,
      tooltip: "TestPulse · Memuat…",
      items: [],
    });
  });

  it("tidak ada project yang dipantau: abu-abu, bukan 'semua lulus'", () => {
    const none = { icon: "grey", badge: false, items: [] };
    expect(trayModel({ status: "connected", summary: { projects: [TOKO] }, watched: () => false, paused: false })).toEqual({ ...none, tooltip: "TestPulse · tidak ada project dipantau" });
    expect(trayModel({ status: "connected", summary: { projects: [] }, watched: all, paused: false })).toEqual({ ...none, tooltip: "TestPulse · belum ada project" });
  });

  it("jeda notifikasi ditulis di tooltip", () => {
    expect(trayModel({ status: "connected", summary: { projects: [BLOG] }, watched: all, paused: true }).tooltip).toBe(
      "TestPulse · semua lulus · notifikasi dijeda",
    );
  });

  it("menghitung beberapa project gagal", () => {
    const other = project({ slug: "o", name: "O", lastRun: run("failed", 1) });
    expect(trayModel({ status: "connected", summary: { projects: [TOKO, other] }, watched: all, paused: false }).tooltip).toBe(
      "TestPulse · 2 project gagal",
    );
  });
});
