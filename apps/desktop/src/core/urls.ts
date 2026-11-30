/**
 * URL web untuk `path` dari feed atau ringkasan (Review Focus 5). `path` wajib diawali tepat satu `/` (bukan `//` atau
 * `/\`), dan hasilnya harus berada di origin baseUrl; selain itu null, sehingga tidak ada yang dibuka.
 */
export function resolveWebUrl(baseUrl: string, path: string): string | null {
  if (typeof path !== "string" || !/^\/(?![/\\])/.test(path)) return null;
  try {
    const base = new URL(baseUrl);
    const url = new URL(path, base);
    return url.origin === base.origin ? url.href : null;
  } catch {
    return null;
  }
}
