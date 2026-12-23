import { describe, expect, it } from "vitest";
import { encodeCursor } from "../../crowd/cursor.js";
import { decodeFeedCursor, encodeFeedCursor, isGap, newFlakyTests, retentionCutoff, runStatus, runTransition } from "./events.js";

const NOW = new Date("2026-11-30T10:00:00.000Z");
const DAY = 86_400_000;

describe("runStatus dan runTransition (spec Tahap 6 §5.2)", () => {
  it("gagal bila ada test gagal", () => {
    expect(runStatus({ failed: 0 })).toBe("passed");
    expect(runStatus({ failed: 1 })).toBe("failed");
  });

  it.each([
    [null, "failed", "run_failed"],
    [null, "passed", null],
    ["passed", "failed", "run_failed"],
    ["failed", "passed", "run_recovered"],
    ["passed", "passed", null],
    ["failed", "failed", null],
  ] as const)("%s → %s = %s", (previous, current, expected) => {
    expect(runTransition(previous, current)).toBe(expected);
  });
});

describe("newFlakyTests", () => {
  const test = (n: number) => ({ testCaseId: `t${n}`, suite: "s", name: `n${n}` });

  it("tidak ada yang baru → null", () => {
    expect(newFlakyTests([], new Set())).toBeNull();
    expect(newFlakyTests([test(1)], new Set(["t1"]))).toBeNull();
  });

  it("yang sudah flaky dalam 30 hari dikecualikan", () => {
    expect(newFlakyTests([test(1), test(2)], new Set(["t1"]))).toEqual({ count: 1, names: ["s › n2"] });
  });

  it("maksimal 5 nama, terurut; jumlah tetap semua", () => {
    const tests = [7, 3, 6, 1, 5, 2, 4].map(test);
    expect(newFlakyTests(tests, new Set())).toEqual({ count: 7, names: ["s › n1", "s › n2", "s › n3", "s › n4", "s › n5"] });
  });

  it("test yang sama muncul dua kali di satu run dihitung sekali", () => {
    expect(newFlakyTests([test(1), test(1)], new Set())).toEqual({ count: 1, names: ["s › n1"] });
  });
});

describe("retensi dan gap", () => {
  it("cutoff = sekarang − 30 hari", () => {
    expect(retentionCutoff(NOW)).toEqual(new Date(NOW.getTime() - 30 * DAY));
  });

  it("gap hanya bila cursor lebih tua dari 30 hari (tepat 30 hari bukan gap)", () => {
    expect(isGap(new Date(NOW.getTime() - 30 * DAY), NOW)).toBe(false);
    expect(isGap(new Date(NOW.getTime() - 30 * DAY - 1), NOW)).toBe(true);
    expect(isGap(NOW, NOW)).toBe(false);
  });
});

describe("cursor feed", () => {
  it("bolak-balik id bigint dan waktu milidetik", () => {
    const at = new Date("2026-11-29T08:00:00.123Z");
    expect(decodeFeedCursor(encodeFeedCursor(9_007_199_254_740_993n, at))).toEqual({ id: "9007199254740993", at });
    expect(decodeFeedCursor(encodeFeedCursor("0", new Date(0)))).toEqual({ id: "0", at: new Date(0) });
  });

  it("format `feed|id|milidetik`: cursor yang sudah tersimpan di aplikasi terpasang harus tetap terbaca", () => {
    const stored = Buffer.from("feed|7|1000", "utf8").toString("base64url");
    expect(encodeFeedCursor("7", new Date(1000))).toBe(stored);
    expect(decodeFeedCursor(stored)).toEqual({ id: "7", at: new Date(1000) });
  });

  it.each([
    ["rusak", "%%%"],
    ["kosong", ""],
    ["tag lain", encodeCursor("participants", ["1", 0])],
    ["id bukan angka", encodeCursor("feed", ["abc", 0])],
    ["id dengan nol di depan", encodeCursor("feed", ["01", 0])],
    ["bagian kurang", encodeCursor("feed", ["1"])],
  ])("%s → null", (_label, raw) => {
    expect(decodeFeedCursor(raw)).toBeNull();
  });
});
