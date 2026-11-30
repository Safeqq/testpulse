import { randomUUID } from "node:crypto";
import { runDetailDto, type CreatedTokenDto, type Visibility } from "@testpulse/shared";
import type { TestApi, TestUser } from "../support/api-client.js";
import { expect, test } from "../support/fixtures.js";
import { expectApiError } from "../support/http.js";
import { buildJUnit } from "../support/junit.js";
import { crowdReportBody, cycleBody } from "../support/crowd.js";
import {
  ACTORS,
  DEFAULT_ERROR_CODE,
  MATRIX,
  DESKTOP_ACTORS,
  DESKTOP_MATRIX,
  PUBLIC_ACTORS,
  PUBLIC_MATRIX,
  type Actor,
  type MatrixContext,
  type PublicActor,
  type PublicMatrixContext,
} from "./authorization-matrix.js";

/**
 * Menyiapkan project segar dan aktor; `admin` adalah pembuat project (admin satu-satunya).
 * Dengan `bearer`, aktornya anonim yang membawa token sah milik pemilik project: token CI project itu (`"ci"`, harus
 * diabaikan di luar upload) atau token desktop pemiliknya (`"desktop"`, Tahap 6: harus diabaikan di luar `/desktop/*`).
 */
async function setup(api: TestApi, actor: Actor, visibility: Visibility, bearer: false | "ci" | "desktop" = false): Promise<MatrixContext> {
  const owner = await api.register();
  const project = await api.createProject(owner);
  if (visibility === "public") await api.setVisibility(owner, project.slug, "public");

  let ci: Promise<CreatedTokenDto> | undefined;
  const ciToken = () => (ci ??= api.createToken(owner, project.slug));

  let http = owner.request;
  let actorId = owner.user.id;
  switch (actor) {
    case "anonymous":
      http = await api.anonymous(
        bearer === "ci"
          ? { authorization: `Bearer ${(await ciToken()).token}` }
          : bearer === "desktop"
            ? { authorization: `Bearer ${(await api.connectDesktop(owner)).token}` }
            : undefined,
      );
      actorId = randomUUID();
      break;
    case "nonMemberPrivate":
    case "nonMemberPublic": {
      const stranger = await api.register();
      http = stranger.request;
      actorId = stranger.user.id;
      break;
    }
    case "viewer":
    case "tester": {
      const member = await api.addMember(owner, project.slug, actor);
      http = member.request;
      actorId = member.user.id;
      break;
    }
    case "admin":
      break;
  }

  let target: Promise<string> | undefined;
  let invitation: Promise<string> | undefined;
  let run: Promise<{ runId: string; testCaseId: string }> | undefined;
  const seededRun = () =>
    (run ??= (async () => {
      const upload = await api.uploadRun((await ciToken()).token, project.slug, buildJUnit([{ name: "gagal", status: "failed" }]), {
        branch: "main",
      });
      const { runId } = (await upload.json()) as { runId: string };
      const detail = await owner.request.get(`/api/v1/projects/${project.slug}/runs/${runId}?status=all`);
      const parsed = runDetailDto.parse(await detail.json());
      const testCaseId = parsed.results[0]?.testCaseId;
      if (!testCaseId) throw new Error("run awal tidak memuat hasil test");
      return { runId, testCaseId };
    })());

  // Bug dibuat admin project; komentarnya ditulis tester khusus agar selalu "milik orang lain" bagi aktor mana pun.
  let bug: Promise<number> | undefined;
  const seededBug = () => (bug ??= api.createBug(owner, project.slug, { title: "Bug awal matriks" }).then((b) => b.number));
  let comment: Promise<string> | undefined;

  // Test manual: dibuat admin project. Suite untuk DELETE sengaja terpisah dari suite berisi case agar tetap kosong.
  let emptySuite: Promise<string> | undefined;
  let manualCase: Promise<number> | undefined;
  let manualRun: Promise<{ number: number; runCaseId: string }> | undefined;
  const seededCase = () =>
    (manualCase ??= (async () => {
      const suite = await api.createSuite(owner, project.slug, { name: "Suite berisi case" });
      return (await api.createCase(owner, project.slug, { suiteId: suite.id, title: "Case awal matriks", steps: [{ action: "Buka halaman", expected: "Tampil" }] })).number;
    })());
  const seededManualRun = () =>
    (manualRun ??= (async () => {
      const caseNumber = await seededCase();
      const created = await api.createManualRun(owner, project.slug, { name: "Run awal matriks", caseNumbers: [caseNumber] });
      const [first] = await api.listRunCases(owner, project.slug, created.number);
      if (!first) throw new Error("run manual awal tidak memuat run case");
      return { number: created.number, runCaseId: first.id };
    })());

  // Crowdtesting: cycle terbuka dibuat admin; pesertanya pengguna luar (bukan anggota) dengan satu laporan `submitted`.
  let crowd: Promise<{ cycle: { id: string; number: number; version: number }; participant: TestUser; reportNumber: number }> | undefined;
  const seededCrowd = () =>
    (crowd ??= (async () => {
      const cycle = await api.createOpenCycle(owner, project.slug, cycleBody());
      const participant = await api.register();
      await api.joinCycle(participant, cycle.id);
      const report = await api.submitCrowdReport(participant, cycle.id, crowdReportBody());
      return { cycle, participant, reportNumber: report.number };
    })());
  let accepted: Promise<{ number: number; version: number }> | undefined;
  let emptyCycle: Promise<number> | undefined;

  return {
    http,
    slug: project.slug,
    actorId,
    targetMemberId: () => (target ??= api.addMember(owner, project.slug, "tester").then((m) => m.user.id)),
    invitationId: () => (invitation ??= api.createInvitation(owner, project.slug, "viewer").then((i) => i.id)),
    runId: async () => (await seededRun()).runId,
    testCaseId: async () => (await seededRun()).testCaseId,
    tokenId: async () => (await ciToken()).id,
    bugNumber: seededBug,
    commentId: () =>
      (comment ??= (async () => {
        const number = await seededBug();
        const author = await api.addMember(owner, project.slug, "tester");
        return (await api.addComment(author, project.slug, number, { body: "Komentar orang lain" })).id;
      })()),
    suiteId: () => (emptySuite ??= api.createSuite(owner, project.slug, { name: "Suite kosong matriks" }).then((s) => s.id)),
    caseNumber: seededCase,
    manualRunNumber: async () => (await seededManualRun()).number,
    runCaseId: async () => (await seededManualRun()).runCaseId,
    cycle: async () => (await seededCrowd()).cycle,
    crowdReportNumber: async () => (await seededCrowd()).reportNumber,
    acceptedReport: () =>
      (accepted ??= (async () => {
        const { cycle, participant } = await seededCrowd();
        const report = await api.submitCrowdReport(participant, cycle.id, crowdReportBody({ title: "Laporan diterima matriks" }));
        const triaged = await api.triage(owner, project.slug, report.number, { version: report.version, decision: "accept" });
        return { number: triaged.number, version: triaged.version };
      })()),
    participantId: async () => (await seededCrowd()).participant.user.id,
    emptyCycleNumber: () =>
      (emptyCycle ??= api.createOpenCycle(owner, project.slug, cycleBody({ title: "Cycle kosong matriks" })).then((c) => c.number)),
  };
}

function visibilityFor(actor: Actor): Visibility {
  return actor === "nonMemberPublic" ? "public" : "private";
}

test.describe("Matriks otorisasi (spec §7)", () => {
  for (const row of MATRIX) {
    for (const actor of ACTORS) {
      const status = row.expected[actor];
      test(`${row.name} sebagai ${actor} → ${status}`, async ({ api }) => {
        const ctx = await setup(api, actor, visibilityFor(actor));
        const res = await row.request(ctx);
        if (status >= 400) {
          await expectApiError(res, status, row.errorCodes?.[actor] ?? DEFAULT_ERROR_CODE[status]!);
        } else {
          expect(res.status(), await res.text()).toBe(status);
        }
      });
    }

    // Anonim terhadap project publik: hanya GET project yang boleh; endpoint lain tetap 401.
    const publicStatus = row.anonymousOnPublic ?? row.expected.anonymous;
    test(`${row.name} sebagai anonymous (project publik) → ${publicStatus}`, async ({ api }) => {
      const ctx = await setup(api, "anonymous", "public");
      const res = await row.request(ctx);
      if (publicStatus >= 400) {
        await expectApiError(res, publicStatus, DEFAULT_ERROR_CODE[publicStatus]!);
      } else {
        expect(res.status(), await res.text()).toBe(publicStatus);
      }
    });
  }
});

test.describe("Token CI di luar endpoint upload (spec §7.1)", () => {
  // Bearer yang sah diabaikan di semua endpoint selain upload: hasilnya sama persis dengan anonim tanpa token.
  for (const row of MATRIX.filter((r) => r.bearerIgnored !== false)) {
    for (const visibility of ["private", "public"] as const) {
      const status = visibility === "public" ? (row.anonymousOnPublic ?? row.expected.anonymous) : row.expected.anonymous;
      test(`${row.name} dengan token CI sah (project ${visibility}) diperlakukan anonim → ${status}`, async ({ api }) => {
        const ctx = await setup(api, "anonymous", visibility, "ci");
        const res = await row.request(ctx);
        if (status >= 400) {
          await expectApiError(res, status, DEFAULT_ERROR_CODE[status]!);
        } else {
          expect(res.status(), await res.text()).toBe(status);
        }
      });
    }
  }
});

// Review Focus 3 Tahap 6: token desktop pemilik project tidak membuka apa pun di endpoint lama, termasuk baca publik.
test.describe("Token desktop di luar endpoint desktop (spec Tahap 6 §4)", () => {
  for (const row of MATRIX.filter((r) => r.bearerIgnored !== false)) {
    for (const visibility of ["private", "public"] as const) {
      const status = visibility === "public" ? (row.anonymousOnPublic ?? row.expected.anonymous) : row.expected.anonymous;
      test(`${row.name} dengan token desktop pemilik (project ${visibility}) diperlakukan anonim → ${status}`, async ({ api }) => {
        const ctx = await setup(api, "anonymous", visibility, "desktop");
        const res = await row.request(ctx);
        if (status >= 400) {
          await expectApiError(res, status, DEFAULT_ERROR_CODE[status]!);
        } else {
          expect(res.status(), await res.text()).toBe(status);
        }
      });
    }
  }
});

test.describe("Matriks otorisasi device login dan endpoint desktop (spec Tahap 6 §6.5)", () => {
  for (const row of DESKTOP_MATRIX) {
    for (const actor of DESKTOP_ACTORS) {
      const status = row.expected[actor];
      test(`${row.name} sebagai ${actor} → ${status}`, async ({ api }) => {
        const owner = await api.register();
        const project = await api.createProject(owner);
        const desktop = await api.connectDesktop(owner);
        const headers =
          actor === "desktopToken"
            ? { authorization: `Bearer ${desktop.token}` }
            : actor === "ciToken"
              ? { authorization: `Bearer ${(await api.createToken(owner, project.slug)).token}` }
              : undefined;
        const http = actor === "session" ? owner.request : await api.anonymous(headers);
        const res = await row.request({ http, api, owner, desktopTokenId: desktop.tokenId });
        if (status >= 400) {
          await expectApiError(res, status, row.errorCode ?? DEFAULT_ERROR_CODE[status]!);
        } else {
          expect(res.status(), await res.text()).toBe(status);
        }
      });
    }
  }
});

test.describe("Urutan pengecekan (spec §7)", () => {
  // Endpoint yang mewajibkan login memberi 401 ke anonim sebelum project dicari (endpoint baca publik memberi 404).
  const loginRequired = MATRIX.filter((row) => row.expected.anonymous === 401);

  test("project yang tidak ada tidak bisa dibedakan dari project privat bagi bukan anggota", async ({ api }) => {
    const stranger = await api.register();
    const missing = await stranger.request.get("/api/v1/projects/tidak-ada-sama-sekali");
    await expectApiError(missing, 404, "PROJECT_NOT_FOUND");

    const owner = await api.register();
    const project = await api.createProject(owner);
    const hidden = await stranger.request.get(`/api/v1/projects/${project.slug}`);
    await expectApiError(hidden, 404, "PROJECT_NOT_FOUND");
    expect(await hidden.json()).toEqual(await missing.json());
  });

  test("anonim mendapat 401 di semua endpoint wajib login, juga untuk project yang tidak ada", async ({ api }) => {
    const anon = await api.anonymous();
    for (const row of loginRequired) {
      const ctx: MatrixContext = {
        http: anon,
        slug: "tidak-ada-sama-sekali",
        actorId: randomUUID(),
        targetMemberId: async () => randomUUID(),
        invitationId: async () => randomUUID(),
        runId: async () => randomUUID(),
        testCaseId: async () => randomUUID(),
        tokenId: async () => randomUUID(),
        bugNumber: async () => 1,
        commentId: async () => randomUUID(),
        suiteId: async () => randomUUID(),
        caseNumber: async () => 1,
        manualRunNumber: async () => 1,
        runCaseId: async () => randomUUID(),
        cycle: async () => ({ number: 1, version: 1 }),
        crowdReportNumber: async () => 1,
        acceptedReport: async () => ({ number: 1, version: 1 }),
        participantId: async () => randomUUID(),
        emptyCycleNumber: async () => 1,
      };
      await expectApiError(await row.request(ctx), 401, "UNAUTHENTICATED");
    }
  });
});

/**
 * Aktor API publik crowdtesting dilihat dari satu cycle terbuka di project publik. Peserta lain sudah mengirim satu
 * laporan yang diterima (untuk profil dan "laporan orang lain"); aktor peserta mengirim laporannya sendiri sebelum
 * keluar atau dikeluarkan. Dengan `bearer`, aktornya anonim yang membawa token CI sah milik project itu.
 */
async function setupPublic(api: TestApi, actor: PublicActor, bearer = false): Promise<PublicMatrixContext> {
  const owner = await api.register();
  const project = await api.createProject(owner);
  await api.setVisibility(owner, project.slug, "public");
  const cycle = await api.createOpenCycle(owner, project.slug, cycleBody());
  const other = await api.register();
  await api.joinCycle(other, cycle.id);
  const otherReport = await api.submitCrowdReport(other, cycle.id, crowdReportBody({ title: "Laporan peserta lain" }));
  await api.triage(owner, project.slug, otherReport.number, { version: otherReport.version, decision: "accept" });

  let user: TestUser | undefined;
  let ownReportId: string | null = null;
  const participate = async () => {
    user = await api.register();
    await api.joinCycle(user, cycle.id);
    ownReportId = (await api.submitCrowdReport(user, cycle.id, crowdReportBody({ title: "Laporan aktor matriks" }))).id;
  };
  switch (actor) {
    case "anonymous":
      break;
    case "nonParticipant":
      user = await api.register();
      break;
    case "active":
      await participate();
      break;
    case "left":
      await participate();
      await api.leaveCycle(user!, cycle.id);
      break;
    case "removed":
      await participate();
      await api.removeParticipant(owner, project.slug, cycle.number, user!.user.id);
      break;
    case "member":
      user = await api.addMember(owner, project.slug, "tester");
      break;
  }
  const http =
    user?.request ??
    (await api.anonymous(bearer ? { authorization: `Bearer ${(await api.createToken(owner, project.slug)).token}` } : undefined));
  return { http, cycleId: cycle.id, otherTesterId: other.user.id, ownReportId, otherReportId: otherReport.id };
}

test.describe("Matriks otorisasi API publik crowdtesting (spec Tahap 5 §8.4)", () => {
  for (const row of PUBLIC_MATRIX) {
    for (const actor of PUBLIC_ACTORS) {
      const status = row.expected[actor];
      if (status === undefined) continue;
      test(`${row.name} sebagai ${actor} → ${status}`, async ({ api }) => {
        const res = await row.request(await setupPublic(api, actor));
        if (status >= 400) {
          await expectApiError(res, status, row.errorCodes?.[actor] ?? DEFAULT_ERROR_CODE[status]!);
        } else {
          expect(res.status(), await res.text()).toBe(status);
        }
      });
    }

    // Token CI sah diabaikan di API publik: pembawanya diperlakukan persis seperti anonim.
    const anonymousStatus = row.expected.anonymous!;
    test(`${row.name} dengan token CI sah diperlakukan anonim → ${anonymousStatus}`, async ({ api }) => {
      const res = await row.request(await setupPublic(api, "anonymous", true));
      if (anonymousStatus >= 400) {
        await expectApiError(res, anonymousStatus, DEFAULT_ERROR_CODE[anonymousStatus]!);
      } else {
        expect(res.status(), await res.text()).toBe(anonymousStatus);
      }
    });
  }
});
