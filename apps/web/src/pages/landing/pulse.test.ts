import { describe, expect, it } from "vitest";
import { alertAt, beatPath, landedIndex, MOTION_START, PULSE_AT, runAt, signalAt, STATIC_PROGRESS } from "./pulse";

describe("skenario run contoh", () => {
  it("berulang tanpa batas dengan nomor run yang terus naik", () => {
    expect(runAt(8).status).toBe(runAt(0).status);
    expect(runAt(8).number).toBe(runAt(0).number + 8);
  });

  it("jumlah test setiap run sama, dan status sesuai angkanya", () => {
    const totals = new Set<number>();
    for (let i = 0; i < 8; i++) {
      const run = runAt(i);
      totals.add(run.passed + run.failed);
      expect(run.status).toBe(run.failed > 0 ? "failed" : run.flaky > 0 ? "flaky" : "passed");
    }
    expect(totals.size).toBe(1);
  });

  it("run mendarat saat puncak denyutnya dilewati, bukan saat detaknya dimulai", () => {
    expect(landedIndex(5 + PULSE_AT - 0.01)).toBe(4);
    expect(landedIndex(5 + PULSE_AT)).toBe(5);
  });

  it("memberi tahu hanya saat CI baru gagal atau baru pulih, seperti aplikasinya", () => {
    const alerts = Array.from({ length: 8 }, (_, i) => alertAt(i + 8));
    expect(alerts.filter((a) => a === "failed")).toHaveLength(1);
    expect(alerts.filter((a) => a === "recovered")).toHaveLength(1);
    expect(alerts.indexOf("recovered")).toBe(alerts.indexOf("failed") + 1);
  });

  it("tanpa animasi menampilkan momen pulih; dengan animasi run gagal datang dalam tiga detak pertama", () => {
    expect(alertAt(landedIndex(STATIC_PROGRESS))).toBe("recovered");
    const first = landedIndex(MOTION_START);
    expect([1, 2, 3].map((n) => runAt(first + n).status)).toContain("failed");
  });
});

describe("bentuk denyut", () => {
  it("lulus memuncak ke atas, gagal menukik ke bawah", () => {
    const failedAt = Array.from({ length: 8 }, (_, i) => i).find((i) => runAt(i).status === "failed")!;
    const passedAt = Array.from({ length: 8 }, (_, i) => i).find((i) => runAt(i).status === "passed")!;
    expect(signalAt(passedAt + PULSE_AT)).toBeGreaterThan(0.7);
    expect(signalAt(failedAt + PULSE_AT)).toBeLessThan(-0.7);
  });

  it("tetap di dalam bidang gambar dan menyambung mulus antar detak", () => {
    for (let p = 0; p <= 8; p += 0.005) expect(Math.abs(signalAt(p))).toBeLessThanOrEqual(1);
    for (let i = 1; i <= 8; i++) expect(Math.abs(signalAt(i - 1e-6) - signalAt(i))).toBeLessThan(0.02);
  });

  it("path satu detak membentang penuh dari 0 sampai lebarnya", () => {
    const xs = [...beatPath("passed", 180, 80, 100).matchAll(/[ML](-?[\d.]+) /g)].map((m) => Number(m[1]));
    expect(xs[0]).toBe(0);
    expect(xs.at(-1)).toBe(180);
  });
});
