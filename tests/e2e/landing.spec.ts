import { AppShell } from "../pages/AppShell.js";
import { LandingPage, type FeatureSlug, type QualityLink } from "../pages/LandingPage.js";
import { LoginPage } from "../pages/LoginPage.js";
import { ProjectsPage } from "../pages/ProjectsPage.js";
import { expect, test } from "../support/fixtures.js";
import { simulateMeOutage } from "../support/outage.js";

const LANDING_TITLE = "TestPulse — Pantau kesehatan testing tim Anda";

const QUALITY_LINKS: Record<QualityLink, string> = {
  allure: "https://safeqq.github.io/testpulse/",
  mutation: "https://safeqq.github.io/testpulse/mutation/",
  ci: "https://github.com/Safeqq/testpulse/actions/workflows/ci.yml",
  source: "https://github.com/Safeqq/testpulse",
  strategy: "https://github.com/Safeqq/testpulse/blob/main/docs/TEST_STRATEGY.md",
};

const AVAILABLE: FeatureSlug[] = ["projects", "team", "invitations", "dashboard", "bug-tracker", "manual-tests", "crowdtesting", "desktop"];

test.describe("Landing page", () => {
  test("pengunjung anonim melihat semua bagian di /, tanpa dialihkan", async ({ page }) => {
    const landing = new LandingPage(page);
    await landing.goto();

    await expect(page).toHaveURL(/\/$/);
    await expect(page).toHaveTitle(LANDING_TITLE);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pantau kesehatan testing tim Anda di satu tempat.");
    await expect(landing.hero).toContainText("test manual");
    await expect(landing.hero).toContainText("crowdtesting");
    await expect(landing.hero).toContainText("notifikasi desktop");
    await expect(landing.hero.getByText("Pratinjau", { exact: true })).toBeVisible();
    for (const section of [landing.features, landing.howItWorks, landing.quality, landing.roadmap, landing.footer]) {
      await expect(section).toBeVisible();
    }
    await expect(new AppShell(page).loginLink).toBeVisible();
    await expect(new AppShell(page).registerLink).toBeVisible();
  });

  test("tombol utama mengarah ke /register dan demo project publik", async ({ page }) => {
    const landing = new LandingPage(page);
    await landing.goto();
    await expect(landing.ctaRegister).toHaveText("Daftar gratis");
    await expect(landing.ctaDemo).toHaveText("Lihat demo project publik");

    await landing.ctaRegister.click();
    await expect(page).toHaveURL(/\/register$/);

    await landing.goto();
    await landing.ctaDemo.click();
    await expect(page).toHaveURL(/\/p\/testpulse$/);
  });

  test("link kualitas punya href persis dan dibuka aman di tab baru", async ({ page }) => {
    const landing = new LandingPage(page);
    await landing.goto();
    // Skor mutation sama dengan snapshot di docs/TEST_STRATEGY.md (final review: klaim 100% untuk api tidak lagi benar).
    await expect(landing.quality).toContainText("Mutation score kode domain (gate 80%): 100% di packages/shared, apps/api, dan logika inti apps/desktop");

    for (const [name, href] of Object.entries(QUALITY_LINKS) as Array<[QualityLink, string]>) {
      const link = landing.qualityLink(name);
      await expect(link).toHaveAttribute("href", href);
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAttribute("rel", /\bnoopener\b/);
      await expect(link).toHaveAttribute("rel", /\bnoreferrer\b/);
    }
  });

  test("tidak ada lagi badge Segera; semua fitur termasuk aplikasi desktop sudah tersedia", async ({ page }) => {
    const landing = new LandingPage(page);
    await landing.goto();

    await expect(landing.soonBadges).toHaveCount(0);
    for (const slug of AVAILABLE) {
      await expect(landing.feature(slug)).toBeVisible();
      await expect(landing.feature(slug).getByTestId("feature-soon-badge")).toHaveCount(0);
      await expect(landing.feature(slug)).toContainText("Tersedia");
    }
    await expect(landing.feature("dashboard")).toContainText("perbandingan versi");
    await expect(landing.feature("manual-tests")).toContainText("Test case manual");
    await expect(landing.feature("crowdtesting")).toContainText("Crowdtesting");
    await expect(landing.feature("desktop")).toContainText("Aplikasi desktop");
  });

  test("roadmap memuat tahap 1 sampai 6 dan footer tanpa atribusi pembuat", async ({ page }) => {
    const landing = new LandingPage(page);
    await landing.goto();

    for (const stage of ["Tahap 1", "Tahap 2", "Tahap 3", "Tahap 4", "Tahap 5", "Tahap 6"]) {
      await expect(landing.roadmap).toContainText(stage);
    }
    await expect(landing.roadmap.getByRole("listitem").filter({ hasText: "Tahap 2" })).toContainText("Live");
    await expect(landing.roadmap.getByRole("listitem").filter({ hasText: "Tahap 3" })).toContainText("Live");
    await expect(landing.roadmap.getByRole("listitem").filter({ hasText: "Tahap 4" })).toContainText("Live");
    await expect(landing.roadmap.getByRole("listitem").filter({ hasText: "Tahap 5" })).toContainText("Live");
    await expect(landing.roadmap.getByRole("listitem").filter({ hasText: "Tahap 6" })).toContainText("Live");
    await expect(landing.roadmap).not.toContainText("Berikutnya");
    await expect(landing.footer).toContainText("TestPulse");
    await expect(landing.footer).not.toContainText("Dibuat oleh");
    await expect(landing.footer.getByRole("link", { name: "GitHub" })).toHaveAttribute(
      "href",
      "https://github.com/Safeqq/testpulse",
    );
    await expect(landing.footer.getByRole("link", { name: "Dokumentasi" })).toHaveAttribute(
      "href",
      "https://github.com/Safeqq/testpulse#readme",
    );
    await expect(landing.footer.getByRole("link", { name: "Laporan test" })).toHaveAttribute(
      "href",
      QUALITY_LINKS.allure,
    );
    await expect(landing.footer.getByRole("link", { name: "Laporan mutation" })).toHaveAttribute(
      "href",
      QUALITY_LINKS.mutation,
    );
  });

  test("user yang masuk membuka / dan melihat daftar project, bukan landing", async ({ signedInPage }) => {
    const { page } = await signedInPage();
    await page.goto("/");

    const projects = new ProjectsPage(page);
    await expect(projects.empty.or(projects.list)).toBeVisible();
    await expect(page.getByTestId("landing-hero")).toHaveCount(0);
  });

  test("login lewat form lalu / menampilkan daftar project", async ({ page, api }) => {
    const { user, password } = await api.register();
    const login = new LoginPage(page);
    await login.goto();
    await login.login(user.email, password);
    await expect(page).toHaveURL(/\/$/);

    await page.goto("/");
    const projects = new ProjectsPage(page);
    await expect(projects.empty.or(projects.list)).toBeVisible();
    await expect(page.getByTestId("landing-hero")).toHaveCount(0);
  });

  test("status memuat menampilkan kerangka netral, tanpa landing dan tanpa pengalihan", async ({ page }) => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/v1/auth/me", async (route) => {
      await gate;
      await route.continue();
    });

    await page.goto("/");
    const landing = new LandingPage(page);
    await expect(landing.loading).toBeVisible();
    await expect(landing.hero).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);

    release();
    await expect(landing.hero).toBeVisible();
    await expect(landing.loading).toHaveCount(0);
  });

  test("/auth/me gagal (503): banner galat sesi tampil, landing tidak dirender, tetap di /", async ({
    signedInPage,
  }) => {
    const { page } = await signedInPage();
    const shell = new AppShell(page);
    const landing = new LandingPage(page);
    const outage = await simulateMeOutage(page);

    await page.goto("/");

    await expect(shell.sessionError).toBeVisible();
    await expect(landing.hero).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);

    // Pulih: coba lagi menampilkan beranda user yang masuk, bukan landing.
    outage.active = false;
    await shell.sessionRetry.click();
    await expect(shell.currentUser).toBeVisible();
    const projects = new ProjectsPage(page);
    await expect(projects.empty.or(projects.list)).toBeVisible();
    await expect(landing.hero).toHaveCount(0);
  });

  test("logout dari / berakhir di /login tanpa pengalihan ke tempat lain", async ({ signedInPage }) => {
    const { page } = await signedInPage();
    const shell = new AppShell(page);
    const visited: string[] = [];

    await page.goto("/");
    await expect(shell.currentUser).toBeVisible();
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) visited.push(new URL(frame.url()).pathname + new URL(frame.url()).search);
    });

    await shell.logout();

    await expect(page).toHaveURL(/\/login$/);
    await shell.expectAnonymous();
    // Hanya boleh berpindah ke /login polos; tidak ada /login?next=..., dan tidak berhenti di / sebagai landing.
    expect(visited.filter((url) => url !== "/login")).toEqual([]);
  });

  test("monitor di hero bergerak dan bisa dijeda lalu dilanjutkan", async ({ page }) => {
    const landing = new LandingPage(page);
    await landing.goto();
    const strip = landing.console.locator("g[clip-path] > g");
    const position = () => strip.getAttribute("transform");

    const start = await position();
    await expect.poll(position).not.toBe(start);
    // Skenarionya: run gagal datang dalam beberapa detik pertama, disusul notifikasi, lalu CI pulih.
    await expect(landing.console).toHaveAttribute("data-status", "failed", { timeout: 15_000 });
    await expect(landing.console.getByText("CI gagal di main")).toBeVisible();

    await landing.consoleToggle.click();
    await expect(landing.consoleToggle).toHaveAccessibleName("Lanjutkan animasi");
    const paused = await position();
    await page.waitForTimeout(400);
    expect(await position()).toBe(paused);

    await landing.consoleToggle.click();
    await expect(landing.consoleToggle).toHaveAccessibleName("Jeda animasi");
    await expect.poll(position).not.toBe(paused);
  });

  test("bagian di bawah layar muncul saat digulir", async ({ page }) => {
    const landing = new LandingPage(page);
    await landing.goto();
    const hidden = landing.roadmap.locator("[data-reveal]:not([data-revealed])");
    await expect(hidden).not.toHaveCount(0);
    await expect(hidden.first()).toHaveCSS("opacity", "0");

    await landing.footer.scrollIntoViewIfNeeded();
    await expect(hidden).toHaveCount(0);
    await expect(landing.roadmap.locator("[data-reveal]").last()).toHaveCSS("opacity", "1");
  });

  test("dengan gerak dikurangi semua isi langsung tampil dan monitor diam", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const landing = new LandingPage(page);
    await landing.goto();

    await expect(landing.consoleToggle).toHaveCount(0);
    await expect(landing.console.getByText("CI pulih di main")).toBeVisible();
    const strip = landing.console.locator("g[clip-path] > g");
    const position = await strip.getAttribute("transform");
    await page.waitForTimeout(400);
    expect(await strip.getAttribute("transform")).toBe(position);
    for (const section of await page.locator("[data-reveal]").all()) await expect(section).toHaveCSS("opacity", "1");
  });

  test("landing lolos pemeriksaan aksesibilitas di kedua tema", async ({ page, expectNoA11yViolationsInBothThemes }) => {
    // Gerak dikurangi: semua bagian tampil penuh, jadi axe menilai seluruh halaman, bukan hanya yang sudah digulir.
    await page.emulateMedia({ reducedMotion: "reduce" });
    const landing = new LandingPage(page);
    await landing.goto();
    await expectNoA11yViolationsInBothThemes(page);
  });

  test("di 375 px landing tidak menimbulkan scroll horizontal dan menu mobile bisa dibuka", async ({
    page,
    expectNoA11yViolationsInBothThemes,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 375, height: 812 });
    const landing = new LandingPage(page);
    await landing.goto();
    await landing.footer.scrollIntoViewIfNeeded();

    const noHorizontalScroll = () =>
      page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    expect(await noHorizontalScroll()).toBe(true);
    await expect(landing.ctaRegister).toBeVisible();
    await expect(landing.ctaDemo).toBeVisible();

    const shell = new AppShell(page);
    await shell.mobileMenuToggle.click();
    await expect(shell.loginLink).toBeVisible();
    expect(await noHorizontalScroll()).toBe(true);
    await expectNoA11yViolationsInBothThemes(page);
  });
});
