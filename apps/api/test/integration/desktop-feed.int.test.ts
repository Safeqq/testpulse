import { createdTokenDto, desktopProjectDto, desktopSummaryDto, deviceCodeDto, deviceTokenDto, feedPageDto, type FeedPageDto } from "@testpulse/shared";
import { and, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { beforeAll, describe, expect, it } from "vitest";
import { memberships, notificationEvents } from "../../src/db/schema.js";
import { encodeFeedCursor } from "../../src/modules/notifications/domain/events.js";
import { writeEvents } from "../../src/modules/notifications/repository.js";
import { expectError, expectNoEmail } from "./crowd-helpers.js";
import { addMember, createProject, createTestApp, registerUser, type RegisteredUser } from "./helpers.js";

const API = "/api/v1";

describe("endpoint desktop: feed, ringkasan, project, sesi (spec Tahap 6 §6)", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await createTestApp();
  });

  async function connect(user: RegisteredUser): Promise<string> {
    const code = deviceCodeDto.parse(
      (await app.inject({ method: "POST", url: `${API}/devices/codes`, payload: { clientName: "Desktop" } })).json(),
    );
    await app.inject({ method: "POST", url: `${API}/devices/codes/${code.userCode}/approve`, headers: { cookie: user.cookie } });
    return deviceTokenDto.parse((await app.inject({ method: "POST", url: `${API}/devices/token`, payload: { deviceCode: code.deviceCode } })).json()).token;
  }
  const get = (token: string, path: string) => app.inject({ method: "GET", url: `${API}/desktop/${path}`, headers: { authorization: `Bearer ${token}` } });
  async function feed(token: string, cursor?: string): Promise<FeedPageDto> {
    const res = await get(token, `feed${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
    expect(res.statusCode, res.body).toBe(200);
    expectNoEmail(res);
    return feedPageDto.parse(res.json());
  }
  async function insertEvent(projectId: string, kind: "run_failed" | "crowd_report_submitted" = "run_failed", createdAt?: Date) {
    const payload =
      kind === "run_failed"
        ? { runName: "CI", failed: 1, total: 2, version: null }
        : { number: 7, title: "Laporan", cycleNumber: 1, cycleTitle: "Uji" };
    const [row] = await app.db
      .insert(notificationEvents)
      .values({ projectId, kind, branch: kind === "run_failed" ? "main" : null, payload, ...(createdAt ? { createdAt } : {}) })
      .returning({ id: notificationEvents.id });
    return row!.id;
  }

  async function fixture() {
    const admin = await registerUser(app);
    const project = await createProject(app, admin.cookie);
    const token = await connect(admin);
    return { admin, project, token };
  }

  it("tanpa cursor: tidak ada riwayat, hanya cursor sekarang; kejadian baru muncul pada panggilan berikutnya", async () => {
    const { project, token } = await fixture();
    await insertEvent(project.id);
    const first = await feed(token);
    expect(first).toMatchObject({ events: [], gap: false });
    const id = await insertEvent(project.id);
    const next = await feed(token, first.nextCursor);
    expect(next.events.map((e) => e.id)).toEqual([String(id)]);
    expect(next.events[0]).toMatchObject({
      kind: "run_failed",
      project: { slug: project.slug, name: project.name },
      branch: "main",
      path: `/p/${project.slug}/runs`,
      data: { runName: "CI", failed: 1, total: 2, version: null },
    });
    expect((await feed(token, next.nextCursor)).events).toEqual([]);
  });

  it("halaman 100: 150 kejadian → 100 lalu 50, urut id naik", async () => {
    const { project, token } = await fixture();
    const start = await feed(token);
    for (let i = 0; i < 150; i++) await insertEvent(project.id);
    const page1 = await feed(token, start.nextCursor);
    const page2 = await feed(token, page1.nextCursor);
    expect(page1.events).toHaveLength(100);
    expect(page2.events).toHaveLength(50);
    const ids = [...page1.events, ...page2.events].map((e) => BigInt(e.id));
    for (let i = 1; i < ids.length; i++) expect(ids[i]! > ids[i - 1]!).toBe(true);
  });

  it("cursor rusak → 400 fields.cursor; cursor lebih tua dari 30 hari → gap", async () => {
    const { token } = await fixture();
    expectError(await get(token, "feed?cursor=%25%25"), 400, "VALIDATION_ERROR", "cursor");
    const old = encodeFeedCursor("0", new Date(Date.now() - 31 * 86_400_000));
    expect((await feed(token, old)).gap).toBe(true);
  });

  it("hanya project anggota; viewer tidak menerima kejadian crowd", async () => {
    const { project, token } = await fixture();
    const outsider = await fixture();
    const viewer = await registerUser(app);
    await addMember(app, project.id, viewer.user.id, "viewer");
    const viewerToken = await connect(viewer);
    const [startAdmin, startViewer] = [await feed(token), await feed(viewerToken)];
    await insertEvent(outsider.project.id);
    const run = await insertEvent(project.id);
    const crowd = await insertEvent(project.id, "crowd_report_submitted");

    expect((await feed(token, startAdmin.nextCursor)).events.map((e) => e.id)).toEqual([String(run), String(crowd)]);
    const viewerEvents = (await feed(viewerToken, startViewer.nextCursor)).events;
    expect(viewerEvents.map((e) => e.id)).toEqual([String(run)]);
  });

  // Review Focus 4.
  it("turun menjadi viewer atau dikeluarkan dari project → kejadian crowd/project itu berhenti", async () => {
    const { admin, project } = await fixture();
    const tester = await registerUser(app);
    await addMember(app, project.id, tester.user.id, "tester");
    const token = await connect(tester);
    let cursor = (await feed(token)).nextCursor;

    await insertEvent(project.id, "crowd_report_submitted");
    let page = await feed(token, cursor);
    expect(page.events.map((e) => e.kind)).toEqual(["crowd_report_submitted"]);
    cursor = page.nextCursor;

    await app.db.update(memberships).set({ role: "viewer" }).where(and(eq(memberships.projectId, project.id), eq(memberships.userId, tester.user.id)));
    await insertEvent(project.id, "crowd_report_submitted");
    page = await feed(token, cursor);
    expect(page.events).toEqual([]);
    cursor = page.nextCursor;

    await app.db.delete(memberships).where(and(eq(memberships.projectId, project.id), eq(memberships.userId, tester.user.id)));
    await insertEvent(project.id);
    expect((await feed(token, cursor)).events).toEqual([]);
    void admin;
  });

  it("bergabung ke project atau naik menjadi tester tidak memunculkan kejadian lama", async () => {
    const { project } = await fixture();
    const user = await registerUser(app);
    const token = await connect(user);
    const start = (await feed(token)).nextCursor;
    await insertEvent(project.id, "run_failed", new Date(Date.now() - 5 * 86_400_000));
    await insertEvent(project.id, "crowd_report_submitted");

    // Cursor dari sebelum bergabung (aplikasi mati selama itu): kejadian sebelum keanggotaan tidak dikirim.
    await addMember(app, project.id, user.user.id, "viewer");
    const joined = await feed(token, start);
    expect(joined.events).toEqual([]);

    // Sebagai viewer kejadian crowd dilewati; setelah naik menjadi tester, yang sudah lewat tidak datang belakangan.
    await insertEvent(project.id, "crowd_report_submitted");
    const asViewer = await feed(token, joined.nextCursor);
    expect(asViewer.events).toEqual([]);
    await app.db.update(memberships).set({ role: "tester" }).where(and(eq(memberships.projectId, project.id), eq(memberships.userId, user.user.id)));
    const promoted = await feed(token, asViewer.nextCursor);
    expect(promoted.events).toEqual([]);
    const fresh = await insertEvent(project.id, "crowd_report_submitted");
    expect((await feed(token, promoted.nextCursor)).events.map((e) => e.id)).toEqual([String(fresh)]);
  });

  it("transaksi yang tumpang tindih di dua project: kejadian yang commit belakangan tidak terlewat cursor", async () => {
    const { admin, project, token } = await fixture();
    const other = await createProject(app, admin.cookie);
    const row = (projectId: string) => ({ projectId, kind: "run_failed" as const, branch: "main", payload: { runName: "CI", failed: 1, total: 2, version: null } });
    let cursor = (await feed(token)).nextCursor;

    let commitFirst = () => {};
    const gate = new Promise<void>((resolve) => (commitFirst = resolve));
    let written = () => {};
    const firstWritten = new Promise<void>((resolve) => (written = resolve));
    const first = app.db.transaction(async (tx) => {
      await writeEvents(tx, [row(project.id)]);
      written();
      await gate;
    });
    await firstWritten;
    const second = app.db.transaction((tx) => writeEvents(tx, [row(other.id)]));
    // Beri kesempatan transaksi kedua commit lebih dulu, lalu polling di celah itu.
    await Promise.race([second, new Promise((resolve) => setTimeout(resolve, 300))]);
    const during = await feed(token, cursor);
    cursor = during.nextCursor;
    commitFirst();
    await Promise.all([first, second]);

    const seen = [...during.events, ...(await feed(token, cursor)).events].map((e) => e.project.slug);
    expect(seen).toEqual([project.slug, other.slug]);
  });

  it("path per jenis kejadian dari upload sungguhan", async () => {
    const { admin, project, token } = await fixture();
    const start = await feed(token);
    const ci = createdTokenDto.parse(
      (await app.inject({ method: "POST", url: `${API}/projects/${project.slug}/tokens`, headers: { cookie: admin.cookie }, payload: { name: "CI" } })).json(),
    );
    const body =
      '<?xml version="1.0"?><testsuite name="s"><testcase classname="s" name="a"><failure message="x"/></testcase><testcase classname="s" name="b"><flakyFailure/></testcase></testsuite>';
    const up = await app.inject({
      method: "POST",
      url: `${API}/projects/${project.slug}/runs?branch=feature%2Fx`,
      headers: { authorization: `Bearer ${ci.token}`, "content-type": "application/xml" },
      payload: body,
    });
    expect(up.statusCode, up.body).toBe(201);
    const events = (await feed(token, start.nextCursor)).events;
    expect(events.map((e) => [e.kind, e.path])).toEqual([
      ["run_failed", `/p/${project.slug}/runs/${up.json().runId}`],
      ["flaky_new", `/p/${project.slug}/flaky?branch=feature%2Fx`],
    ]);
  });

  it("ringkasan: branch default, run terakhir, flaky, laporan menunggu (null untuk viewer); project tanpa run", async () => {
    const { admin, project, token } = await fixture();
    const empty = await createProject(app, admin.cookie);
    const ci = createdTokenDto.parse(
      (await app.inject({ method: "POST", url: `${API}/projects/${project.slug}/tokens`, headers: { cookie: admin.cookie }, payload: { name: "CI" } })).json(),
    );
    const upload = (branch: string, failing: boolean) =>
      app.inject({
        method: "POST",
        url: `${API}/projects/${project.slug}/runs?branch=${branch}`,
        headers: { authorization: `Bearer ${ci.token}`, "content-type": "application/xml" },
        payload: `<?xml version="1.0"?><testsuite name="s"><testcase classname="s" name="a">${failing ? '<failure message="x"/>' : ""}</testcase></testsuite>`,
      });
    await upload("main", true);
    const latestMain = await upload("main", true);
    await upload("dev", false);

    const res = await get(token, "summary");
    expect(res.statusCode).toBe(200);
    expectNoEmail(res);
    const summary = desktopSummaryDto.parse(res.json());
    const withRuns = summary.projects.find((p) => p.slug === project.slug)!;
    expect(withRuns).toMatchObject({
      role: "admin",
      branch: "main",
      lastRun: { id: latestMain.json().runId, status: "failed", failed: 1, total: 1, path: `/p/${project.slug}/runs/${latestMain.json().runId}` },
      flakyCount: 0,
      awaitingTriage: 0,
    });
    expect(summary.projects.find((p) => p.slug === empty.slug)).toMatchObject({ branch: null, lastRun: null, flakyCount: 0 });

    const viewer = await registerUser(app);
    await addMember(app, project.id, viewer.user.id, "viewer");
    const viewerSummary = desktopSummaryDto.parse((await get(await connect(viewer), "summary")).json());
    expect(viewerSummary.projects).toHaveLength(1);
    expect(viewerSummary.projects[0]).toMatchObject({ role: "viewer", awaitingTriage: null });
  });

  it("tanpa main: branch default = branch run terbaru", async () => {
    const { admin, project, token } = await fixture();
    const ci = createdTokenDto.parse(
      (await app.inject({ method: "POST", url: `${API}/projects/${project.slug}/tokens`, headers: { cookie: admin.cookie }, payload: { name: "CI" } })).json(),
    );
    for (const branch of ["dev", "release"]) {
      await app.inject({
        method: "POST",
        url: `${API}/projects/${project.slug}/runs?branch=${branch}`,
        headers: { authorization: `Bearer ${ci.token}`, "content-type": "application/xml" },
        payload: '<?xml version="1.0"?><testsuite name="s"><testcase classname="s" name="a"/></testsuite>',
      });
    }
    const summary = desktopSummaryDto.parse((await get(token, "summary")).json());
    expect(summary.projects[0]).toMatchObject({ branch: "release", lastRun: { status: "passed" } });
  });

  it("projects: daftar project anggota dengan role", async () => {
    const { project, token } = await fixture();
    const res = await get(token, "projects");
    expect(res.statusCode).toBe(200);
    expect(res.json().map((p: unknown) => desktopProjectDto.parse(p))).toEqual([{ slug: project.slug, name: project.name, role: "admin" }]);
  });

  it("autentikasi: cookie sesi → 401; token dicabut → 401; DELETE /desktop/session → 204 lalu 401", async () => {
    const { admin, token } = await fixture();
    for (const path of ["feed", "summary", "projects"]) {
      expectError(await app.inject({ method: "GET", url: `${API}/desktop/${path}`, headers: { cookie: admin.cookie } }), 401, "UNAUTHENTICATED");
    }
    const out = await app.inject({ method: "DELETE", url: `${API}/desktop/session`, headers: { authorization: `Bearer ${token}` } });
    expect(out.statusCode).toBe(204);
    expectError(await get(token, "feed"), 401, "UNAUTHENTICATED");

    const second = await connect(admin);
    const [row] = (await app.db.execute(sql`select id from desktop_tokens where revoked_at is null and user_id = ${admin.user.id}`)).rows as [{ id: string }];
    await app.inject({ method: "DELETE", url: `${API}/me/desktop-tokens/${row.id}`, headers: { cookie: admin.cookie } });
    expectError(await get(second, "summary"), 401, "UNAUTHENTICATED");
  });
});
