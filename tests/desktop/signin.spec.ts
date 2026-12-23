import { expect, test, titles, waitConnected } from "../support/desktop.js";

test.describe("Aplikasi desktop: device login", () => {
  test("kode di desktop disetujui dari browser → daftar project tampil", async ({ api, signedInPage, desktop, baseURL }) => {
    const owner = await api.register();
    const project = await api.createProject(owner);
    const d = await desktop();

    await d.window.getByTestId("signin-start").click();
    const code = d.window.getByTestId("signin-code");
    await expect(code).toHaveText(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    const userCode = (await code.textContent()) ?? "";
    // Browser dibuka ke halaman /connect di origin baseUrl (direkam di mode test).
    await expect.poll(async () => (await d.recorded()).opened).toEqual([`${baseURL}/connect?code=${userCode}`]);

    const { page } = await signedInPage(owner);
    await page.goto(`/connect?code=${userCode}`);
    await page.getByTestId("connect-approve").click();
    await expect(page.getByTestId("connect-result")).toContainText("Aplikasi desktop terhubung");

    // Desktop melakukan polling token setiap 5 detik (interval server).
    await expect(d.window.getByTestId(`project-toggle-${project.slug}`)).toBeChecked({ timeout: 20_000 });
    await expect(d.window.getByTestId("connection-status")).toHaveText("Terhubung");
  });

  test("ditolak di browser → desktop menampilkan penolakan dan bisa mencoba lagi", async ({ api, signedInPage, desktop }) => {
    const owner = await api.register();
    const d = await desktop();
    await d.window.getByTestId("signin-start").click();
    const userCode = (await d.window.getByTestId("signin-code").textContent()) ?? "";

    const { page } = await signedInPage(owner);
    await page.goto(`/connect?code=${userCode}`);
    await page.getByTestId("connect-deny").click();
    await expect(page.getByTestId("connect-result")).toContainText("ditolak");

    await expect(d.window.getByTestId("signin-status")).toContainText("ditolak", { timeout: 20_000 });
    await expect(d.window.getByTestId("signin-retry")).toBeVisible();
  });

  test("token dicabut dari halaman akun → desktop kembali ke layar Masuk dengan notifikasi", async ({ api, signedInPage, desktop }) => {
    const owner = await api.register();
    await api.createProject(owner);
    const { token, tokenId } = await api.connectDesktop(owner, "TestPulse Desktop · E2E");
    const d = await desktop({ token });
    await waitConnected(d);

    const { page } = await signedInPage(owner);
    await page.goto("/account");
    await page.getByTestId(`desktop-token-revoke-${tokenId}`).click();
    await page.getByTestId("desktop-token-revoke-confirm").click();
    await expect(page.getByTestId("desktop-tokens-empty")).toBeVisible();

    await expect(d.window.getByTestId("signin-start")).toBeVisible({ timeout: 20_000 });
    expect(await titles(d)).toEqual(["Sesi desktop dicabut"]);
    expect((await d.recorded()).status).toBe("signed_out");
  });
});
