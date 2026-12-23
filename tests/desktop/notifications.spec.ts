import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import type { TestApi, TestUser } from "../support/api-client.js";
import { crowdReportBody, joinedTester, seedCrowd } from "../support/crowd.js";
import { expect, test, titles, waitConnected, type LaunchedDesktop } from "../support/desktop.js";
import { buildJUnit } from "../support/junit.js";

const failing = buildJUnit([
  { suite: "checkout", name: "bayar" },
  { suite: "checkout", name: "keranjang", status: "failed", message: "Assertion gagal" },
]);
const passing = buildJUnit([
  { suite: "checkout", name: "bayar" },
  { suite: "checkout", name: "keranjang" },
]);

async function upload(api: TestApi, token: string, slug: string, xml: string, branch: string) {
  expect((await api.uploadRun(token, slug, xml, { branch, name: "CI e2e" })).status()).toBe(201);
}

/** Menunggu ringkasan tray memuat run terakhir: polling yang membawa kejadiannya sudah diproses. */
async function waitTrayLabel(d: LaunchedDesktop, pattern: RegExp) {
  await expect.poll(async () => (await d.recorded()).tray?.items.map((i) => i.label).join("\n") ?? "", { timeout: 20_000 }).toMatch(pattern);
}

async function ownerWithDesktop(api: TestApi, desktop: (opts?: { token?: string }) => Promise<LaunchedDesktop>) {
  const owner = await api.register();
  const project = await api.createProject(owner);
  const ci = await api.createToken(owner, project.slug);
  const { token } = await api.connectDesktop(owner);
  const d = await desktop({ token });
  await waitConnected(d);
  return { owner, project, ci: ci.token, d };
}

test.describe("Aplikasi desktop: notifikasi", () => {
  test("run gagal di main → 'CI gagal', lalu run lulus → 'Kembali hijau'", async ({ api, desktop }) => {
    const { project, ci, d } = await ownerWithDesktop(api, desktop);
    await upload(api, ci, project.slug, failing, "main");
    await expect.poll(() => titles(d), { timeout: 20_000 }).toEqual([`CI gagal · ${project.name}`]);
    expect((await d.recorded()).notifications[0]?.body).toBe("main: 1 test gagal (CI e2e)");

    await upload(api, ci, project.slug, passing, "main");
    await expect.poll(() => titles(d), { timeout: 20_000 }).toEqual([`CI gagal · ${project.name}`, `Kembali hijau · ${project.name}`]);
  });

  test("run gagal di branch lain tidak memberi notifikasi", async ({ api, desktop }) => {
    const { project, ci, d } = await ownerWithDesktop(api, desktop);
    await upload(api, ci, project.slug, passing, "main");
    await waitTrayLabel(d, /· main: lulus/);

    await upload(api, ci, project.slug, failing, "feature/x");
    // Penanda: run gagal di main sesudahnya; kejadian feature/x (id lebih kecil) pasti sudah diproses saat ini terekam.
    await upload(api, ci, project.slug, failing, "main");
    await expect.poll(() => titles(d), { timeout: 20_000 }).toEqual([`CI gagal · ${project.name}`]);
    const recorded = await d.recorded();
    expect(recorded.notifications.map((n) => n.body)).toEqual(["main: 1 test gagal (CI e2e)"]);
  });

  test("laporan crowd → admin menerima notifikasi, viewer tidak", async ({ api, desktop }) => {
    const seed = await seedCrowd(api);
    const cycle = seed.cycles[0];
    if (!cycle) throw new Error("cycle tidak dibuat");
    const viewer: TestUser = await api.addMember(seed.owner, seed.project.slug, "viewer");
    const ci = await api.createToken(seed.owner, seed.project.slug);
    const admin = await desktop({ token: (await api.connectDesktop(seed.owner)).token });
    const view = await desktop({ token: (await api.connectDesktop(viewer)).token });
    await Promise.all([waitConnected(admin), waitConnected(view)]);

    const tester = await joinedTester(api, cycle);
    const report = await api.submitCrowdReport(tester, cycle.id, crowdReportBody({ title: "Tombol bayar tidak merespons" }));
    await expect.poll(() => titles(admin), { timeout: 20_000 }).toEqual([`Laporan crowd baru · ${seed.project.name}`]);
    expect((await admin.recorded()).notifications[0]).toMatchObject({
      body: `CR-${report.number} · Tombol bayar tidak merespons`,
      path: `/p/${seed.project.slug}/crowd-reports/${report.number}`,
    });

    // Penanda untuk viewer: run gagal sesudah laporan; saat itu terekam, kejadian crowd sudah lewat tanpa notifikasi.
    await upload(api, ci.token, seed.project.slug, failing, "main");
    await expect.poll(() => titles(view), { timeout: 20_000 }).toEqual([`CI gagal · ${seed.project.name}`]);
  });

  test("4 laporan crowd dalam satu polling digabung menjadi satu notifikasi", async ({ api, desktop }) => {
    const seed = await seedCrowd(api);
    const cycle = seed.cycles[0];
    if (!cycle) throw new Error("cycle tidak dibuat");
    const { token } = await api.connectDesktop(seed.owner);
    const first = await desktop({ token });
    await waitConnected(first);
    // Cursor tersimpan di userData; aplikasi ditutup supaya keempat laporan terbaca dalam satu polling saat dibuka lagi.
    await first.app.close();

    const tester = await joinedTester(api, cycle);
    for (let i = 1; i <= 4; i += 1) await api.submitCrowdReport(tester, cycle.id, crowdReportBody({ title: `Laporan ${i}` }));

    const again = await desktop({ token, userDataDir: first.userDataDir });
    await expect.poll(() => titles(again), { timeout: 20_000 }).toEqual([`4 laporan crowd baru · ${seed.project.name}`]);
    expect((await again.recorded()).notifications[0]?.path).toBe(`/p/${seed.project.slug}`);
  });

  test("notifikasi dijeda → tidak ada yang direkam", async ({ api, desktop }) => {
    const { project, ci, d } = await ownerWithDesktop(api, desktop);
    await d.togglePause();
    await expect.poll(async () => (await d.recorded()).tray?.tooltip).toMatch(/notifikasi dijeda$/);

    await upload(api, ci, project.slug, failing, "main");
    await waitTrayLabel(d, /· main: gagal 1 test/);
    expect(await titles(d)).toEqual([]);
  });

  test("klik item tray membuka dashboard project di origin baseUrl", async ({ api, desktop, baseURL }) => {
    const { project, d } = await ownerWithDesktop(api, desktop);
    await expect.poll(async () => (await d.recorded()).tray?.items.length ?? 0).toBe(1);
    const item = (await d.recorded()).tray?.items[0];
    expect(item?.path).toBe(`/p/${project.slug}`);
    expect(await d.openFromTray(item?.path ?? "")).toBe(true);
    expect((await d.recorded()).opened).toEqual([`${baseURL}/p/${project.slug}`]);
  });

  test("API mati → 'Tidak terhubung', lalu pulih setelah dinyalakan lagi", async ({ api, desktop, baseURL }) => {
    test.setTimeout(300_000);
    const { d } = await ownerWithDesktop(api, desktop);
    const repoRoot = resolve(import.meta.dirname, "../..");
    const compose = (...args: string[]) => execFileSync("docker", ["compose", ...args], { cwd: repoRoot, stdio: "pipe" });

    compose("stop", "api");
    try {
      // Container yang mati tidak menolak koneksi, jadi permintaan menunggu batas waktu klien (65 detik, demi cold start).
      await expect.poll(async () => (await d.recorded()).status, { timeout: 90_000 }).toBe("offline");
      expect((await d.recorded()).tray?.tooltip).toBe("TestPulse · Tidak terhubung");
    } finally {
      compose("start", "api");
    }
    await expect
      .poll(async () => (await fetch(`${baseURL}/api/health`).catch(() => null))?.status ?? 0, { timeout: 90_000, intervals: [1000] })
      .toBe(200);
    await expect.poll(async () => (await d.recorded()).status, { timeout: 30_000 }).toBe("connected");
  });
});
