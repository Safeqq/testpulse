# ADR 0008: Aplikasi desktop dengan device login, token hanya-baca, feed kejadian di transaksi penyebabnya, dan Electron yang dikeraskan

- **Status:** Diterima
- **Tanggal:** 2026-12-23

## Konteks

Tahap 6 menambahkan **TestPulse Desktop**: aplikasi kecil di system tray untuk Windows, macOS, dan Linux yang memberi notifikasi saat CI gagal atau pulih, ada test flaky baru, atau laporan crowd masuk. Rinciannya ada di [spec Tahap 6](../superpowers/specs/2026-11-30-testpulse-tahap6-design.md). Untuk pertama kalinya ada klien yang berjalan **di mesin pengguna, di luar browser**, dan menyimpan kredensial jangka panjang.

Batasan yang berlaku:

- Password dan cookie sesi tidak boleh sampai ke aplikasi desktop.
- Production berjalan di paket gratis: API di Render tidur saat idle, dan semua lalu lintas lewat proxy Cloudflare Pages Function.
- Notifikasi tidak boleh hilang atau ganda, juga saat dua CI mengunggah ke branch yang sama bersamaan.
- Data dari server (nama project, judul laporan crowd, `path`) dianggap tidak tepercaya oleh aplikasi desktop, karena sebagian ditulis orang luar.
- Aturan CSP ketat ([ADR 0003](./0003-tailwind-shadcn.md)) juga berlaku untuk renderer Electron.

## Keputusan

### 1. Device login, bukan login di dalam aplikasi

Desktop meminta kode (`POST /devices/codes`), menampilkannya, dan membuka `/connect?code=ABCD-2345` di browser. Pengguna yang sudah masuk di web menyetujui atau menolak kode itu, lalu desktop menukar rahasianya sendiri (`deviceCode`) menjadi token. Polanya RFC 8628 yang disederhanakan.

- Hanya hash SHA-256 dari `deviceCode` dan token yang disimpan. Kode berlaku 10 menit dan sekali pakai.
- Penukaran memakai `SELECT … FOR UPDATE` pada baris kode, sehingga dua permintaan paralel menghasilkan **tepat satu** token (Review Focus 1).
- Batas 10 aplikasi per pengguna dicek di bawah kunci advisory per pengguna dan ikut menghitung kode yang sudah disetujui tetapi belum ditukar.
- Lookup, setujui, dan tolak dibatasi 20 per jam per pengguna untuk menahan tebakan kode.

### 2. Token `tpd_` hanya untuk endpoint desktop

- Token hanya berlaku di `/api/v1/desktop/*` (feed, ringkasan, daftar project, keluar) dan semuanya hanya membaca, kecuali mencabut dirinya sendiri.
- Di semua endpoint lain token itu **diabaikan**, sehingga pembawanya diperlakukan sama dengan anonim (Review Focus 3). Sebaliknya cookie sesi dan token CI tidak berlaku di endpoint desktop. Ini diuji dengan memutar ulang seluruh matriks otorisasi lama memakai token desktop milik pemilik project.
- Di mesin pengguna token dienkripsi dengan `safeStorage` (DPAPI, Keychain, atau libsecret). Bila enkripsi tidak tersedia, token hanya di memori dan layar Masuk mengatakannya.

### 3. Kejadian ditulis di transaksi penyebabnya, dibaca lewat polling dengan cursor

- `notification_events` ditulis di transaksi yang sama dengan run atau laporan crowd-nya. Run yang batal tidak meninggalkan kejadian, dan kejadian tidak pernah hilang karena proses mati di antara dua tulisan.
- Transisi run (`run_failed`, `run_recovered`) dihitung di bawah kunci advisory per (project, branch) yang diambil di awal ingest, sehingga upload paralel tidak menghasilkan dua "gagal" berturut-turut (Review Focus 2). `created_at` run memakai `statement_timestamp()` agar urutannya sama dengan urutan commit.
- **Urutan id = urutan commit.** Id `bigserial` diberikan saat insert, bukan saat commit. Tanpa penjagaan, kejadian ber-id 10 bisa commit setelah desktop membaca id 11, lalu terlewat selamanya. Karena itu kejadian ditulis di bawah satu kunci advisory global, sebagai tulisan terakhir transaksi (urutan kunci: branch → project → kejadian).
- Saat halaman feed tidak penuh, cursor maju ke kejadian terakhir di server, bukan ke kejadian terakhir milik pengguna, dan kejadian sebelum pengguna bergabung disaring. Bergabung ke project atau naik menjadi tester tidak memunculkan riwayat lama.
- Desktop membaca `GET /desktop/feed?cursor=` setiap 60 detik (30 sampai 900). Keanggotaan dan role dicek **saat dibaca**, jadi anggota yang dikeluarkan atau diturunkan menjadi viewer langsung berhenti menerima kejadiannya (Review Focus 4).
- Cursor disimpan di mesin pengguna **setelah** notifikasinya tampil, jadi kejadian selama laptop mati tetap datang saat aplikasi dibuka lagi. Lebih dari tiga kejadian sejenis per project digabung menjadi satu notifikasi.

### 4. Electron dikeraskan dan dianggap berhadapan dengan data berbahaya

- `contextIsolation`, `sandbox`, dan `webSecurity` menyala; `nodeIntegration` mati. Semua izin web ditolak, dan navigasi serta `window.open` diblokir.
- Renderer dimuat dari berkas lokal dengan CSP tanpa `unsafe-inline` dan `unsafe-eval`, dan `connect-src 'none'`: semua panggilan jaringan lewat proses main.
- Preload mengekspos fungsi per kanal, dan proses main memvalidasi setiap pesan dengan Zod serta memeriksa pengirimnya.
- Satu fungsi, `resolveWebUrl`, memutuskan apa yang boleh dibuka di browser: hanya path relatif berawalan satu `/` yang hasilnya berada di origin `baseUrl`. Notifikasi, menu tray, dan IPC semuanya melewatinya (Review Focus 5).

### 5. Mode test dengan perekam, bukan otomasi UI sistem

Notifikasi, tray, dan browser luar tidak bisa diperiksa Playwright secara andal di tiga OS. Dengan `TESTPULSE_DESKTOP_TEST=1` ketiganya diganti perekam di proses main yang dibaca test lewat `electronApp.evaluate()`. Aplikasi terpaket hanya menerimanya bila smoke test juga menyetel `TESTPULSE_DESKTOP_SMOKE=1`. Jendela test dibuka di luar layar tanpa merebut fokus.

### 6. Installer tanpa sertifikat berbayar

Installer dirilis di GitHub Releases dengan `SHA256SUMS`. Tidak ada code signing berbayar, notarization, atau auto-update. Build macOS diberi **tanda tangan ad-hoc** yang gratis: bundel yang sama sekali tidak ditandatangani ditolak Apple Silicon dengan pesan "app is damaged". Karena framework Electron ikut ditandatangani ad-hoc, hardened runtime dimatikan. CI memeriksa tanda tangan itu dengan `codesign --verify`.

## Alternatif yang ditolak

**Untuk aplikasinya:**

1. **Membungkus web di jendela Electron:** cepat dibuat, tetapi tidak memberi apa-apa di atas tab browser dan membawa sesi web penuh ke aplikasi.

**Untuk masuk:**

1. **Email dan password di aplikasi:** password melewati aplikasi yang tidak ditandatangani.
2. **Menempelkan token CI:** token CI bisa menulis hasil test dan terikat project, bukan pengguna.

**Untuk pengiriman kejadian:**

1. **SSE atau WebSocket:** lebih cepat beberapa detik, tetapi koneksi panjang diputus Render yang tidur dan proxy Pages Function, dan tetap butuh cursor untuk menyusul kejadian yang terlewat.
2. **Klien membandingkan ringkasan antar polling:** tanpa tabel baru, tetapi gagal lalu pulih di antara dua polling tidak pernah terlihat.
3. **Job terpisah yang menulis kejadian:** bisa tertinggal atau hilang; transaksi yang sama membuat keduanya tidak mungkin.

## Konsekuensi

**Positif**

- Token yang dicuri dari satu laptop hanya bisa membaca nama project, ringkasan, dan kejadian, dan bisa dicabut dari halaman akun; aplikasi itu berhenti paling lama satu polling kemudian.
- Logika inti desktop (`src/core`) tidak mengimpor Electron, sehingga diuji sebagai unit dengan mutation score 100%.
- Desktop menjadi consumer Pact ketiga, jadi perubahan bentuk feed oleh API langsung menggagalkan CI.

**Negatif dan risiko**

- **Notifikasi terlambat sampai satu interval polling** (60 detik bawaan), dan sampai 15 menit setelah server lama tidak terjangkau karena backoff.
- **Setiap aplikasi yang terhubung membangunkan API** di paket gratis. Untuk beberapa pengguna ini justru mengurangi cold start; untuk banyak pengguna perlu dihitung ulang.
- **Peringatan OS saat pertama dibuka** (SmartScreen di Windows, Gatekeeper di macOS) karena tidak ada sertifikat berbayar; langkahnya ada di README.
- **Tidak ada auto-update:** pengguna memasang versi baru sendiri dari GitHub Releases.
- **Ingest ke branch yang sama kini berurutan**, dan semua transaksi yang menulis kejadian mengantre sebentar di kunci global saat commit. Kunci itu diambil paling akhir, dan run tanpa kejadian tidak mengambilnya; gate k6 menjaga p95 upload.
- **Server yang mati total baru ketahuan setelah sekitar satu menit**, karena batas waktu permintaan (65 detik) harus memberi waktu API bangun dari cold start.
- **Klik notifikasi hanya berfungsi selama aplikasi masih berjalan** (50 notifikasi terakhir). Notifikasi lama di pusat notifikasi OS tidak membuka apa-apa setelah aplikasi ditutup.
- **Transisi run bergantung pada run yang masih tersimpan.** Bila 200 run lain masuk di antara dua run di satu branch, run pembandingnya sudah terhapus retensi, sehingga kejadian bisa berulang atau terlewat.
- Kejadian disimpan 30 hari. Desktop yang mati lebih lama dari itu kehilangan kejadian lama (`gap: true`) tetapi ringkasannya tetap benar.
