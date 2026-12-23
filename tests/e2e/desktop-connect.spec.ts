import { MAX_DESKTOP_TOKENS } from "@testpulse/shared";
import { horizontalOverflow, mobileContextOptions } from "../support/bugs.js";
import { expect, test } from "../support/fixtures.js";
import { LoginPage } from "../pages/LoginPage.js";

test.describe("Menghubungkan aplikasi desktop (/connect)", () => {
  test("anonim diarahkan masuk lalu kembali ke /connect dengan kodenya", async ({ api, page }) => {
    const user = await api.register();
    const code = await api.createDeviceCode("TestPulse Desktop · Windows");
    await page.goto(`/connect?code=${code.userCode}`);
    await expect(page).toHaveURL(/\/login\?next=/);
    await new LoginPage(page).login(user.user.email, user.password);
    await expect(page).toHaveURL(new RegExp(`/connect\\?code=${code.userCode}$`));
    await expect(page.getByTestId("connect-code")).toHaveText(code.userCode);
    await expect(page.getByTestId("connect-client")).toHaveText("TestPulse Desktop · Windows");
  });

  test("hubungkan → aplikasi desktop menerima token", async ({ api, signedInPage, expectNoA11yViolationsInBothThemes }) => {
    const { page } = await signedInPage();
    const code = await api.createDeviceCode();
    await page.goto(`/connect?code=${code.userCode}`);
    await expect(page.getByTestId("connect-approve")).toBeVisible();
    await expectNoA11yViolationsInBothThemes(page);
    await page.getByTestId("connect-approve").click();
    await expect(page.getByTestId("connect-result")).toContainText("Aplikasi desktop terhubung");
    expect((await api.exchangeDeviceCode(code.deviceCode)).status()).toBe(200);
    await expectNoA11yViolationsInBothThemes(page);
  });

  test("tolak → aplikasi desktop mendapat ACCESS_DENIED", async ({ api, signedInPage }) => {
    const { page } = await signedInPage();
    const code = await api.createDeviceCode();
    await page.goto(`/connect?code=${code.userCode}`);
    await page.getByTestId("connect-deny").click();
    await expect(page.getByTestId("connect-result")).toContainText("ditolak");
    const res = await api.exchangeDeviceCode(code.deviceCode);
    expect(res.status()).toBe(400);
    expect((await res.json()).error.code).toBe("ACCESS_DENIED");
  });

  test("kode salah → pesan tidak ditemukan; input manual huruf kecil tanpa tanda hubung", async ({ api, signedInPage }) => {
    const { page } = await signedInPage();
    await page.goto("/connect?code=ZZZZ-ZZZZ");
    await expect(page.getByTestId("connect-not-found")).toBeVisible();

    const code = await api.createDeviceCode("Desktop Manual");
    await page.goto("/connect");
    await page.getByTestId("connect-code-input").fill(code.userCode.replace("-", "").toLowerCase());
    await page.getByTestId("connect-code-submit").click();
    await expect(page.getByTestId("connect-client")).toHaveText("Desktop Manual");
    await expect(page.getByTestId("connect-code")).toHaveText(code.userCode);

    // Spasi sebagai pemisah: tetap ditampilkan persis seperti di aplikasi desktop.
    await page.goto("/connect");
    await page.getByTestId("connect-code-input").fill(code.userCode.replace("-", " "));
    await page.getByTestId("connect-code-submit").click();
    await expect(page.getByTestId("connect-code")).toHaveText(code.userCode);
  });

  test(`batas ${MAX_DESKTOP_TOKENS} aplikasi → pesan dengan tautan ke halaman akun`, async ({ api, signedInPage }) => {
    const { page, user } = await signedInPage();
    for (let i = 0; i < MAX_DESKTOP_TOKENS; i++) await api.connectDesktop(user);
    const code = await api.createDeviceCode();
    await page.goto(`/connect?code=${code.userCode}`);
    await page.getByTestId("connect-approve").click();
    await expect(page.getByTestId("connect-result")).toContainText(`Maksimal ${MAX_DESKTOP_TOKENS}`);
    await page.getByTestId("connect-account-link").click();
    await expect(page).toHaveURL(/\/account$/);
  });
});

test.describe("Halaman akun: aplikasi desktop terhubung (/account)", () => {
  test("daftar, cabut dengan konfirmasi inline → token ditolak; tautan unduh aman", async ({ api, signedInPage, expectNoA11yViolationsInBothThemes }) => {
    const { page, user } = await signedInPage();
    const first = await api.connectDesktop(user, "Laptop kantor");
    const second = await api.connectDesktop(user, "PC rumah");

    await page.goto("/");
    await page.getByTestId("current-user").click();
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByTestId("desktop-tokens")).toBeVisible();
    await expect(page.getByTestId(`desktop-token-${first.tokenId}`)).toContainText("Laptop kantor");
    await expect(page.getByTestId(`desktop-token-${second.tokenId}`)).toContainText("PC rumah");
    await expectNoA11yViolationsInBothThemes(page);

    await page.getByTestId(`desktop-token-revoke-${first.tokenId}`).click();
    await page.getByTestId("desktop-token-revoke-confirm").click();
    await expect(page.getByTestId(`desktop-token-${first.tokenId}`)).toHaveCount(0);
    await expect(page.getByTestId(`desktop-token-${second.tokenId}`)).toBeVisible();
    const desktop = await api.anonymous({ authorization: `Bearer ${first.token}` });
    expect((await desktop.get("/api/v1/desktop/feed")).status()).toBe(401);

    const download = page.getByTestId("desktop-download");
    await expect(download).toHaveAttribute("href", "https://github.com/Safeqq/testpulse/releases/latest");
    await expect(download).toHaveAttribute("target", "_blank");
    await expect(download).toHaveAttribute("rel", /noopener/);
    await expect(download).toHaveAttribute("rel", /noreferrer/);
  });

  test("tanpa aplikasi terhubung: keadaan kosong", async ({ signedInPage }) => {
    const { page } = await signedInPage();
    await page.goto("/account");
    await expect(page.getByTestId("desktop-tokens-empty")).toBeVisible();
  });

  test("di 375 px /connect dan /account dengan nama panjang tidak melebar", async ({ api, newContext }) => {
    const user = await api.register();
    await api.connectDesktop(user, "D".repeat(80));
    const code = await api.createDeviceCode("N".repeat(80));
    const context = await newContext(await mobileContextOptions(user));
    const page = await context.newPage();
    await page.goto(`/connect?code=${code.userCode}`);
    await expect(page.getByTestId("connect-client")).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    await page.goto("/account");
    await expect(page.getByTestId("desktop-tokens")).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });
});
