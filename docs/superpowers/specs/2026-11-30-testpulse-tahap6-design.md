# TestPulse — Spec Tahap 6: Aplikasi desktop (companion tray)

- **Tanggal:** 2026-11-30
- **Status:** Draft, menunggu review
- **Prasyarat:** Tahap 5 live (crowdtesting, `0.5.0`).
- **Ruang lingkup:**
  - `apps/desktop` (paket baru: Electron, TypeScript, React di renderer).
  - `apps/api`: modul baru `devices` dan `notifications`, serta perluasan ingest (`results`) dan pengiriman laporan (`crowd`).
  - `apps/web`: halaman `/connect` dan bagian "Aplikasi desktop terhubung" di halaman akun.
  - `packages/shared`: schema baru.
  - `tests/`: semua lapisan, ditambah E2E desktop.
  - `tests/perf`, ZAP, workflow CI dan rilis, dokumentasi, landing.
- **Juga mengikat:** spec Tahap 1 (otorisasi, keamanan, dan persiapan desktop: base URL API yang bisa diatur, lookup sesi yang menerima `Authorization: Bearer`), spec UI 2026-10-26 (tema, CSP, komponen), serta spec Tahap 2–5.

## 1. Konteks & tujuan

Roadmap menjanjikan Tahap 6 sebagai **aplikasi desktop Electron (notifikasi build gagal, tray), diuji Playwright**. Tahap ini membangun **companion kecil di system tray**, bukan pembungkus web app:

1. Pengguna menghubungkan desktop ke akunnya lewat **device login**, seperti `gh auth login`. Password tidak pernah diketik di desktop.
2. Desktop memantau project pilihan dan memunculkan **notifikasi OS** saat:
   - run CI di branch default berubah menjadi gagal atau pulih;
   - ada test flaky baru;
   - ada laporan crowd baru yang menunggu triase.
3. Ikon dan menu tray menampilkan ringkasan per project. Klik membuka halaman terkait di browser.
4. Installer untuk Windows, macOS, dan Linux dirilis di GitHub Releases, **tanpa code signing**.

Nilai portfolio tahap ini ada pada **pengujian aplikasi desktop** (Playwright Electron, tiga OS di CI), **alur otorisasi device**, dan **feed kejadian yang konsisten di bawah konkurensi**.

**Kriteria sukses:**
- **Device login:** pengguna bisa memasang installer dari GitHub Releases, masuk lewat device login, memilih project, lalu menerima notifikasi "CI gagal" dalam satu interval polling setelah upload run yang gagal.
- **Konsistensi kejadian:** setiap kejadian muncul tepat sekali; tidak ada banjir notifikasi lama saat pertama masuk; upload paralel tidak menghasilkan transisi ganda atau hilang.
- **Pencabutan:** token desktop bisa dicabut dari web, dan desktop langsung kembali ke layar masuk.
- **Kualitas:** semua lapisan test hijau, termasuk E2E desktop, smoke tiga OS, mutation ≥ 80% untuk domain baru dan inti desktop.

## 2. Keputusan

| Keputusan | Pilihan | Alasan |
|---|---|---|
| Peran aplikasi | **Companion tray** (notifikasi + ringkasan), bukan pembungkus UI web | Web sudah lengkap dan teruji; desktop fokus pada hal yang hanya bisa dilakukan aplikasi desktop. |
| Distribusi | **Installer di GitHub Releases** untuk Windows (NSIS), macOS (dmg/zip), dan Linux (AppImage); tanpa code signing dan tanpa auto-update | Gratis; cukup untuk dicoba recruiter. Peringatan SmartScreen dan Gatekeeper dijelaskan di README. |
| Autentikasi | **Device login** (pola RFC 8628) yang menghasilkan **token desktop** pribadi, hanya-baca, dan bisa dicabut | Password tidak pernah ada di desktop; token terbatas pada endpoint desktop. |
| Notifikasi | **Run gagal/pulih** (hanya saat status berubah), **test flaky baru**, dan **laporan crowd baru** | Sinyal yang paling ditindaklanjuti; tidak berisik. |
| Pengiriman kejadian | **Feed kejadian di server** (`notification_events` ditulis di transaksi penyebabnya) + **polling dengan cursor** | Tahan terhadap Render yang tidur dan proxy Cloudflare; tidak ada kejadian hilang; deterministik untuk diuji. |

## 3. Device login

Pola RFC 8628, disederhanakan. Semua respons error memakai bentuk `{ error: { code, message } }` yang sudah ada.

### 3.1 Alur

1. **Desktop meminta kode.** `POST /api/v1/devices/codes` dengan `{ clientName }` (di-trim, 1–80 karakter, tanpa karakter kontrol; misalnya "TestPulse Desktop · Windows"). Endpoint ini anonim dan dibatasi rate limit per IP. Respons `201`:
   - `deviceCode`: 32 byte acak base64url, rahasia milik desktop. Hanya hash SHA-256-nya yang disimpan.
   - `userCode`: 8 karakter dari alfabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (tanpa `0 O 1 I`), ditampilkan sebagai `ABCD-2345`. Kode unik di antara kode yang masih aktif.
   - `verificationUrl`: `<APP_ORIGIN>/connect?code=ABCD-2345`.
   - `expiresIn`: 600 detik.
   - `interval`: 5 detik.
2. **Desktop membuka browser** ke `verificationUrl` dan menampilkan `userCode` yang sama.
3. **Web `/connect`** (wajib login; pengunjung anonim diarahkan ke `/login?next=…`) memanggil `GET /api/v1/devices/codes/:userCode`, yang mengembalikan `{ clientName, expiresAt }`. Kode yang tidak ada, kedaluwarsa, atau sudah diputuskan memberi `404 DEVICE_CODE_NOT_FOUND`. Halaman menampilkan:
   - kode dan nama klien;
   - cakupan token: "hanya membaca kejadian dan ringkasan project Anda";
   - peringatan "Hanya setujui kode yang tampil di aplikasi desktop Anda sendiri".
   - Tombol **Hubungkan** memanggil `POST /api/v1/devices/codes/:userCode/approve` → `200 { clientName }`.
   - Tombol **Tolak** memanggil `POST /api/v1/devices/codes/:userCode/deny` → `204`.
   - Keduanya memakai cookie sesi dan pemeriksaan Origin yang sudah ada, dan kode dicocokkan tanpa membedakan huruf besar/kecil maupun tanda hubung.
4. **Desktop melakukan polling.** `POST /api/v1/devices/token` dengan `{ deviceCode }`:

| Keadaan kode | Respons |
|---|---|
| Menunggu persetujuan | `400 AUTHORIZATION_PENDING` |
| Polling lebih cepat dari `interval` | `400 SLOW_DOWN` (desktop menambah interval 5 detik) |
| Ditolak | `400 ACCESS_DENIED` |
| Kedaluwarsa, sudah ditukar, atau tidak dikenal | `400 EXPIRED_TOKEN` |
| Disetujui (pertama kali) | `200 { token, tokenId, user: { id, name } }`; kode langsung berstatus `consumed` |

Dua polling paralel atas kode yang sama setelah disetujui menghasilkan **tepat satu** token; polling lainnya mendapat `EXPIRED_TOKEN`. Penukaran memakai `SELECT … FOR UPDATE` pada baris kode.

### 3.2 Batas dan keamanan

- **Status kode:** `pending → approved | denied`, lalu `approved → consumed`, dan semuanya berakhir pada `expiresAt`. Transisi lain ditolak. Ini fungsi murni di domain yang diuji untuk semua kombinasi.
- **Rate limit:**
  - Pembuatan kode, penukaran, dan lookup/approve/deny memakai plugin rate limit yang sudah ada (per IP, batas production default).
  - Persetujuan juga dibatasi **20 percobaan kode per pengguna per jam** (`429 RATE_LIMITED`), untuk menahan tebakan kode.
- **Kebersihan data:** kode yang lewat 24 jam dihapus saat kode baru dibuat.
- **Peran pengguna:** yang menyetujui menjadi pemilik token. Persetujuan tidak memeriksa project tertentu; cakupan project ditentukan saat feed dibaca (§5).

## 4. Token desktop

- **Format:** `tpd_` + 32 byte acak base64url (43 karakter), berbeda dari token CI `tp_`. Format yang salah ditolak tanpa menyentuh DB. Disimpan sebagai hash SHA-256.
- **Kolom:** `name` (dari `clientName`), `createdAt`, `lastUsedAt` (diperbarui paling sering sekali per menit), `revokedAt`.
- **Batas:** maksimal **10 token aktif per pengguna**; persetujuan kode ke-11 memberi `409 DESKTOP_TOKEN_LIMIT` dengan pesan untuk mencabut token lama di halaman akun.
- **Cakupan:** token hanya berlaku di endpoint `/api/v1/desktop/*` (§6). Di endpoint lain, `Authorization: Bearer tpd_…` **diabaikan** sehingga pembawanya dianggap anonim, sama dengan aturan token CI. Token CI di endpoint desktop juga dianggap anonim (`401`).
- **Pencabutan:**
  - Dari web: `DELETE /api/v1/me/desktop-tokens/:id` → `204`. Token milik pengguna lain atau yang tidak ada memberi `404 DESKTOP_TOKEN_NOT_FOUND`.
  - Dari desktop saat keluar: `DELETE /api/v1/desktop/session` → `204`, yang mencabut token pembawanya sendiri.
- **Daftar:** `GET /api/v1/me/desktop-tokens` → `[{ id, name, createdAt, lastUsedAt }]` (token aktif saja, terbaru dulu), dengan cookie sesi.
- **Token dicabut atau tidak dikenal** di endpoint desktop → `401 UNAUTHENTICATED`.

## 5. Kejadian

### 5.1 Tabel `notification_events`

Kolom:
- `id` bigserial;
- `project_id` (cascade);
- `kind`: `run_failed` · `run_recovered` · `flaky_new` · `crowd_report_submitted`;
- `branch` (nullable);
- `run_id` (nullable, set null);
- `crowd_report_id` (nullable, set null);
- `payload` jsonb kecil (judul atau ringkasan, divalidasi schema shared saat dibaca);
- `created_at`.

Indeks `(project_id, id)` dan `(created_at)`.

**Retensi 30 hari:** kejadian yang lebih tua dihapus untuk project itu setiap kali ada ingest atau laporan crowd baru di project tersebut, mengikuti pola retensi 200 run.

### 5.2 Kapan kejadian ditulis

Semua ditulis **di transaksi yang sama** dengan penyebabnya.

- **Ingest run** (`POST /projects/:slug/runs`):
  - Run dianggap **gagal** bila `failed > 0`. Test flaky yang akhirnya lulus tidak dihitung gagal, sesuai definisi Tahap 2 ([ADR 0004](../../adr/0004-ingest-sinkron-dan-definisi-flaky.md)).
  - Status dibandingkan dengan **run sebelumnya di branch yang sama** (menurut urutan ingest):

  | Sebelumnya | Sekarang | Kejadian |
  |---|---|---|
  | (tidak ada) | gagal | `run_failed` |
  | (tidak ada) | lulus | — |
  | lulus | gagal | `run_failed` |
  | gagal | lulus | `run_recovered` |
  | lulus | lulus | — |
  | gagal | gagal | — |

  - Ingest diserialkan per (project, branch) dengan `pg_advisory_xact_lock` sebelum membaca run sebelumnya, sehingga upload paralel ke branch yang sama menghasilkan rangkaian transisi yang konsisten dengan urutan commit-nya.
  - Bila semua run lama di branch itu sudah dihapus retensi 200 run, status sebelumnya diambil dari kejadian `run_failed`/`run_recovered` terakhir branch itu dalam 30 hari (ditambahkan 2026-12-24).
  - `payload`: `{ runName, failed, total, version }`.
- **`flaky_new`:** test dengan `flakyInRun = true` di run ini yang **tidak punya hasil flaky lain di branch yang sama dalam 30 hari sebelumnya**. Satu kejadian per run, berisi `{ count, names }`, dengan sampai 5 nama dalam format `suite › nama`.
- **Laporan crowd dikirim:** `crowd_report_submitted` dengan `{ number, title, cycleNumber, cycleTitle }`, ditulis di transaksi `submitReport`.

## 6. API desktop

Semua endpoint di bawah memakai `Authorization: Bearer tpd_…`. Respons di-parse schema shared di setiap lapisan test.

### 6.1 `GET /api/v1/desktop/feed?cursor=`

`200 { events, nextCursor, gap }`, maksimal 100 kejadian per halaman, urut `id` naik.

- **Tanpa `cursor`:** `events: []` dan `nextCursor` = cursor "sekarang", sehingga login pertama tidak memunculkan riwayat.
- **Cursor:** opaque, berisi `id` dan waktu kejadian terakhir, memakai pola cursor bertag yang sudah ada. Cursor rusak → `400 VALIDATION_ERROR` (`fields.cursor`).
- **`gap: true`** bila waktu di cursor lebih tua dari 30 hari. Kejadian setelahnya tetap dikirim.
- **Saringan:**
  - Hanya kejadian dari project tempat pengguna **saat ini** menjadi anggota.
  - `crowd_report_submitted` hanya untuk role tester dan admin.
  - Pengguna yang keluar dari project berhenti menerima kejadiannya.
- **Bentuk kejadian:** `{ id, kind, project: { slug, name }, branch, createdAt, path, data }`, dengan `path` berupa path web tujuan:
  - run: `/p/<slug>/runs/<runId>`;
  - flaky: `/p/<slug>/flaky?branch=<branch>`;
  - crowd: `/p/<slug>/crowd-reports/<n>`.
- Tidak ada email di respons mana pun.

### 6.2 `GET /api/v1/desktop/summary`

`200 { projects: [...] }` untuk semua project anggota. Tiap project berisi:
- `{ slug, name, role, branch }`, dengan `branch` = branch default (`main` bila ada, selain itu branch run terbaru, sama dengan aturan dashboard), atau `null` bila belum ada run;
- `lastRun`: `{ id, status: "passed" | "failed", failed, total, createdAt, path }` atau `null`;
- `flakyCount` di branch default;
- `awaitingTriage`: jumlah laporan crowd `submitted` (`null` untuk viewer).

Memakai batas waktu query baca yang sudah ada.

### 6.3 Endpoint lain

- **`GET /api/v1/desktop/projects`** → `[{ slug, name, role }]` untuk layar pilihan project.
- **`DELETE /api/v1/desktop/session`** → `204` (§4).

### 6.4 Kode error baru

`AUTHORIZATION_PENDING`, `SLOW_DOWN`, `ACCESS_DENIED`, `EXPIRED_TOKEN`, `DEVICE_CODE_NOT_FOUND`, `DESKTOP_TOKEN_LIMIT`, `DESKTOP_TOKEN_NOT_FOUND`. `RATE_LIMITED` dan `UNAUTHENTICATED` dipakai ulang.

### 6.5 Matriks otorisasi

| Endpoint | Anonim | Login (cookie) | Token desktop | Token CI |
|---|---|---|---|---|
| `POST /devices/codes`, `POST /devices/token` | 2xx/400 | 2xx/400 | sama dengan anonim | sama dengan anonim |
| `GET /devices/codes/:userCode`, `approve`, `deny` | 401 | 2xx/404 | 401 | 401 |
| `GET/DELETE /me/desktop-tokens` | 401 | 2xx | 401 | 401 |
| `GET /desktop/feed`, `summary`, `projects`, `DELETE /desktop/session` | 401 | **401** (cookie tidak berlaku) | 2xx | 401 |
| Semua endpoint lama | seperti sebelumnya | seperti sebelumnya | **sama dengan anonim** | seperti sebelumnya |

## 7. Model data (migrasi 0008)

- **`device_codes`:** `id`, `device_code_hash` (unik), `user_code`, `client_name`, `status` (CHECK), `user_id` (nullable, set null), `expires_at`, `last_polled_at`, `created_at`. Indeks unik `user_code` untuk kode yang belum berakhir (`WHERE status IN ('pending','approved')`).
- **`desktop_tokens`:** `id`, `user_id` (cascade), `token_hash` (unik), `name`, `created_at`, `last_used_at`, `revoked_at`. Indeks `(user_id) WHERE revoked_at IS NULL`.
- **`notification_events`:** §5.1.

Hanya menambah tabel dan indeks; diuji di atas data Tahap 5.

## 8. Aplikasi desktop

### 8.1 Struktur

`apps/desktop`:
- `src/core/`: logika murni tanpa Electron, diuji unit dan mutation:
  - `poller`: cursor, backoff, dedup `id`, 401, `gap`;
  - `notify`: kejadian → judul dan teks notifikasi, agregasi;
  - `tray-state`: ringkasan → ikon dan menu;
  - `settings`: schema dan default;
  - `urls`: allowlist `openExternal`;
  - `device-login`: penanganan respons polling.
- `src/main/`: perekat Electron (tray, `Notification`, `safeStorage`, IPC, auto-start, single-instance lock). Side effect diinjeksi sebagai dependensi.
- `src/preload/`: API IPC sempit (`contextBridge`). Setiap pesan divalidasi Zod di proses main.
- `src/renderer/`: React + Vite dengan token tema dan komponen gaya web (terang/gelap, mengikuti sistem).

Electron dipin ke versi stabil terbaru saat implementasi; installer dibuat dengan electron-builder.

### 8.2 Perilaku

- **Jendela:** satu jendela "TestPulse Desktop" dengan layar **Masuk** (kode device, status menunggu, kedaluwarsa, ditolak, coba lagi), **Project & notifikasi** (centang project yang dipantau, jenis notifikasi, interval, auto-start, base URL), dan **Tentang** (versi, keluar). Menutup jendela menyembunyikannya ke tray. Hanya satu instance yang berjalan.
- **Tray:**
  - Ikon: abu-abu (belum masuk atau tidak terhubung), hijau (semua project yang dipantau lulus), merah (ada yang gagal), ditambah titik bila ada laporan menunggu triase.
  - Menu: satu baris per project yang dipantau, misalnya "● Toko Demo · main: gagal 3 test · 2 flaky · 1 laporan", yang membuka dashboard project. Lalu "Buka TestPulse", "Pengaturan", "Jeda notifikasi 1 jam" atau "Lanjutkan notifikasi", dan "Keluar".
- **Notifikasi** (bahasa Indonesia):
  - `run_failed`: judul "CI gagal · <project>", isi "<branch>: <failed> test gagal (<runName>)".
  - `run_recovered`: judul "Kembali hijau · <project>", isi "<branch>: semua test lulus".
  - `flaky_new`: judul "Test flaky baru · <project>", isi nama test (maksimal 2, lalu "dan n lainnya").
  - `crowd_report_submitted`: judul "Laporan crowd baru · <project>", isi "CR-n · <judul>".
  - Hanya kejadian run untuk **branch default** project yang dipantau.
  - Dalam satu polling, lebih dari 3 kejadian sejenis di satu project digabung menjadi satu notifikasi.
  - Klik notifikasi membuka `baseUrl + path` di browser.
- **Polling:**
  - Default 60 detik (pengaturan 30–900).
  - Saat galat jaringan atau 5xx: backoff ganda sampai 15 menit, dan tray menampilkan "Tidak terhubung".
  - 401: token dihapus, layar Masuk ditampilkan, dan satu notifikasi "Sesi desktop dicabut".
  - Ringkasan tray diperbarui setiap polling yang berhasil.
- **Pengaturan:** JSON di `userData`, divalidasi saat dibaca (berkas rusak → default, dengan peringatan di log).
  - Default `watchedProjects`: semua project anggota saat pertama masuk.
  - `baseUrl` harus https, kecuali `localhost` dan `127.0.0.1`.
  - Auto-start default mati.
- **Token:** dienkripsi `safeStorage` ke `userData`. Bila `safeStorage.isEncryptionAvailable()` false, token hanya di memori dan layar Masuk menjelaskannya. Token tidak pernah ditulis sebagai teks biasa atau ke log.

### 8.3 Keamanan Electron

- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true`.
- Renderer dimuat dari berkas lokal dengan CSP ketat tanpa `unsafe-inline` dan `unsafe-eval`; renderer tidak memanggil jaringan sendiri (semua lewat main).
- `will-navigate` dan `setWindowOpenHandler` menolak semuanya.
- `shell.openExternal` hanya untuk URL `https:` (atau origin lokal yang dikonfigurasi) dengan origin sama persis dengan `baseUrl`.
- Pesan IPC tanpa schema yang cocok ditolak.

### 8.4 Mode test

Variabel lingkungan `TESTPULSE_DESKTOP_TEST=1` hanya dibaca bila aplikasi tidak terpaket, atau bila disetel eksplisit oleh test smoke. Mode ini:
- mengganti sink notifikasi dan model menu tray dengan perekam yang bisa dibaca lewat `electronApp.evaluate()`;
- membolehkan interval polling 1 detik;
- memakai direktori `userData` sementara.

Tanpa variabel itu, perekam tidak terpasang.

## 9. Web

- **Halaman `/connect`** (§3.1): kode dari `?code=` atau input manual (format `XXXX-XXXX`, tidak peka huruf besar/kecil). Keadaan:
  - kode ditemukan;
  - tidak ditemukan atau kedaluwarsa;
  - berhasil dihubungkan ("Kembali ke aplikasi desktop; jendela ini boleh ditutup");
  - ditolak;
  - batas token tercapai, dengan link ke halaman akun.
- **Halaman akun:** bagian **"Aplikasi desktop terhubung"** (daftar nama, dibuat, terakhir dipakai; tombol **Cabut** dengan konfirmasi inline), dan kartu kecil "Unduh TestPulse Desktop" yang menaut ke GitHub Releases.
- **Landing:** kartu fitur "Aplikasi desktop" (Tersedia), roadmap Tahap 6 Live, hero menyebut notifikasi desktop, dan snapshot jumlah test diperbarui.
- **Testid minimal:** `connect-code`, `connect-client`, `connect-approve`, `connect-deny`, `connect-result`, `connect-code-input`, `desktop-tokens`, `desktop-token-<id>`, `desktop-token-revoke-<id>`, `desktop-download`.

## 10. Testing

| Lapisan | Cakupan |
|---|---|
| **Unit** (Vitest; coverage domain ≥ 80%) | **API:** format dan alfabet `userCode`, mesin status kode device (semua kombinasi, termasuk kedaluwarsa tepat di batas), aturan transisi run (tabel §5.2), aturan `flaky_new` (batas 30 hari tepat), cursor feed. **Desktop `core`:** poller (backoff ganda dan batasnya, reset setelah sukses, dedup, 401, `gap`), notifikasi (teks, agregasi > 3, saringan branch default dan jenis), status tray, pengaturan (default, berkas rusak, https), allowlist URL (origin beda, skema `file:`/`javascript:`, port beda), penanganan respons device login. |
| **Mutation** (StrykerJS, ≥ 80%) | Domain `devices` dan `notifications` otomatis ikut glob API; konfigurasi baru untuk `apps/desktop/src/core/**`. |
| **Integration** (Testcontainers) | Device flow: buat, lookup, setujui, tolak, tukar; `SLOW_DOWN`; kedaluwarsa; sekali pakai; dua penukaran paralel → satu token; batas 10 token; batas percobaan per pengguna. Token: dicabut → 401; diabaikan di endpoint lama; `lastUsedAt` per menit. Kejadian: semua baris tabel §5.2; upload paralel ke branch yang sama dan berbeda; `flaky_new`; laporan crowd; retensi 30 hari. Feed: tanpa cursor, cursor rusak, halaman 100, `gap`, saringan keanggotaan dan role, keluar project, tanpa email. Summary: branch default, project tanpa run, viewer. Migrasi 0008 di atas data Tahap 5. |
| **API** (Playwright) | Matriks §6.5 dibangkitkan dari data, dengan aktor baru **token desktop**; Bearer `tpd_` di semua endpoint lama = anonim; semua respons di-parse schema shared. |
| **Contract** (Pact) | **Desktop sebagai consumer ketiga**: semua endpoint `devices/*` (termasuk `AUTHORIZATION_PENDING`, `SLOW_DOWN`, `ACCESS_DENIED`, `EXPIRED_TOKEN`) dan `desktop/*`. Web: lookup, approve, deny (`DEVICE_CODE_NOT_FOUND`, `DESKTOP_TOKEN_LIMIT`), daftar dan cabut token. State provider deterministik. |
| **E2E web** (3 browser, gate CSP) | `/connect`: setujui, tolak, kode salah atau kedaluwarsa, anonim diarahkan ke login lalu kembali, batas token; halaman akun: daftar dan cabut; a11y dua tema; 375 px. |
| **E2E desktop** (Playwright `_electron`, Ubuntu, stack Docker) | Device login (konteks browser kedua menyetujui kode); pilih project; upload run gagal lewat API → notifikasi "CI gagal", lalu run lulus → "Kembali hijau"; tidak ada notifikasi untuk branch lain; laporan crowd → notifikasi untuk admin, tidak ada untuk viewer; agregasi; jeda notifikasi; cabut token dari web → layar Masuk; API tidak terjangkau → "Tidak terhubung", lalu pulih; klik notifikasi membuka URL yang benar (lewat `openExternal` yang direkam); a11y renderer dua tema; tidak ada pelanggaran CSP di renderer; pengamanan Electron (§8.3) diperiksa dari proses main. |
| **Smoke desktop** (Windows, macOS, Ubuntu) | Aplikasi terpaket dijalankan terhadap API tiruan kecil (Node, data tetap): jendela terbuka, tray dibuat, satu polling berhasil, tanpa error di log, keluar bersih. |
| **Performa** (k6) | Skenario baca ditambah `desktop/feed` (dengan cursor) dan `desktop/summary` memakai 20 token; gate tetap p95 < 300 ms. |
| **Keamanan** | ZAP baseline ditambah `/connect`; audit dependensi mencakup `apps/desktop`. |
| **Smoke production** | `/connect` untuk anonim mengarah ke `/login?next=%2Fconnect`. |

**Review Focus** (tidak boleh lolos):
1. Penukaran kode device yang sama oleh dua permintaan paralel tidak boleh menghasilkan dua token.
2. Upload run paralel ke branch yang sama tidak boleh menghasilkan dua `run_failed` berturut-turut tanpa `run_recovered` di antaranya.
3. Token desktop tidak boleh membuka data di endpoint lama, termasuk endpoint baca project publik (tetap seperti anonim, tidak lebih).
4. Pengguna yang dikeluarkan dari project atau turun menjadi viewer tidak boleh lagi menerima kejadian crowd project itu.
5. Klik notifikasi atau menu tray tidak boleh membuka URL di luar origin `baseUrl`, walau `path` dari feed berisi URL absolut atau `//host`.

## 11. CI dan rilis

- **`ci.yml`:** job baru `desktop` dengan matriks `ubuntu-latest`, `windows-latest`, `macos-latest`:
  - lint, typecheck, unit `apps/desktop`;
  - `electron-builder --dir`;
  - smoke desktop.
  - Di Ubuntu juga E2E desktop terhadap stack Docker dengan `xvfb-run`, setelah `stack-tests`.
  - Hasil masuk laporan Allure.
- **`desktop-release.yml`:** berjalan pada tag `desktop-v*`:
  - memastikan versi `apps/desktop/package.json` sama dengan tag;
  - membangun installer di tiga OS;
  - menghitung `SHA256SUMS`;
  - membuat GitHub Release berisi semua berkas.
  - Tidak ada rahasia selain `GITHUB_TOKEN`.
- **Versi:** `package.json` root `0.6.0`; `apps/desktop` `0.6.0`; tag rilis pertama `desktop-v0.6.0` dibuat pemilik repo setelah CI hijau.

## 12. Dogfooding

Pemilik repo memasang installer dari GitHub Releases, masuk lewat device login ke production, dan memantau project `testpulse`. Setiap deploy yang mengunggah JUnit (Langkah 12 deploy.md) memunculkan notifikasi bila statusnya berubah. Tidak ada skrip seed.

## 13. Dokumentasi

- `docs/test-plans/tahap-6.md`.
- ADR `0008-desktop-device-login-feed-kejadian-dan-pengamanan-electron.md`: device flow dan cakupan token, feed kejadian di transaksi penyebabnya, polling vs SSE, pengamanan Electron, dan mode test.
- `docs/TEST_STRATEGY.md`:
  - lapisan E2E desktop dan smoke tiga OS;
  - risiko baru (token di mesin pengguna, kejadian ganda atau hilang, URL berbahaya dari feed);
  - snapshot jumlah test.
- README: fitur Tahap 6, screenshot jendela desktop dan notifikasi (diambil manual di satu OS dan dicatat begitu), link unduhan, cara membuka aplikasi tanpa signing di Windows dan macOS, roadmap Tahap 6 ✅.
- `docs/deploy.md`: langkah membuat tag rilis desktop.

## 14. Tidak termasuk

- Code signing, notarization, dan auto-update.
- Mengedit data dari desktop (triase, ubah bug); desktop hanya membaca.
- Push instan (SSE/WebSocket) dan notifikasi email.
- Notifikasi regresi versi dan bug yang di-assign.
- Jendela UI penuh TestPulse di dalam Electron.
- Aplikasi mobile.
- Visual regression jendela desktop (render berbeda per OS; dicakup E2E dan a11y).
- Notifikasi OS sungguhan dan klik ikon tray OS (dicakup lewat sink yang diinjeksi).

## 15. Definisi selesai

- **Device login dan token:** desktop bisa dihubungkan ke akun lewat device login dan diputus dari web; token desktop tidak membuka apa pun di luar endpoint desktop.
- **Notifikasi:** run gagal/pulih di branch default, test flaky baru, dan laporan crowd baru memunculkan notifikasi tepat sekali, tanpa banjir saat pertama masuk; tray menampilkan ringkasan yang benar.
- **Rilis:** installer Windows, macOS, dan Linux tersedia di GitHub Release `desktop-v0.6.0` beserta `SHA256SUMS`.
- **Kualitas:** semua lapisan hijau di CI, termasuk E2E desktop, smoke tiga OS, visual web, k6, ZAP, dan mutation ≥ 80%.
- **Dokumen:** diperbarui.
