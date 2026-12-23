import { describe, expect, it } from "vitest";
import { createApiClient } from "./api-client.js";

const BASE = "http://localhost:8080";
const TOKEN = `tpd_${"b".repeat(43)}`;

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function fakeFetch(responses: Array<{ status: number; body?: unknown } | Error>) {
  const calls: Call[] = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    });
    const next = responses.shift();
    if (!next) throw new Error("tidak ada respons tersisa");
    if (next instanceof Error) throw next;
    const text = next.body === undefined ? "" : typeof next.body === "string" ? next.body : JSON.stringify(next.body);
    return new Response(next.status === 204 ? null : text, { status: next.status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { impl, calls };
}

const PAGE = {
  events: [
    {
      id: "7",
      kind: "crowd_report_submitted",
      project: { slug: "toko-demo", name: "Toko Demo" },
      branch: null,
      createdAt: "2026-11-30T10:00:00.000Z",
      path: "/p/toko-demo/crowd/reports/1",
      data: { number: 1, title: "Tombol bayar", cycleNumber: 1, cycleTitle: "Siklus 1" },
    },
  ],
  nextCursor: "c2",
  gap: false,
};

describe("createApiClient: feed", () => {
  it("mengirim token sebagai Authorization: Bearer dan cursor sebagai query", async () => {
    const f = fakeFetch([{ status: 200, body: PAGE }]);
    const api = createApiClient(BASE, () => TOKEN, f.impl);
    await expect(api.feed("c1/=")).resolves.toEqual({ kind: "ok", page: PAGE });
    expect(f.calls[0]?.url).toBe("http://localhost:8080/api/v1/desktop/feed?cursor=c1%2F%3D");
    expect(f.calls[0]?.headers.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it("tanpa cursor tidak mengirim query", async () => {
    const f = fakeFetch([{ status: 200, body: { events: [], nextCursor: "c0", gap: false } }]);
    await createApiClient(BASE, () => TOKEN, f.impl).feed(null);
    expect(f.calls[0]?.url).toBe("http://localhost:8080/api/v1/desktop/feed");
  });

  it("401 → unauthorized", async () => {
    const f = fakeFetch([{ status: 401, body: { error: { code: "UNAUTHENTICATED", message: "x" } } }]);
    await expect(createApiClient(BASE, () => TOKEN, f.impl).feed("c1")).resolves.toEqual({ kind: "unauthorized" });
  });

  it("jaringan gagal atau 5xx → error", async () => {
    const f = fakeFetch([new TypeError("fetch failed"), { status: 503, body: "<html>" }]);
    const api = createApiClient(BASE, () => TOKEN, f.impl);
    await expect(api.feed("c1")).resolves.toEqual({ kind: "error" });
    await expect(api.feed("c1")).resolves.toEqual({ kind: "error" });
  });

  it("respons yang tidak cocok dengan schema → error", async () => {
    const f = fakeFetch([{ status: 200, body: { events: [{ id: 7 }], nextCursor: "c2", gap: false } }, { status: 200, body: "bukan json" }]);
    const api = createApiClient(BASE, () => TOKEN, f.impl);
    await expect(api.feed("c1")).resolves.toEqual({ kind: "error" });
    await expect(api.feed("c1")).resolves.toEqual({ kind: "error" });
  });

  it("jenis kejadian yang belum dikenal versi ini dilewati; sisanya tetap diterima", async () => {
    const f = fakeFetch([{ status: 200, body: { ...PAGE, events: [{ id: "6", kind: "jenis_masa_depan", apa: "saja" }, ...PAGE.events] } }]);
    await expect(createApiClient(BASE, () => TOKEN, f.impl).feed("c1")).resolves.toEqual({ kind: "ok", page: PAGE });
  });

  it("cursor ditolak (400) → diulang sekali tanpa cursor", async () => {
    const f = fakeFetch([
      { status: 400, body: { error: { code: "VALIDATION_ERROR", message: "x" } } },
      { status: 200, body: { events: [], nextCursor: "baru", gap: false } },
    ]);
    const result = await createApiClient(BASE, () => TOKEN, f.impl).feed("rusak");
    expect(result).toEqual({ kind: "ok", page: { events: [], nextCursor: "baru", gap: false } });
    expect(f.calls.map((c) => c.url)).toEqual(["http://localhost:8080/api/v1/desktop/feed?cursor=rusak", "http://localhost:8080/api/v1/desktop/feed"]);
  });

  it("tanpa token tidak memanggil server", async () => {
    const f = fakeFetch([]);
    await expect(createApiClient(BASE, () => null, f.impl).feed("c1")).resolves.toEqual({ kind: "unauthorized" });
    expect(f.calls).toEqual([]);
  });
});

describe("createApiClient: device login", () => {
  it("createDeviceCode mengirim clientName tanpa token", async () => {
    const dto = { deviceCode: "d", userCode: "ABCD-2345", verificationUrl: "http://localhost:8080/connect?code=ABCD-2345", expiresIn: 600, interval: 5 };
    const f = fakeFetch([{ status: 201, body: dto }]);
    const result = await createApiClient(BASE, () => TOKEN, f.impl).createDeviceCode("TestPulse Desktop · Windows");
    expect(result).toEqual({ kind: "ok", data: dto });
    expect(f.calls[0]).toMatchObject({ url: "http://localhost:8080/api/v1/devices/codes", method: "POST", body: { clientName: "TestPulse Desktop · Windows" } });
    expect(f.calls[0]?.headers.authorization).toBeUndefined();
  });

  it("exchange memetakan respons dengan interpretTokenResponse; jaringan gagal → retry", async () => {
    const f = fakeFetch([{ status: 400, body: { error: { code: "AUTHORIZATION_PENDING", message: "x" } } }, new TypeError("fetch failed")]);
    const api = createApiClient(BASE, () => null, f.impl);
    await expect(api.exchange("d")).resolves.toEqual({ type: "pending" });
    expect(f.calls[0]).toMatchObject({ url: "http://localhost:8080/api/v1/devices/token", method: "POST", body: { deviceCode: "d" } });
    await expect(api.exchange("d")).resolves.toEqual({ type: "retry" });
  });
});

describe("createApiClient: summary, projects, signOut", () => {
  it("summary dan projects di-parse dengan schema bersama", async () => {
    const summary = { projects: [{ slug: "a", name: "A", role: "admin", branch: null, lastRun: null, flakyCount: 0, awaitingTriage: 0 }] };
    const projects = [{ slug: "a", name: "A", role: "viewer" }];
    const f = fakeFetch([{ status: 200, body: summary }, { status: 200, body: projects }, { status: 200, body: [{ slug: "a" }] }]);
    const api = createApiClient(BASE, () => TOKEN, f.impl);
    await expect(api.summary()).resolves.toEqual({ kind: "ok", data: summary });
    await expect(api.projects()).resolves.toEqual({ kind: "ok", data: projects });
    await expect(api.projects()).resolves.toEqual({ kind: "error" });
    expect(f.calls.map((c) => c.url)).toEqual([
      "http://localhost:8080/api/v1/desktop/summary",
      "http://localhost:8080/api/v1/desktop/projects",
      "http://localhost:8080/api/v1/desktop/projects",
    ]);
  });

  it("signOut memanggil DELETE /desktop/session dan melaporkan apakah token sudah tidak berlaku, tanpa melempar", async () => {
    const f = fakeFetch([{ status: 204 }, { status: 401 }, { status: 503 }, new TypeError("fetch failed")]);
    const api = createApiClient(BASE, () => TOKEN, f.impl);
    await expect(api.signOut()).resolves.toBe(true);
    await expect(api.signOut()).resolves.toBe(true);
    await expect(api.signOut()).resolves.toBe(false);
    await expect(api.signOut()).resolves.toBe(false);
    await expect(createApiClient(BASE, () => null, f.impl).signOut()).resolves.toBe(true);
    expect(f.calls[0]).toMatchObject({ url: "http://localhost:8080/api/v1/desktop/session", method: "DELETE" });
    expect(f.calls[0]?.headers.authorization).toBe(`Bearer ${TOKEN}`);
  });
});
