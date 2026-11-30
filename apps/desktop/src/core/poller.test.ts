import type { FeedEventDto, FeedPageDto } from "@testpulse/shared";
import { describe, expect, it } from "vitest";
import { createPoller, nextDelayMs, type FeedResult } from "./poller.js";

function event(id: string): FeedEventDto {
  return {
    id,
    kind: "run_failed",
    project: { slug: "toko-demo", name: "Toko Demo" },
    branch: "main",
    createdAt: "2026-11-30T10:00:00.000Z",
    path: `/p/toko-demo/runs/${id}`,
    data: { runName: "CI", failed: 1, total: 10, version: null },
  };
}

function page(ids: string[], nextCursor: string, gap = false): FeedResult {
  const p: FeedPageDto = { events: ids.map(event), nextCursor, gap };
  return { kind: "ok", page: p };
}

function harness(results: Array<FeedResult | Error>, opts: { cursor?: string | null; pollSeconds?: number } = {}) {
  const calls = {
    fetched: [] as Array<string | null>,
    events: [] as Array<{ ids: string[]; gap: boolean }>,
    authLost: 0,
    status: [] as string[],
    saved: [] as string[],
  };
  let cursor = opts.cursor ?? null;
  const poller = createPoller({
    pollSeconds: () => opts.pollSeconds ?? 60,
    fetchFeed: async (c) => {
      calls.fetched.push(c);
      const next = results.shift();
      if (!next) throw new Error("tidak ada respons tersisa");
      if (next instanceof Error) throw next;
      return next;
    },
    onEvents: (events, gap) => calls.events.push({ ids: events.map((e) => e.id), gap }),
    onAuthLost: () => {
      calls.authLost += 1;
    },
    onStatus: (s) => calls.status.push(s),
    loadCursor: () => cursor,
    saveCursor: (c) => {
      cursor = c;
      calls.saved.push(c);
    },
  });
  return { poller, calls, cursor: () => cursor };
}

describe("nextDelayMs", () => {
  it("backoff ganda 60 → 120 → 240 → 480 → 900 → 900 detik", () => {
    expect([0, 1, 2, 3, 4, 5, 20].map((f) => nextDelayMs(60, f))).toEqual([60_000, 120_000, 240_000, 480_000, 900_000, 900_000, 900_000]);
  });

  it("interval pengguna menjadi dasar dan tetap dibatasi 15 menit", () => {
    expect(nextDelayMs(30, 0)).toBe(30_000);
    expect(nextDelayMs(30, 1)).toBe(60_000);
    expect(nextDelayMs(900, 0)).toBe(900_000);
    expect(nextDelayMs(900, 3)).toBe(900_000);
  });
});

describe("createPoller", () => {
  it("polling sukses: cursor disimpan, kejadian diteruskan, status connected", async () => {
    const h = harness([page(["1", "2"], "c1")], { cursor: "c0" });
    const result = await h.poller.tick();
    expect(result).toEqual({ delayMs: 60_000 });
    expect(h.calls.fetched).toEqual(["c0"]);
    expect(h.calls.events).toEqual([{ ids: ["1", "2"], gap: false }]);
    expect(h.calls.saved).toEqual(["c1"]);
    expect(h.calls.status).toEqual(["connected"]);
  });

  it("halaman kosong tanpa gap tidak memanggil onEvents tetapi tetap menyimpan cursor", async () => {
    const h = harness([page([], "c1")]);
    await h.poller.tick();
    expect(h.calls.fetched).toEqual([null]);
    expect(h.calls.events).toEqual([]);
    expect(h.cursor()).toBe("c1");
  });

  it("gap diteruskan apa adanya, juga saat halamannya kosong", async () => {
    const h = harness([page(["5"], "c1", true), page([], "c2", true)]);
    await h.poller.tick();
    await h.poller.tick();
    expect(h.calls.events).toEqual([
      { ids: ["5"], gap: true },
      { ids: [], gap: true },
    ]);
  });

  it("id yang sudah pernah diteruskan dibuang", async () => {
    const h = harness([page(["1", "2"], "c1"), page(["2", "3"], "c2"), page(["3"], "c3")]);
    await h.poller.tick();
    await h.poller.tick();
    await h.poller.tick();
    expect(h.calls.events).toEqual([
      { ids: ["1", "2"], gap: false },
      { ids: ["3"], gap: false },
    ]);
    expect(h.cursor()).toBe("c3");
  });

  it("dedup mengingat 500 id terakhir saja", async () => {
    const first = Array.from({ length: 500 }, (_, i) => String(i));
    const h = harness([page(first, "c1"), page(["500"], "c2"), page(["0", "1"], "c3")]);
    await h.poller.tick();
    await h.poller.tick();
    await h.poller.tick();
    // "0" sudah tergeser oleh "500"; "1" masih diingat.
    expect(h.calls.events[2]).toEqual({ ids: ["0"], gap: false });
  });

  it("401 memanggil onAuthLost dan tidak memajukan cursor", async () => {
    const h = harness([{ kind: "unauthorized" }], { cursor: "c0" });
    const result = await h.poller.tick();
    expect(h.calls.authLost).toBe(1);
    expect(h.calls.saved).toEqual([]);
    expect(h.cursor()).toBe("c0");
    expect(h.calls.events).toEqual([]);
    expect(h.calls.status).toEqual([]);
    expect(result).toEqual({ delayMs: 60_000 });
  });

  it("galat: status offline, cursor tetap, backoff naik lalu kembali setelah sukses", async () => {
    const h = harness(
      [{ kind: "error" }, new Error("ECONNREFUSED"), { kind: "error" }, { kind: "error" }, { kind: "error" }, page(["1"], "c1"), { kind: "error" }],
      { cursor: "c0" },
    );
    const delays: number[] = [];
    for (let i = 0; i < 7; i += 1) delays.push((await h.poller.tick()).delayMs);
    expect(delays).toEqual([120_000, 240_000, 480_000, 900_000, 900_000, 60_000, 120_000]);
    expect(h.calls.status).toEqual(["offline", "offline", "offline", "offline", "offline", "connected", "offline"]);
    expect(h.calls.saved).toEqual(["c1"]);
  });

  it("interval dibaca ulang setiap tick", async () => {
    let seconds = 60;
    const poller = createPoller({
      pollSeconds: () => seconds,
      fetchFeed: async () => page([], "c"),
      onEvents: () => {},
      onAuthLost: () => {},
      onStatus: () => {},
      loadCursor: () => null,
      saveCursor: () => {},
    });
    expect((await poller.tick()).delayMs).toBe(60_000);
    seconds = 300;
    expect((await poller.tick()).delayMs).toBe(300_000);
  });
});
