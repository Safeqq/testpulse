# Test Plan Tahap 6: Aplikasi desktop

Rencana pengujian untuk lingkup tahap 6 (lihat [spec](../superpowers/specs/2026-11-30-testpulse-tahap6-design.md), bagian 3 sampai 12). Strategi umum dan alasan tiap lapisan ada di [TEST_STRATEGY.md](../TEST_STRATEGY.md); keputusan arsitektur di [ADR 0008](../adr/0008-desktop-device-login-feed-kejadian-dan-pengamanan-electron.md).

Singkatan lapisan: **U** unit, **I** integration, **A** API (Playwright request), **C** contract (Pact), **E** E2E web, **D** E2E desktop (Electron), **K** smoke aplikasi terpaket, **V** visual regression, **P** performa (k6), **Z** ZAP, **M** mutation testing, **S** smoke production.

## 1. Lingkup

**Diuji:**

- **Device login**: kode, persetujuan dan penolakan di `/connect`, polling token, kedaluwarsa, sekali pakai, batas percobaan.
- **Token desktop**: hanya berlaku di endpoint desktop, batas 10 per pengguna, daftar dan pencabutan di halaman akun, penyimpanan terenkripsi.
- **Kejadian**: run gagal dan pulih, test flaky baru, laporan crowd; atomik dengan penyebabnya; retensi 30 hari.
- **Feed dan ringkasan**: cursor, halaman, `gap`, saringan keanggotaan dan role.
- **Aplikasi desktop**: polling dan backoff, notifikasi dan agregasi, tray, pengaturan, pengamanan Electron, paket di tiga OS.
- **Performa** (k6 baca dengan 20 token desktop), **ZAP** (`/connect`), dan **smoke production** (`/connect` untuk anonim).

**Tidak diuji (sengaja):** lihat [TEST_STRATEGY.md bagian 6](../TEST_STRATEGY.md#6-sengaja-tidak-diuji-dan-alasannya) dan bagian 14 spec. Tampilan notifikasi dan menu tray milik OS tidak diotomasi; yang diuji adalah isi yang dikirim ke OS.

## 2. Kriteria masuk

- Migrasi 0008 (`device_codes`, `desktop_tokens`, `notification_events`) berjalan di atas data Tahap 5.
- Docker tersedia; `packages/shared` ter-build (schema desktop dan tujuh kode error baru).
- Untuk E2E desktop: `pnpm --filter @testpulse/desktop build` sudah dijalankan dan stack Compose hidup.

## 3. Kriteria keluar

- Lint, typecheck, dan `pnpm audit --audit-level high` bersih, termasuk `apps/desktop`.
- Semua lapisan lulus di CI, termasuk job `desktop` di Windows, macOS, dan Ubuntu serta job `desktop-e2e`.
- Coverage `src/core` >= 80% dan mutation score >= 80% di `apps/api`, `packages/shared`, dan inti `apps/desktop`.
- Gate k6 hijau (p95 baca < 300 ms) dan ZAP 0 High.
- Tidak ada cacat severity tinggi yang terbuka untuk fitur tahap 6.

## 4. Skenario per fitur

### 4.1 Device login dan token

| ID | Skenario | Hasil yang diharapkan | Lapisan | Test |
|---|---|---|---|---|
| DEV-01 | Alur lengkap: minta kode, setujui di web, tukar | Token `tpd_` + 43 karakter; database hanya menyimpan hash | U, I, A, C, E, D | [codes.test.ts](../../apps/api/src/modules/devices/domain/codes.test.ts), [devices.int.test.ts](../../apps/api/test/integration/devices.int.test.ts), [desktop.spec.ts](../../tests/api/desktop.spec.ts), [desktop.pact.test.ts](../../apps/desktop/test/contract/desktop.pact.test.ts), [desktop-connect.spec.ts](../../tests/e2e/desktop-connect.spec.ts), [signin.spec.ts](../../tests/desktop/signin.spec.ts) |
| DEV-02 | Polling sebelum disetujui dan terlalu cepat | `AUTHORIZATION_PENDING`, lalu `SLOW_DOWN` (desktop menambah interval 5 detik) | U, I, C | codes.test.ts, devices.int.test.ts, desktop.pact.test.ts, [device-login.test.ts](../../apps/desktop/src/core/device-login.test.ts) |
| DEV-03 | Ditolak | `ACCESS_DENIED`; desktop menampilkan penolakan dan tombol coba lagi | U, I, C, E, D | codes.test.ts, devices.int.test.ts, desktop.pact.test.ts, desktop-connect.spec.ts, signin.spec.ts |
| DEV-04 | Kedaluwarsa tepat 600 detik, sekali pakai, kode tidak dikenal | `EXPIRED_TOKEN`; lookup 404 | U, I, C | codes.test.ts, devices.int.test.ts, desktop.pact.test.ts |
| DEV-05 | Dua penukaran paralel atas kode yang sama (Review Focus 1) | Tepat satu token | I | devices.int.test.ts |
| DEV-06 | Batas 10 aplikasi dan 20 percobaan kode per jam | `409 DESKTOP_TOKEN_LIMIT` dengan tautan ke halaman akun; `429 RATE_LIMITED` | I, C, E | devices.int.test.ts, [devices.pact.test.ts](../../apps/web/test/contract/devices.pact.test.ts), desktop-connect.spec.ts |
| DEV-07 | Cabut dari halaman akun | Token langsung 401; desktop kembali ke layar Masuk dengan satu notifikasi "Sesi desktop dicabut" | I, C, E, D | devices.int.test.ts, devices.pact.test.ts, desktop-connect.spec.ts, signin.spec.ts |
| DEV-08 | Token desktop di endpoint lama dan kredensial lain di endpoint desktop (Review Focus 3) | `tpd_` milik pemilik project = anonim di seluruh matriks lama; cookie dan token CI 401 di endpoint desktop | U, I, A | [token-auth.test.ts](../../apps/api/src/modules/devices/token-auth.test.ts), [desktop-feed.int.test.ts](../../apps/api/test/integration/desktop-feed.int.test.ts), [authorization-matrix.ts](../../tests/api/authorization-matrix.ts), [authorization.spec.ts](../../tests/api/authorization.spec.ts) |

### 4.2 Kejadian dan feed

| ID | Skenario | Hasil yang diharapkan | Lapisan | Test |
|---|---|---|---|---|
| EVT-01 | Tabel transisi run (spec §5.2) | Kejadian hanya saat status berubah; run pertama yang lulus diam; branch lain tidak berpengaruh | U, I | [events.test.ts](../../apps/api/src/modules/notifications/domain/events.test.ts), [notification-events.int.test.ts](../../apps/api/test/integration/notification-events.int.test.ts) |
| EVT-02 | Upload paralel ke satu branch (Review Focus 2) | Gagal dan pulih selalu berselang-seling, sesuai urutan commit run | I | notification-events.int.test.ts |
| EVT-03 | Test flaky baru | Satu kejadian per run; test yang sama tidak diulang dalam 30 hari; maksimal 5 nama | U, I | events.test.ts, notification-events.int.test.ts |
| EVT-04 | Penulisan kejadian gagal | Run ikut batal | I | notification-events.int.test.ts |
| EVT-06 | Transaksi yang tumpang tindih di dua project | Kejadian yang commit belakangan tetap sampai; tidak ada yang dilompati cursor | I | desktop-feed.int.test.ts |
| EVT-05 | Retensi 30 hari dan cursor lama | Kejadian lama project itu dihapus; `gap: true` | U, I | events.test.ts, notification-events.int.test.ts, desktop-feed.int.test.ts |
| FEED-01 | Tanpa cursor, 150 kejadian, cursor rusak | Tanpa riwayat; 100 lalu 50; `400 fields.cursor` (desktop memulai ulang cursor) | U, I, C | desktop-feed.int.test.ts, desktop.pact.test.ts, [api-client.test.ts](../../apps/desktop/src/main/api-client.test.ts) |
| FEED-02 | Dikeluarkan atau turun menjadi viewer (Review Focus 4) | Kejadian project atau crowd berhenti pada panggilan berikutnya | I | desktop-feed.int.test.ts |
| FEED-04 | Bergabung ke project atau naik menjadi tester | Kejadian lama tidak dikirim sebagai baru | I | desktop-feed.int.test.ts |
| FEED-03 | Ringkasan | Branch default, run terakhir, jumlah flaky, laporan menunggu (`null` untuk viewer) | I, C | desktop-feed.int.test.ts, desktop.pact.test.ts |

### 4.3 Aplikasi desktop

| ID | Skenario | Hasil yang diharapkan | Lapisan | Test |
|---|---|---|---|---|
| DSK-01 | CI gagal lalu pulih di main; gagal di branch lain | "CI gagal", lalu "Kembali hijau"; branch lain tanpa notifikasi | U, D | [notify.test.ts](../../apps/desktop/src/core/notify.test.ts), [notifications.spec.ts](../../tests/desktop/notifications.spec.ts) |
| DSK-02 | Laporan crowd | Admin diberi tahu, viewer tidak | I, D | desktop-feed.int.test.ts, notifications.spec.ts |
| DSK-03 | Lebih dari 3 kejadian sejenis dalam satu polling | Satu notifikasi gabungan ke dashboard project; tepat 3 tetap terpisah | U, D | notify.test.ts, notifications.spec.ts |
| DSK-04 | Aplikasi ditutup lalu dibuka lagi | Kejadian selama mati tetap datang (cursor tersimpan) | D | notifications.spec.ts |
| DSK-13 | Berkas tidak bisa ditulis, balasan terlambat setelah keluar, server belum bangun saat masuk, ganti pengguna atau server, bangun dari tidur | Polling dan masuk tetap jalan dari memori; sesi lama diabaikan; persetujuan tidak hangus; project dipantau ulang; langsung memeriksa | U | [app-controller.test.ts](../../apps/desktop/src/main/app-controller.test.ts), [token-store.test.ts](../../apps/desktop/src/main/token-store.test.ts) |
| DSK-14 | Jenis kejadian baru dari server yang belum dikenal aplikasi terpasang | Dilewati; aplikasi tetap terhubung | U | api-client.test.ts |
| DSK-05 | Jeda notifikasi | Tidak ada notifikasi; ringkasan tray tetap diperbarui | U, D | notify.test.ts, notifications.spec.ts |
| DSK-06 | API mati lalu hidup | "Tidak terhubung", backoff sampai 15 menit, lalu pulih sendiri | U, D | [poller.test.ts](../../apps/desktop/src/core/poller.test.ts), notifications.spec.ts |
| DSK-07 | Tray | Ikon, titik, tooltip, dan label sesuai ringkasan | U, D, K | [tray-state.test.ts](../../apps/desktop/src/core/tray-state.test.ts), notifications.spec.ts, [smoke.spec.ts](../../apps/desktop/test/smoke/smoke.spec.ts) |
| DSK-08 | Pengaturan rusak atau tidak sah | Default dengan peringatan yang menyebut nama field, bukan nilainya; `http` hanya untuk host lokal | U | [settings.test.ts](../../apps/desktop/src/core/settings.test.ts) |
| DSK-09 | URL berbahaya dari feed (Review Focus 5) | URL absolut, `//host`, `/\host`, `javascript:`, dan port lain tidak pernah dibuka | U, D | [urls.test.ts](../../apps/desktop/src/core/urls.test.ts), [ipc.test.ts](../../apps/desktop/src/main/ipc.test.ts), [security.spec.ts](../../tests/desktop/security.spec.ts) |
| DSK-10 | Pengamanan Electron | `webPreferences` sesuai spec, navigasi dan `window.open` diblokir, kanal dan payload IPC asing ditolak | U, D | ipc.test.ts, security.spec.ts |
| DSK-11 | Renderer | Tanpa pelanggaran CSP; axe tanpa temuan serius di dua tema | D | security.spec.ts |
| DSK-12 | Aplikasi terpaket di Windows, macOS, dan Ubuntu | Jendela dan tray muncul, satu polling berhasil, keluar dengan kode 0; tanda tangan ad-hoc macOS sah | K | smoke.spec.ts, [ci.yml](../../.github/workflows/ci.yml) |

### 4.4 Web, performa, keamanan, dan rilis

| ID | Skenario | Hasil yang diharapkan | Lapisan | Test |
|---|---|---|---|---|
| WEB-10 | `/connect` dan `/account` | Anonim masuk lalu kembali dengan kodenya; kode salah; a11y dua tema; 375 px dengan nama panjang | E | desktop-connect.spec.ts |
| WEB-11 | Landing | Hero menyebut notifikasi desktop, kartu "Aplikasi desktop" Tersedia, semua tahap Live | E, V | [landing.spec.ts](../../tests/e2e/landing.spec.ts), [pages.spec.ts](../../tests/visual/pages.spec.ts) |
| PRF-06 | `read` ditambah feed (dengan cursor) dan ringkasan memakai 20 token dari dua pengguna | p95 < 300 ms (terukur lokal 127 ms), semua `checks` lulus; gate dibuktikan bisa gagal (p95 < 5 ms: exit 99) | P | [read.js](../../tests/perf/read.js), [setup.mjs](../../tests/perf/setup.mjs) |
| ZAP-04 | Baseline scan `/connect` | 0 High | Z | ci.yml |
| REL-01 | Tag `desktop-v<versi>` | Tag yang tidak cocok dengan `apps/desktop/package.json` atau tanpa CI hijau ditolak; aplikasi hasil build di-smoke dulu; installer tiga OS dan `SHA256SUMS` di GitHub Release | (CI) | [desktop-release.yml](../../.github/workflows/desktop-release.yml) |
| SMK-05 | Setelah deploy | `/connect` untuk anonim mengarah ke `/login?next=%2Fconnect` | S | [smoke.spec.ts](../../tests/smoke/smoke.spec.ts) |

## 5. Cara menjalankan

Perintah lengkap per lapisan ada di [README](../../README.md#menjalankan-test-per-lapisan). Tambahan untuk Tahap 6:

```bash
pnpm --filter @testpulse/desktop test:unit        # logika inti, klien API, dan IPC
pnpm --filter @testpulse/desktop test:mutation    # StrykerJS pada src/core
pnpm --filter @testpulse/desktop run pack         # aplikasi terpaket di apps/desktop/release ("run" wajib: pnpm pack adalah perintah bawaan)
pnpm --filter @testpulse/desktop test:smoke       # smoke aplikasi terpaket terhadap API tiruan

docker compose up -d --build --wait
pnpm --filter @testpulse/desktop build
BASE_URL=http://localhost:8080 pnpm --filter @testpulse/tests test:desktop   # E2E desktop; satu test menghentikan container api sebentar
```

## 6. Risiko pengujian dan mitigasi

| Risiko | Mitigasi |
|---|---|
| Test "tidak ada notifikasi" lulus hanya karena belum sempat diproses | Setiap test negatif menunggu penanda: kejadian lain yang ber-id lebih besar, atau ringkasan tray yang memuat run itu |
| Mode test menyembunyikan cacat di tray atau notifikasi OS | Perekam menerima objek yang sama dengan yang dikirim ke OS; tampilan OS diperiksa manual setelah memasang installer |
| E2E desktop menghentikan container `api` dan mengganggu test lain | Project Playwright sendiri dengan satu worker, dan job CI sendiri |
| File integration saling mengganggu lewat database bersama | Test yang mengunci tabel penuh diserialkan dengan kunci advisory ([table-locks.ts](../../apps/api/test/integration/table-locks.ts)); jam test device login mulai dari waktu sungguhan |
| Smoke lulus tanpa benar-benar memeriksa polling | Dibuktikan bisa gagal: feed tiruan 503 membuat status tetap "offline" |
