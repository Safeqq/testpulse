# ADR 0009: Laporan crowd hanya terbaca tim dan pelapornya, juga setelah menjadi bug di project publik

- **Status:** Diterima. Mengubah [ADR 0007](./0007-crowdtesting-visibilitas-privasi-dan-anti-spam.md) bagian 1, 2, dan 4.
- **Tanggal:** 2026-12-26

## Konteks

API laporan crowd sudah tertutup sejak Tahap 5: selain anggota project dan pelapornya, tidak ada yang bisa membuka sebuah laporan. Isinya tetap keluar lewat dua jalur lain:

1. **Bug.** Menerima laporan menyalin isinya (langkah, hasil, lingkungan, link bukti, nama pelapor) ke bug. Di project publik semua bug terbaca siapa saja, jadi laporan yang diterima ikut terbuka, padahal laporan crowd sering memuat celah yang belum diperbaiki.
2. **Judul.** Judul laporan yang diterima tampil bawaan di "Masalah yang sudah diketahui" dan di profil tester, dan pelapor laporan duplikat melihat judul laporan orang lain.

Pemilik produk memutuskan: laporan crowd hanya bisa dibaca pemiliknya; orang lain hanya bisa mencoba aplikasi dan melapor.

## Keputusan

- **Bug yang berasal dari laporan crowd hanya terbaca anggota project** (viewer ke atas). Bagi yang lain, termasuk pelapornya, bug itu tidak ada: tidak muncul di daftar, pencarian, filter, atau daftar label, dan detail serta aktivitasnya dijawab `404 BUG_NOT_FOUND`. Bug lain di project publik tetap publik. Penandanya `bugs.crowd_report_id`, bukan label `crowd` yang bisa diubah siapa pun di tim.
- **Judul laporan tidak publik sampai tim menampilkannya.** Bawaan `hide_from_known_issues` menjadi `true`; di halaman triase tim bisa mencentang "Tampilkan judulnya untuk semua orang". Migrasi 0009 menyembunyikan semua laporan lama, karena dulu tampil akibat bawaan, bukan pilihan tim.
- **Laporan duplikat** menunjukkan nomor laporan asal ke pelapornya. Judulnya hanya ikut bila laporan asal itu miliknya sendiri atau ditampilkan tim (`duplicateOf.title` bisa `null`).
- **Pelapor tetap membaca laporannya sendiri** beserta status, alasan, dan komentar tim.
- **Yang tetap publik:** isi cycle, jumlah peserta dan laporan diterima, poin, dan leaderboard. Semuanya angka atau nama, bukan isi laporan.

## Alternatif yang ditolak

1. **Menghapus "Masalah yang sudah diketahui":** paling ketat, tetapi tim kehilangan cara mencegah laporan dobel, padahal pilihan per laporan sudah ada.
2. **Tidak menyalin isi laporan ke bug:** bug tetap terlihat publik dengan judul saja, dan tim harus membuka dua halaman untuk mengerjakannya.
3. **Menyaring di web:** isi laporan tetap ada di respons API.

## Konsekuensi

- Tester bisa mengirim laporan dobel bila tim tidak menampilkan judul apa pun; alur duplikat di triase menanganinya.
- Nomor bug yang terlihat pengunjung bisa melompat, sehingga mereka tahu ada bug yang tidak ditampilkan, tanpa tahu isinya.
