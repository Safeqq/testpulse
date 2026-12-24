import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

const BLOCKING_IMPACTS = new Set(["serious", "critical"]);

/**
 * Gagal jika ada pelanggaran aksesibilitas berdampak `serious` atau `critical` pada halaman saat ini.
 * `legacy`: untuk Electron, yang tidak bisa membuka tab bantu yang dipakai axe (hanya berpengaruh pada iframe lintas origin).
 */
export async function expectNoA11yViolations(page: Page, options: { legacy?: boolean } = {}): Promise<void> {
  // Latar dekoratif bergradien (Backdrop, cahaya panel landing) membuat axe menyerah menilai kontras teks di atasnya
  // ("incomplete", bukan pelanggaran). Disembunyikan selama pemeriksaan supaya kontras tetap dinilai terhadap warna latarnya.
  const setBackdrop = (hidden: boolean) =>
    page.evaluate((h) => document.querySelectorAll<HTMLElement>("[data-backdrop]").forEach((el) => (el.hidden = h)), hidden);
  await setBackdrop(true);
  const results = await new AxeBuilder({ page }).setLegacyMode(options.legacy ?? false).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  await setBackdrop(false);
  const blocking = results.violations
    .filter((v) => v.impact && BLOCKING_IMPACTS.has(v.impact))
    .map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => n.target.join(" ")) }));
  expect(blocking, "pelanggaran aksesibilitas serious/critical").toEqual([]);
}

/** Batas atas menunggu transisi; animasi yang tidak kunjung selesai tidak boleh menggantung test. */
const SETTLE_CAP_MS = 1500;

/**
 * Menunggu transisi CSS dan animasi berhingga (mis. `transition-colors` saat tema berganti) selesai. Tanpa ini axe
 * bisa membaca warna di tengah transisi dan melaporkan kontras palsu. Animasi tak berhingga (mis. `animate-spin`)
 * tidak ditunggu, dan seluruh penantian dibatasi `SETTLE_CAP_MS` agar tidak pernah menggantung.
 */
async function settleTransitions(page: Page): Promise<void> {
  await page.evaluate(async (capMs) => {
    // Dua frame agar gaya baru dihitung dan transisi sudah terdaftar di getAnimations().
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const finite = document
      .getAnimations()
      .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity);
    const cap = new Promise<void>((resolve) => setTimeout(resolve, capMs));
    await Promise.race([Promise.allSettled(finite.map((animation) => animation.finished)), cap]);
  }, SETTLE_CAP_MS);
}

/**
 * Menjalankan `expectNoA11yViolations` pada halaman saat ini di tema terang, lalu gelap. Tema diganti lewat emulasi
 * `prefers-color-scheme` (preferensi pengguna tetap "system"); axe baru dijalankan setelah kelas `dark` di `<html>`
 * sesuai. Emulasi diakhiri pada `light`, jadi test yang memanggilnya melanjutkan dengan tema terang.
 */
export async function expectNoA11yViolationsInBothThemes(page: Page): Promise<void> {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const html = page.locator("html");
    if (scheme === "dark") await expect(html).toHaveClass(/(^|\s)dark(\s|$)/);
    else await expect(html).not.toHaveClass(/(^|\s)dark(\s|$)/);
    await settleTransitions(page);
    await expectNoA11yViolations(page);
  }
}
