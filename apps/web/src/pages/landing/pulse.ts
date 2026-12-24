/**
 * Skenario dan bentuk denyut untuk monitor di hero landing. Data contoh, bukan data nyata.
 * Satu detak = satu run CI. "Progres" dihitung dalam detak: 12,3 berarti run ke-12 sudah digambar 30%.
 */
export type PulseStatus = "passed" | "flaky" | "failed";

export interface DemoRun {
  number: number;
  status: PulseStatus;
  commit: string;
  passed: number;
  failed: number;
  flaky: number;
  durationMs: number;
}

const FIRST_NUMBER = 1038;

const SCENARIO: ReadonlyArray<Omit<DemoRun, "number">> = [
  { status: "passed", commit: "perbarui halaman checkout", passed: 257, failed: 0, flaky: 0, durationMs: 134_200 },
  { status: "flaky", commit: "tambah filter riwayat", passed: 257, failed: 0, flaky: 2, durationMs: 141_700 },
  { status: "passed", commit: "rapikan query laporan", passed: 257, failed: 0, flaky: 0, durationMs: 129_400 },
  { status: "failed", commit: "ganti gateway pembayaran", passed: 251, failed: 6, flaky: 1, durationMs: 163_900 },
  { status: "passed", commit: "perbaiki timeout pembayaran", passed: 257, failed: 0, flaky: 0, durationMs: 136_800 },
  { status: "passed", commit: "naikkan versi ke 2.4.1", passed: 257, failed: 0, flaky: 0, durationMs: 131_100 },
  { status: "flaky", commit: "undangan kedaluwarsa 7 hari", passed: 257, failed: 0, flaky: 3, durationMs: 148_300 },
  { status: "passed", commit: "tunggu email sebelum cek", passed: 257, failed: 0, flaky: 0, durationMs: 133_600 },
];

/** Letak puncak denyut di dalam satu detak (0..1). Saat garis melewatinya, hasil run dianggap masuk. */
export const PULSE_AT = 0.5;
/** Tanpa animasi: gambar diam pada momen CI pulih. */
export const STATIC_PROGRESS = 13;
/** Dengan animasi: mulai sedikit sebelum run yang gagal, supaya ceritanya terlihat dalam beberapa detik pertama. */
export const MOTION_START = 10.3;

export function runAt(index: number): DemoRun {
  return { number: FIRST_NUMBER + index, ...SCENARIO[index % SCENARIO.length]! };
}

/** Indeks run terakhir yang hasilnya sudah masuk pada progres ini. */
export function landedIndex(progress: number): number {
  return Math.floor(progress + (1 - PULSE_AT)) - 1;
}

/** Notifikasi yang dikirim aplikasi untuk run ini: hanya saat baru gagal atau baru pulih. */
export function alertAt(index: number): "failed" | "recovered" | null {
  const failed = runAt(index).status === "failed";
  const failedBefore = index > 0 && runAt(index - 1).status === "failed";
  if (failed === failedBefore) return null;
  return failed ? "failed" : "recovered";
}

/** [pusat, lebar, tinggi] tiap gundukan Gauss; jumlahnya membentuk satu denyut. */
const WAVES: Record<PulseStatus, ReadonlyArray<readonly [number, number, number]>> = {
  passed: [
    [0.33, 0.03, 0.12],
    [0.465, 0.011, -0.14],
    [PULSE_AT, 0.014, 0.94],
    [0.54, 0.013, -0.3],
    [0.68, 0.042, 0.2],
  ],
  flaky: [
    [0.33, 0.03, 0.1],
    [0.42, 0.013, 0.42],
    [0.46, 0.012, -0.3],
    [PULSE_AT, 0.014, 0.62],
    [0.55, 0.014, -0.42],
    [0.6, 0.014, 0.34],
    [0.74, 0.035, 0.1],
  ],
  failed: [
    [0.36, 0.03, 0.08],
    [0.45, 0.013, 0.5],
    [PULSE_AT, 0.017, -0.96],
    [0.56, 0.014, 0.36],
    [0.62, 0.016, -0.24],
    [0.76, 0.04, -0.08],
  ],
};

function wave(status: PulseStatus, u: number): number {
  let sum = 0;
  for (const [center, width, height] of WAVES[status]) sum += height * Math.exp(-(((u - center) / width) ** 2) / 2);
  return sum;
}

/** Simpangan garis (-1..1, positif ke atas) pada progres tertentu. */
export function signalAt(progress: number): number {
  const index = Math.floor(progress);
  return wave(runAt(index).status, progress - index);
}

/** Path SVG satu detak: x dari 0 sampai `width`, garis dasar di `baseline`, simpangan maksimum `amplitude`. */
export function beatPath(status: PulseStatus, width: number, amplitude: number, baseline: number): string {
  const steps = Math.round(width / 1.5);
  let path = "";
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    path += `${i === 0 ? "M" : "L"}${+(u * width).toFixed(2)} ${+(baseline - wave(status, u) * amplitude).toFixed(2)}`;
  }
  return path;
}
