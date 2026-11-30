import { describe, expect, it } from "vitest";
import {
  DEVICE_APPROVALS_PER_HOUR,
  DEVICE_CODE_TTL_SECONDS,
  DEVICE_POLL_INTERVAL_SECONDS,
  FEED_PAGE_SIZE,
  MAX_DESKTOP_TOKENS,
  NOTIFICATION_KINDS,
  NOTIFICATION_RETENTION_DAYS,
  USER_CODE_ALPHABET,
  createDeviceCodeBody,
  desktopSummaryDto,
  desktopTokenDto,
  deviceTokenBody,
  feedEventDto,
  feedPageDto,
} from "./desktop.js";

const base = { id: "1", project: { slug: "toko", name: "Toko" }, branch: "main", createdAt: "2026-11-30T00:00:00.000Z", path: "/p/toko" };

describe("konstanta desktop", () => {
  it("nilai sesuai spec Tahap 6", () => {
    expect(DEVICE_CODE_TTL_SECONDS).toBe(600);
    expect(DEVICE_POLL_INTERVAL_SECONDS).toBe(5);
    expect(USER_CODE_ALPHABET).toBe("ABCDEFGHJKLMNPQRSTUVWXYZ23456789");
    expect(USER_CODE_ALPHABET).toHaveLength(32);
    expect(MAX_DESKTOP_TOKENS).toBe(10);
    expect(DEVICE_APPROVALS_PER_HOUR).toBe(20);
    expect(NOTIFICATION_RETENTION_DAYS).toBe(30);
    expect(FEED_PAGE_SIZE).toBe(100);
    expect(NOTIFICATION_KINDS).toEqual(["run_failed", "run_recovered", "flaky_new", "crowd_report_submitted"]);
  });
});

describe("body device flow", () => {
  it("clientName di-trim, 1–80 karakter, tanpa karakter kontrol", () => {
    expect(createDeviceCodeBody.parse({ clientName: "  TestPulse Desktop · Windows  " })).toEqual({
      clientName: "TestPulse Desktop · Windows",
    });
    expect(createDeviceCodeBody.safeParse({ clientName: "a" }).success).toBe(true);
    expect(createDeviceCodeBody.safeParse({ clientName: "a".repeat(80) }).success).toBe(true);
    expect(createDeviceCodeBody.safeParse({ clientName: "" }).success).toBe(false);
    expect(createDeviceCodeBody.safeParse({ clientName: "   " }).success).toBe(false);
    expect(createDeviceCodeBody.safeParse({ clientName: "a".repeat(81) }).success).toBe(false);
    expect(createDeviceCodeBody.safeParse({ clientName: "a\u0007" }).success).toBe(false);
  });

  it("deviceCode wajib berupa string tidak kosong", () => {
    expect(deviceTokenBody.safeParse({ deviceCode: "abc" }).success).toBe(true);
    expect(deviceTokenBody.safeParse({ deviceCode: "" }).success).toBe(false);
    expect(deviceTokenBody.safeParse({}).success).toBe(false);
  });
});

describe("feedEventDto", () => {
  it("menerima keempat jenis kejadian", () => {
    expect(feedEventDto.parse({ ...base, kind: "run_failed", data: { runName: "CI #1", failed: 3, total: 10, version: null } }).kind).toBe("run_failed");
    expect(feedEventDto.parse({ ...base, kind: "run_recovered", data: { runName: null, failed: 0, total: 10, version: "1.0.0" } }).kind).toBe(
      "run_recovered",
    );
    expect(feedEventDto.parse({ ...base, kind: "flaky_new", data: { count: 2, names: ["a › b", "c › d"] } }).kind).toBe("flaky_new");
    expect(
      feedEventDto.parse({
        ...base,
        branch: null,
        kind: "crowd_report_submitted",
        data: { number: 3, title: "Tombol error", cycleNumber: 1, cycleTitle: "Uji rilis" },
      }).kind,
    ).toBe("crowd_report_submitted");
  });

  it("menolak jenis yang tidak dikenal dan lebih dari 5 nama flaky", () => {
    expect(feedEventDto.safeParse({ ...base, kind: "bug_assigned", data: {} }).success).toBe(false);
    expect(
      feedEventDto.safeParse({ ...base, kind: "flaky_new", data: { count: 6, names: ["a", "b", "c", "d", "e", "f"] } }).success,
    ).toBe(false);
  });

  it("halaman feed", () => {
    expect(feedPageDto.parse({ events: [], nextCursor: "abc", gap: false })).toEqual({ events: [], nextCursor: "abc", gap: false });
  });
});

describe("DTO tanpa email", () => {
  it("desktopTokenDto membuang email", () => {
    const parsed = desktopTokenDto.parse({ id: "t1", name: "Desktop", createdAt: "x", lastUsedAt: null, email: "x@y.test" });
    expect(parsed).not.toHaveProperty("email");
  });

  it("desktopSummaryDto: viewer punya awaitingTriage null, project tanpa run punya lastRun null", () => {
    const summary = desktopSummaryDto.parse({
      projects: [{ slug: "a", name: "A", role: "viewer", branch: null, lastRun: null, flakyCount: 0, awaitingTriage: null }],
    });
    expect(summary.projects[0]).toMatchObject({ lastRun: null, awaitingTriage: null });
  });
});
