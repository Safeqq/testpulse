import { createdTokenDto, type ProjectDto } from "@testpulse/shared";
import { asc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { beforeAll, describe, expect, it } from "vitest";
import { notificationEvents, runs } from "../../src/db/schema.js";
import { RUN_RETENTION } from "../../src/modules/results/repository.js";
import { createCycle, insertParticipant, setupCrowdProject } from "./crowd-helpers.js";
import { createProject, createTestApp, registerUser, type RegisteredUser } from "./helpers.js";

type Case = { name: string; status?: "passed" | "failed" | "flaky" };

/** JUnit minimal; `flaky` = lulus setelah satu percobaan ulang (konvensi Surefire `<flakyFailure/>`). */
function junit(cases: Case[]): string {
  const body = cases
    .map((c) => {
      const attrs = ` classname="suite" name="${c.name}"`;
      if (c.status === "failed") return `<testcase${attrs}><failure message="gagal"/></testcase>`;
      if (c.status === "flaky") return `<testcase${attrs}><flakyFailure message="sekali gagal"/></testcase>`;
      return `<testcase${attrs}/>`;
    })
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><testsuite name="suite">${body}</testsuite>`;
}

const FAIL = junit([{ name: "a" }, { name: "b", status: "failed" }]);
const PASS = junit([{ name: "a" }, { name: "b" }]);

describe("kejadian notifikasi ditulis di transaksi penyebabnya (spec Tahap 6 §5)", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await createTestApp();
  });

  async function setup(): Promise<{ admin: RegisteredUser; project: ProjectDto; token: string }> {
    const admin = await registerUser(app);
    const project = await createProject(app, admin.cookie);
    const res = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${project.slug}/tokens`,
      headers: { cookie: admin.cookie },
      payload: { name: "CI" },
    });
    expect(res.statusCode).toBe(201);
    return { admin, project, token: createdTokenDto.parse(res.json()).token };
  }

  async function upload(slug: string, token: string, body: string, query = "branch=main") {
    const res = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${slug}/runs?${query}`,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/xml" },
      payload: body,
    });
    return res;
  }
  async function uploadOk(slug: string, token: string, body: string, query?: string): Promise<string> {
    const res = await upload(slug, token, body, query);
    expect(res.statusCode, res.body).toBe(201);
    return (res.json() as { runId: string }).runId;
  }

  const eventsOf = (projectId: string) =>
    app.db.select().from(notificationEvents).where(eq(notificationEvents.projectId, projectId)).orderBy(asc(notificationEvents.id));

  it("tabel transisi: gagal pertama, pulih, tetap lulus, gagal lagi, tetap gagal; payload berisi nama, jumlah, versi", async () => {
    const { project, token } = await setup();
    const first = await uploadOk(project.slug, token, FAIL, "branch=main&name=CI%20%231&version=1.0.0");
    await uploadOk(project.slug, token, PASS);
    await uploadOk(project.slug, token, PASS);
    await uploadOk(project.slug, token, FAIL);
    await uploadOk(project.slug, token, FAIL);

    const events = await eventsOf(project.id);
    expect(events.map((e) => e.kind)).toEqual(["run_failed", "run_recovered", "run_failed"]);
    expect(events[0]).toMatchObject({
      branch: "main",
      runId: first,
      payload: { runName: "CI #1", failed: 1, total: 2, version: "1.0.0" },
    });
    expect(events[1]!.payload).toMatchObject({ runName: null, failed: 0, total: 2, version: null });
  });

  it("run pertama yang lulus tidak memunculkan kejadian", async () => {
    const { project, token } = await setup();
    await uploadOk(project.slug, token, PASS);
    expect(await eventsOf(project.id)).toEqual([]);
  });

  it("branch lain tidak memengaruhi transisi main", async () => {
    const { project, token } = await setup();
    await uploadOk(project.slug, token, FAIL);
    await uploadOk(project.slug, token, PASS, "branch=feature%2Fx");
    await uploadOk(project.slug, token, FAIL);
    const events = await eventsOf(project.id);
    expect(events.map((e) => [e.kind, e.branch])).toEqual([["run_failed", "main"]]);
  });

  // Retensi dihitung per project, jadi branch ramai bisa menghapus semua run branch yang jarang dipakai.
  describe("run branch sepi sudah dihapus retensi", () => {
    async function pushOutQuietBranch(project: ProjectDto, token: string) {
      await app.db.execute(sql`
        insert into runs (project_id, branch, duration_ms, total, passed, failed, skipped, flaky, created_at)
        select ${project.id}, 'main', 1, 1, 1, 0, 0, 0, statement_timestamp() from generate_series(1, ${RUN_RETENTION})`);
      await uploadOk(project.slug, token, PASS, "branch=main");
      const branches = await app.db.selectDistinct({ branch: runs.branch }).from(runs).where(eq(runs.projectId, project.id));
      expect(branches).toEqual([{ branch: "main" }]);
    }
    const quietKinds = async (projectId: string) =>
      (await eventsOf(projectId)).filter((e) => e.branch === "sepi").map((e) => e.kind);

    it("gagal lalu lulus tetap memunculkan run_recovered, walau ada kejadian flaky setelah kegagalannya", async () => {
      const { project, token } = await setup();
      await uploadOk(project.slug, token, junit([{ name: "a", status: "flaky" }, { name: "b", status: "failed" }]), "branch=sepi");
      await pushOutQuietBranch(project, token);
      await uploadOk(project.slug, token, PASS, "branch=sepi");
      expect(await quietKinds(project.id)).toEqual(["run_failed", "flaky_new", "run_recovered"]);
    });

    it("gagal lalu gagal lagi tidak memunculkan run_failed kedua", async () => {
      const { project, token } = await setup();
      await uploadOk(project.slug, token, FAIL, "branch=sepi");
      await pushOutQuietBranch(project, token);
      await uploadOk(project.slug, token, FAIL, "branch=sepi");
      expect(await quietKinds(project.id)).toEqual(["run_failed"]);
    });

    it("sudah pulih: lulus tidak memunculkan kejadian, gagal memunculkan run_failed baru", async () => {
      const { project, token } = await setup();
      await uploadOk(project.slug, token, FAIL, "branch=sepi");
      await uploadOk(project.slug, token, PASS, "branch=sepi");
      await pushOutQuietBranch(project, token);
      await uploadOk(project.slug, token, PASS, "branch=sepi");
      expect(await quietKinds(project.id)).toEqual(["run_failed", "run_recovered"]);
      await uploadOk(project.slug, token, FAIL, "branch=sepi");
      expect(await quietKinds(project.id)).toEqual(["run_failed", "run_recovered", "run_failed"]);
    });
  });

  // Review Focus 2.
  it("upload paralel ke branch yang sama: kejadian berselang-seling dan sesuai urutan commit run", async () => {
    const { project, token } = await setup();
    const bodies = [FAIL, PASS, FAIL, PASS, FAIL, PASS];
    await Promise.all(bodies.map((body) => uploadOk(project.slug, token, body)));

    const kinds = (await eventsOf(project.id)).map((e) => e.kind);
    for (let i = 1; i < kinds.length; i++) expect(kinds[i]).not.toBe(kinds[i - 1]);

    const ordered = await app.db
      .select({ failed: runs.failed })
      .from(runs)
      .where(eq(runs.projectId, project.id))
      .orderBy(asc(runs.createdAt), asc(runs.id));
    const expected: string[] = [];
    let previous: "passed" | "failed" | null = null;
    for (const run of ordered) {
      const current = run.failed > 0 ? "failed" : "passed";
      if (current === "failed" && previous !== "failed") expected.push("run_failed");
      if (current === "passed" && previous === "failed") expected.push("run_recovered");
      previous = current;
    }
    expect(kinds).toEqual(expected);
  });

  it("flaky_new: flaky pertama → kejadian; flaky lagi dalam 30 hari → tidak; setelah 31 hari → kejadian lagi", async () => {
    const { project, token } = await setup();
    await uploadOk(project.slug, token, junit([{ name: "a", status: "flaky" }, { name: "b" }]));
    await uploadOk(project.slug, token, junit([{ name: "a", status: "flaky" }, { name: "b" }]));
    let flaky = (await eventsOf(project.id)).filter((e) => e.kind === "flaky_new");
    expect(flaky).toHaveLength(1);
    expect(flaky[0]!.payload).toEqual({ count: 1, names: ["suite › a"] });

    await app.db.execute(sql`update runs set created_at = now() - interval '31 days' where project_id = ${project.id}`);
    await uploadOk(project.slug, token, junit([{ name: "a", status: "flaky" }, { name: "c", status: "flaky" }]));
    flaky = (await eventsOf(project.id)).filter((e) => e.kind === "flaky_new");
    expect(flaky).toHaveLength(2);
    expect(flaky[1]!.payload).toEqual({ count: 2, names: ["suite › a", "suite › c"] });
  });

  it("laporan crowd dikirim → satu kejadian crowd_report_submitted", async () => {
    const fx = await setupCrowdProject(app);
    const cycle = await createCycle(app, fx, { open: true, body: { title: "Uji rilis" } });
    const outsider = await registerUser(app);
    await insertParticipant(app, cycle.id, outsider.user.id);
    const res = await app.inject({
      method: "POST",
      url: `/api/v1/crowd/cycles/${cycle.id}/reports`,
      headers: { cookie: outsider.cookie },
      payload: { title: "Tombol bayar error", steps: "1. Buka 2. Klik", expected: "Berhasil", actual: "Gagal", environment: "Chrome", suggestedSeverity: "major" },
    });
    expect(res.statusCode, res.body).toBe(201);
    const events = await eventsOf(fx.project.id);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      kind: "crowd_report_submitted",
      branch: null,
      runId: null,
      payload: { number: 1, title: "Tombol bayar error", cycleNumber: cycle.number, cycleTitle: "Uji rilis" },
    });
    expect(events[0]!.crowdReportId).toBe(res.json().id);
  });

  it("retensi 30 hari: ingest menghapus kejadian lama project itu saja", async () => {
    const a = await setup();
    const b = await setup();
    for (const p of [a, b]) {
      await app.db.insert(notificationEvents).values({
        projectId: p.project.id,
        kind: "run_failed",
        branch: "main",
        payload: {},
        createdAt: sql`now() - interval '31 days'`,
      });
    }
    await uploadOk(a.project.slug, a.token, PASS);
    expect(await eventsOf(a.project.id)).toEqual([]);
    expect(await eventsOf(b.project.id)).toHaveLength(1);
  });

  it("atomik: bila penulisan kejadian gagal, run juga tidak tersimpan", async () => {
    const { project, token } = await setup();
    await app.db.execute(sql.raw(`
      create or replace function tp_test_fail_event() returns trigger language plpgsql as $$
      begin
        if new.branch = 'boom' then raise exception 'gagal sengaja'; end if;
        return new;
      end $$;
      drop trigger if exists tp_test_fail_event on notification_events;
      create trigger tp_test_fail_event before insert on notification_events for each row execute function tp_test_fail_event();
    `));
    try {
      const res = await upload(project.slug, token, FAIL, "branch=boom");
      expect(res.statusCode).toBe(500);
      const stored = await app.db.select().from(runs).where(eq(runs.projectId, project.id));
      expect(stored).toEqual([]);
      expect(await eventsOf(project.id)).toEqual([]);
    } finally {
      await app.db.execute(sql.raw("drop trigger if exists tp_test_fail_event on notification_events; drop function if exists tp_test_fail_event();"));
    }
  });
});
