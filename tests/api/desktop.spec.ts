import {
  desktopProjectDto,
  desktopSummaryDto,
  desktopTokenDto,
  deviceApprovalDto,
  deviceCodeDto,
  deviceCodeInfoDto,
  deviceTokenDto,
  feedPageDto,
} from "@testpulse/shared";
import { expect, test } from "../support/fixtures.js";
import { expectApiError, parseBody } from "../support/http.js";
import { buildJUnit } from "../support/junit.js";

const API = "/api/v1";
/** Schema array dari schema elemen shared (paket tests tidak bergantung langsung pada zod). */
const arrayOf = <T>(item: { parse(data: unknown): T }) => ({
  parse(data: unknown): T[] {
    expect(Array.isArray(data)).toBe(true);
    return (data as unknown[]).map((x) => item.parse(x));
  },
});
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

test.describe("Aplikasi desktop lewat proxy (spec Tahap 6)", () => {
  test("device login → feed menampilkan run gagal dari upload CI; semua respons sesuai schema dan tanpa email", async ({ api }) => {
    const owner = await api.register();
    const project = await api.createProject(owner);
    const anon = await api.anonymous();

    const code = await parseBody(await anon.post(`${API}/devices/codes`, { data: { clientName: "TestPulse Desktop · E2E" } }), 201, deviceCodeDto);
    expect(code.verificationUrl).toMatch(new RegExp(`/connect\\?code=${code.userCode}$`));
    await expectApiError(await anon.post(`${API}/devices/token`, { data: { deviceCode: code.deviceCode } }), 400, "AUTHORIZATION_PENDING");

    const info = await parseBody(await owner.request.get(`${API}/devices/codes/${code.userCode}`), 200, deviceCodeInfoDto);
    expect(info.clientName).toBe("TestPulse Desktop · E2E");
    await parseBody(await owner.request.post(`${API}/devices/codes/${code.userCode}/approve`), 200, deviceApprovalDto);
    const issued = await parseBody(await anon.post(`${API}/devices/token`, { data: { deviceCode: code.deviceCode } }), 200, deviceTokenDto);
    expect(issued.user.id).toBe(owner.user.id);

    const desktop = await api.anonymous({ authorization: `Bearer ${issued.token}` });
    const head = await parseBody(await desktop.get(`${API}/desktop/feed`), 200, feedPageDto);
    expect(head.events).toEqual([]);

    const { token } = await api.createToken(owner, project.slug);
    const upload = await api.uploadRun(token, project.slug, buildJUnit([{ name: "a", status: "failed" }]), { branch: "main" });
    expect(upload.status()).toBe(201);
    const { runId } = (await upload.json()) as { runId: string };

    const feedRes = await desktop.get(`${API}/desktop/feed?cursor=${encodeURIComponent(head.nextCursor)}`);
    const page = await parseBody(feedRes, 200, feedPageDto);
    expect(page.events.map((e) => [e.kind, e.path])).toEqual([["run_failed", `/p/${project.slug}/runs/${runId}`]]);

    const summaryRes = await desktop.get(`${API}/desktop/summary`);
    const summary = await parseBody(summaryRes, 200, desktopSummaryDto);
    expect(summary.projects).toEqual([
      expect.objectContaining({ slug: project.slug, role: "admin", branch: "main", lastRun: expect.objectContaining({ id: runId, status: "failed" }) }),
    ]);
    const projectsRes = await desktop.get(`${API}/desktop/projects`);
    await parseBody(projectsRes, 200, arrayOf(desktopProjectDto));
    const tokensRes = await owner.request.get(`${API}/me/desktop-tokens`);
    const tokens = await parseBody(tokensRes, 200, arrayOf(desktopTokenDto));
    expect(tokens.map((t) => t.id)).toEqual([issued.tokenId]);

    for (const res of [feedRes, summaryRes, projectsRes, tokensRes]) expect(await res.text()).not.toMatch(EMAIL);

    expect((await desktop.delete(`${API}/desktop/session`)).status()).toBe(204);
    await expectApiError(await desktop.get(`${API}/desktop/feed`), 401, "UNAUTHENTICATED");
  });
});
