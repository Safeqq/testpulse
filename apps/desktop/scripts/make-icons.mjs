// Membuat ikon tray (16 px dan @2x) dan ikon aplikasi (512 px) sebagai PNG, tanpa dependensi.
// Jalankan ulang bila warna berubah: `node scripts/make-icons.mjs`.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y += 1) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x += 1) {
      const [r, g, b, a] = pixel(x + 0.5, y + 0.5);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
      raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
// Cakupan anti-alias sederhana: 1 di dalam lingkaran, 0 di luar, transisi 1 px.
const cover = (d, r) => Math.max(0, Math.min(1, r - d + 0.5));

function trayIcon(size, color, badge) {
  const c = hex(color);
  const dot = hex("#f38020");
  const ring = hex("#ffffff");
  const center = size / 2;
  const radius = size * 0.4;
  const bx = size * 0.78;
  const by = size * 0.22;
  const br = size * 0.2;
  return png(size, (x, y) => {
    if (badge) {
      const db = Math.hypot(x - bx, y - by);
      const inDot = cover(db, br);
      const inRing = cover(db, br + size * 0.07);
      if (inDot > 0) return [...dot, Math.round(255 * inDot)];
      if (inRing > 0) return [...ring, Math.round(255 * inRing)];
    }
    const a = cover(Math.hypot(x - center, y - center), radius);
    return [...c, Math.round(255 * a)];
  });
}

function appIcon(size) {
  const bg = hex("#f38020");
  const fg = hex("#1d1f20");
  const center = size / 2;
  // Garis "denyut" sederhana di atas lingkaran oranye.
  const pulse = [
    [0.22, 0.52],
    [0.4, 0.52],
    [0.47, 0.34],
    [0.56, 0.7],
    [0.63, 0.52],
    [0.78, 0.52],
  ].map(([px, py]) => [px * size, py * size]);
  const width = size * 0.045;
  const distToSegment = (x, y, [ax, ay], [bx, by]) => {
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
    return Math.hypot(x - (ax + t * (bx - ax)), y - (ay + t * (by - ay)));
  };
  return png(size, (x, y) => {
    const inCircle = cover(Math.hypot(x - center, y - center), size * 0.46);
    if (inCircle === 0) return [0, 0, 0, 0];
    let d = Infinity;
    for (let i = 0; i < pulse.length - 1; i += 1) d = Math.min(d, distToSegment(x, y, pulse[i], pulse[i + 1]));
    const line = cover(d, width);
    const mix = (a, b) => Math.round(a * (1 - line) + b * line);
    return [mix(bg[0], fg[0]), mix(bg[1], fg[1]), mix(bg[2], fg[2]), Math.round(255 * inCircle)];
  });
}

mkdirSync(join(root, "resources"), { recursive: true });
mkdirSync(join(root, "build"), { recursive: true });
const COLORS = { grey: "#8a939c", green: "#15803d", red: "#c4122f" };
for (const [name, color] of Object.entries(COLORS)) {
  for (const badge of [false, true]) {
    const base = `tray-${name}${badge ? "-badge" : ""}`;
    writeFileSync(join(root, "resources", `${base}.png`), trayIcon(16, color, badge));
    writeFileSync(join(root, "resources", `${base}@2x.png`), trayIcon(32, color, badge));
  }
}
writeFileSync(join(root, "build", "icon.png"), appIcon(512));
console.log("ikon dibuat");
