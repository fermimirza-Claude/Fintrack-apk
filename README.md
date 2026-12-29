# FinTrack — Pencatat Keuangan Pribadi (Android)

Aplikasi pencatatan pemasukan & pengeluaran **offline** untuk Android: React Native + Expo (SDK 54) + TypeScript, database lokal **SQLite**. Bahasa Indonesia, format `Rp1.250.000`, tanggal `23 Okt 2026`, zona waktu Asia/Jakarta, tema terang/gelap.

---

## 1. Cara mendapatkan file APK

APK tidak bisa dikompilasi di lingkungan tempat proyek ini dibuat (akses ke Android SDK, Google Maven, dan npm diblokir). Pilih salah satu cara di bawah — semuanya memakai proyek ini apa adanya.

### Opsi A — GitHub Actions (paling mudah, tanpa install apa pun)
1. Buat repository baru di github.com (boleh private).
2. Unggah seluruh isi folder `fintrack` (termasuk folder tersembunyi `.github`). Di browser: **Add file → Upload files**, seret semua file/folder.
3. Buka tab **Actions** → workflow **Build APK** → **Run workflow** (berjalan otomatis setiap push ke `main`).
4. Tunggu ±15–25 menit. Buka run yang selesai → bagian **Artifacts** → unduh **FinTrack-apk** (zip berisi `app-release.apk`).
5. Pindahkan APK ke HP → buka → izinkan "Instal dari sumber tidak dikenal".

Workflow ini juga menjalankan seluruh test otomatis sebelum build; build gagal bila ada test yang gagal.

### Opsi B — Expo EAS Build (cloud Expo, akun gratis)
```bash
npm install
npx expo install --fix          # menyelaraskan versi modul dengan Expo SDK
npm install -g eas-cli
eas login
eas build -p android --profile preview   # menghasilkan .apk (lihat eas.json)
```
Setelah selesai, EAS memberi tautan unduh APK + QR code untuk langsung dipasang di HP.

### Opsi C — Lokal dengan Android Studio
Butuh Node 20+, JDK 17, Android SDK (via Android Studio).
```bash
npm install
npx expo install --fix
npx expo prebuild -p android
cd android && ./gradlew assembleRelease
# APK: android/app/build/outputs/apk/release/app-release.apk
```
Catatan: build release memakai keystore debug bawaan template Expo — cukup untuk pemakaian pribadi/sideload. Untuk Play Store, buat keystore sendiri dan gunakan profil `production` (AAB).

### Menjalankan untuk pengembangan
```bash
npm install && npx expo install --fix
npx expo run:android      # perangkat/emulator terhubung via USB/ADB
```

---

## 2. Fitur

| Area | Status |
|---|---|
| Dashboard: total saldo, pemasukan, pengeluaran, arus kas bersih + % perubahan vs periode yang sama bulan lalu | ✅ |
| Grafik pemasukan vs pengeluaran (mingguan/bulanan/tahunan), tooltip ketuk, periode tertinggi | ✅ |
| Donut pengeluaran per kategori, ketuk → daftar transaksinya | ✅ |
| Indikator kesehatan: tingkat tabungan, rasio pengeluaran, realisasi anggaran, hari bertransaksi, tren saldo, estimasi saldo akhir bulan (definisi bisa diketuk) | ✅ |
| Insight otomatis berbasis aturan (tanpa API berbayar), fakta vs **proyeksi** dibedakan, tanpa persentase palsu | ✅ |
| Transaksi: pemasukan/pengeluaran/transfer, kategori + subkategori, akun, tanggal & waktu, metode bayar, catatan, tag, foto struk | ✅ |
| Edit, hapus (konfirmasi), duplikat; cari kata kunci; filter periode/kategori/akun/jenis/nominal; urut terbaru/terlama/terbesar | ✅ |
| Multi-akun (tunai, bank, e-wallet, kartu kredit, tabungan, lainnya), saldo awal, aktif/nonaktif | ✅ |
| Transfer atomik, tidak dihitung pemasukan/pengeluaran; biaya transfer = pengeluaran terpisah | ✅ |
| Kartu kredit: saldo negatif (utang); belanja = pengeluaran; bayar tagihan = transfer (tanpa hitung ganda) | ✅ |
| Anggaran bulanan per kategori, progress, status aman / mendekati (≥80%) / melebihi (≥100%), salin dari bulan lalu | ✅ |
| Laporan: 8 pilihan periode + rentang khusus, arus kas, tren, per kategori/akun/metode, rata-rata harian & bulanan, kenaikan terbesar, transaksi terbesar, tren saldo | ✅ |
| Kalender transaksi dengan indikator masuk/keluar/transfer | ✅ |
| Transaksi berulang (harian/mingguan/bulanan/tahunan, interval, tanggal akhir), otomatis atau konfirmasi manual, anti-dobel, pengingat notifikasi lokal | ✅ |
| **Catat otomatis dari notifikasi** bank/e-wallet pilihan (QRIS, transfer, top up, tarik tunai), daftar "Perlu dicek", anti-dobel, kategori belajar dari koreksi | ✅ |
| Ekspor CSV (rentang tanggal), laporan PDF, backup JSON, restore (ganti/gabung) dengan ringkasan & konfirmasi | ✅ |
| Impor CSV: pemetaan kolom otomatis+manual, validasi per baris, deteksi duplikasi, ringkasan sebelum impor | ✅ |
| PIN (hash SHA-256 bergaram berulang, kunci 30 detik setelah 5x salah) + biometrik; kunci ulang setelah 30 detik di latar belakang | ✅ |
| Profil, tema sistem/terang/gelap, format tanggal, kelola akun & kategori (arsip bila sudah dipakai) | ✅ |
| Data contoh (demo) bertanda khusus & bisa dihapus sekali ketuk; hapus seluruh data dengan konfirmasi berlapis (ketik HAPUS) | ✅ |

### Catat otomatis dari notifikasi
1. **Pengaturan → Catat otomatis dari notifikasi** → aktifkan → **Beri izin** → nyalakan FinTrack.
   Bila tombolnya abu-abu (Android 13+, APK di luar Play Store): Info aplikasi → menu titik tiga → **Izinkan setelan terbatas**, lalu ulangi.
2. **Tambah** aplikasi bank/e-wallet dan pilih akun FinTrack-nya.
3. Pastikan notifikasi transaksi di aplikasi bank/e-wallet itu menyala.

Notifikasi ditangkap di latar belakang dan masuk ke catatan saat FinTrack dibuka. Yang jelas langsung dicatat (tag `otomatis`); yang meragukan menunggu di **Perlu dicek**; promo, tagihan, uang masuk, dan transaksi gagal diabaikan.
Aplikasi belajar dari Anda: setuju sekali atau abaikan dua kali pada format yang belum jelas, dan notifikasi serupa berikutnya diperlakukan sama. Nama, kategori, dan tujuan (mis. rekening sendiri) yang Anda koreksi dipakai lagi untuk merchant/penerima itu.
Semua diproses di HP. Kode OTP dan notifikasi tanpa nominal dibuang sebelum disimpan; nomor rekening dan saldo disamarkan; teks notifikasi tidak ikut backup dan dihapus setelah 30 hari (kecuali yang masih perlu dicek).
Kode: `modules/notif-listener` (service Android), `src/domain/notifParser.ts` (pembaca teks), `src/services/notifCapture.ts`.

### Catat cepat
Di Dashboard ketik "kopi 25rb" (atau pakai mikrofon di keyboard), cek pratinjaunya, lalu **Catat**. Bisa beberapa sekaligus: "bensin 100rb bca, parkir 2rb". Mengenali akun, tanggal ("kemarin", "tgl 20"), pemasukan ("gaji 5jt"), dan transfer ("top up gopay 100rb dari bca"). Sepenuhnya offline. Kode: `src/domain/quickEntry.ts`, `src/services/quickEntry.ts`.

### Perkenalan, privasi, dan rekap (1.6.0)
- **Perkenalan** untuk pengguna baru: saldo dan tanggal gajian, lalu pilih aplikasi bank dan beri izin. Bisa dilewati, dicoba dengan data contoh, atau langsung memulihkan backup. Pengguna lama tidak melihatnya.
- **Kebijakan privasi** ada di Pengaturan dan di [PRIVASI.md](PRIVASI.md); isinya dijaga sama oleh test.
- **Rekap bulanan** (Laporan): gambar 1080×1920 untuk dibagikan. Nominal mati secara bawaan; nama orang, transfer, dan utang tidak ditampilkan. Pembanding dengan bulan lalu hanya muncul bila bulan itu tercatat lengkap.

### Tanya tujuan transfer (1.5.0)
- Setelah notifikasi transfer keluar terbaca, muncul notifikasi "Transfer Rp150.000 ke Istri, untuk apa?" dengan kolom jawaban dan dua jawaban tersering. "sayur" menjadi transaksi "Sayur (Istri)" di kategori yang sesuai.
- Tidak dijawab pun transfernya tetap tercatat. Pertanyaan yang belum dijawab dalam 3 hari terakhir muncul di Dashboard.
- **Penerima transfer** (Catat otomatis): beri nama panggilan, lihat total bulan ini, atau matikan pertanyaan untuk orang itu. Transfer ke rekening sendiri tidak ditanyakan. Nominal disembunyikan bila PIN aktif.

### Backup otomatis, aman dibelanjakan, gajian, utang, target, struk (1.4.0)
- **Backup otomatis** (Pengaturan → Backup): pilih folder sekali; sekali sehari saat FinTrack dibuka, file JSON lengkap ditulis, dibaca ulang untuk dicek, dan 14 hari terakhir disimpan. Folder itu masih di HP, jadi Dashboard mengingatkan untuk mengirim salinan ke luar HP tiap 14 hari. File tidak dikunci sandi.
- **Aman dibelanjakan hari ini** = (uang di dompet, bank, e-wallet − tagihan kartu − tagihan dan transfer terjadwal sampai akhir periode − yang sudah dan perlu disisihkan untuk target) ÷ sisa hari, dibulatkan ke bawah ke ribuan, dikurangi belanja hari ini. Akun jenis Tabungan dan pemasukan yang belum masuk tidak dihitung. Bisa diberi batas belanja bulanan. Juga tampil di panel notifikasi (tidak bila PIN aktif).
- **Awal bulan keuangan** (Pengaturan, tanggal 1–28): Dashboard, Anggaran, dan Laporan mengikuti tanggal gajian. Mulai tanggal 25: "Oktober" = 25 Sep – 24 Okt.
- **Utang & patungan**: catat dari menu, Catat cepat, atau suara ("Budi pinjam 200 ribu", "Budi bayar utang 50 ribu", "makan 300 ribu patungan sama Budi dan Ani"). Pinjaman adalah transfer ke akun tersembunyi `acc_debts`, jadi bukan pengeluaran, dan pembayaran kembali bukan pemasukan.
- **Target tabungan**: progres dari uang yang disisihkan atau dari saldo akun khusus, plus jumlah per bulan bila ada tanggal target.
- **Foto struk**: total, nama toko, dan tanggal diisi otomatis bila terbaca, dan hanya kolom yang masih kosong. Dibaca di HP dengan ML Kit (Google); foto tidak diunggah, tetapi ML Kit dapat mengirim data pemakaian teknis ke Google.

### Catat pakai suara (1.3.0)
- Tiga pintu: tombol **Bicara** di panel notifikasi, **widget mikrofon** di layar utama, dan tombol mikrofon di Dashboard.
- Satu kalimat boleh berisi beberapa belanja: "kopi dua puluh lima ribu terus parkir dua ribu sama makan siang tiga puluh lima ribu" menjadi tiga catatan.
- Hasil dikte ditampilkan dulu. Tidak ada yang tersimpan sebelum tombol **Catat** ditekan, dan masih bisa dibatalkan.
- Suara diubah menjadi teks oleh layanan suara HP (biasanya Google). FinTrack hanya menerima teksnya dan tidak meminta izin mikrofon. Layanan itu bisa membutuhkan internet.

### Bantu mencatat (1.2.0)
- **Catat dari panel notifikasi** (Pengaturan → Bantu mencatat): notifikasi tetap dengan kolom balasan. Tulis "kopi 25rb", kirim; catatan masuk dengan jam saat ditulis ketika FinTrack dibuka. Ada tombol Batalkan.
- **Favorit**: pembelian yang Anda catat sendiri minimal dua kali dalam 90 hari muncul sebagai tombol di Dashboard. Tekan lama untuk menyembunyikan.
- **Cocokkan saldo** (Akun): isi saldo sebenarnya, selisihnya dicatat sebagai transaksi bertag `penyesuaian`.
- **Ringkasan malam** sekitar jam 21.00 WIB. Nominal disembunyikan bila PIN aktif.

### Keterbatasan yang diketahui
- Pembaca notifikasi diuji dengan contoh teks buatan dan contoh dari proyek terbuka, belum dengan notifikasi asli tiap bank. Gunakan **Coba baca teks** untuk memeriksa format bank Anda.
- APK belum diuji langsung di perangkat Android fisik (lihat bagian Testing).
- Foto struk **tidak** ikut dalam backup JSON (hanya data). PIN sengaja tidak ikut backup.
- Tidak ada sinkronisasi antarperangkat; data hanya di HP ini. Pindah HP = backup → restore.
- Mata uang hanya IDR (sesuai brief). Transaksi bertanggal masa depan tidak diizinkan; gunakan transaksi berulang untuk jadwal.
- Jika lupa PIN, satu-satunya jalan adalah menghapus data aplikasi dari pengaturan Android (lalu restore dari backup).

---

## 3. Arsitektur

```
App.tsx                     bootstrap (migrasi DB, seed, transaksi berulang jatuh tempo), navigasi, kunci PIN
src/domain/                 logika murni tanpa UI/DB: uang, tanggal WIB, periode, analitik, insight, jadwal berulang
src/db/                     antarmuka Db, migrasi skema (PRAGMA user_version), Repo (semua SQL), adapter expo-sqlite
src/services/               dashboard/laporan, CSV, backup, PDF, notifikasi, keamanan PIN, data contoh, file
src/state/AppContext.tsx    repo, tema, pengaturan, `dataVersion` → semua layar memuat ulang setelah data berubah
src/ui/                     tema, komponen reusable, grafik SVG (bar, garis, donut)
src/screens/                layar-layar aplikasi
tests/                      test otomatis (SQLite Node) + smoke test browser
```

**Model data** (SQLite, uang = INTEGER rupiah):
`accounts`, `categories` (subkategori via `parent_id`), `transactions`, `budgets` (unik per bulan+kategori), `recurring_transactions`, `app_settings`, `notif_sources`, `notif_captures`.
- Saldo akun **tidak disimpan** — selalu dihitung: saldo awal + pemasukan − pengeluaran − transfer keluar + transfer masuk. Edit/hapus transaksi tidak mungkin meninggalkan saldo basi.
- Transfer = 1 baris `type='transfer'`; biaya transfer = baris `expense` terpisah yang tertaut (`linked_tx_id`) dan ikut terhapus.
- Transaksi berulang: indeks unik `(recurring_id, recurring_date)` + `next_date` dimajukan dalam transaksi SQL yang sama → tidak pernah tercatat dobel.
- Semua operasi multi-langkah memakai transaksi SQL (BEGIN/COMMIT/ROLLBACK).

**Rumus utama**
- Arus kas bersih = pemasukan − pengeluaran (transfer dikecualikan).
- Tingkat tabungan = (pemasukan − pengeluaran) ÷ pemasukan × 100%, hanya bila pemasukan > 0.
- % perubahan = (sekarang − sebelumnya) ÷ |sebelumnya|; bila sebelumnya 0 → "Belum ada pembanding".
- Periode yang masih berjalan dibandingkan dengan jumlah hari yang sama di periode sebelumnya (mis. 1–23 Okt vs 1–23 Sep).
- Estimasi saldo akhir bulan (proyeksi) = saldo sekarang − rata-rata pengeluaran harian × sisa hari ± transaksi berulang terjadwal; muncul setelah ≥7 hari & ≥3 pengeluaran.

---

## 4. Testing

```bash
npm test            # 43 test logika & database pada SQLite sungguhan (Node ≥ 22.5)
```

Hasil v1.6.0: **64/64 lulus**, mencakup skenario brief:

| # | Skenario | Hasil |
|---|---|---|
| 1 | Pemasukan menambah saldo | ✅ |
| 2 | Pengeluaran mengurangi saldo | ✅ |
| 3 | Transfer: total aset tetap; biaya transfer dihitung pengeluaran; transfer atomik (rollback bila gagal); kartu kredit tanpa hitung ganda | ✅ |
| 4 | Edit transaksi (nominal, akun, jenis, biaya transfer) → semua perhitungan ulang | ✅ |
| 5 | Hapus transaksi / transfer + biayanya → saldo & laporan pulih | ✅ |
| 6 | Filter tanggal, kategori (termasuk subkategori), akun, jenis, nominal, pencarian, urutan | ✅ |
| 7 | Anggaran diperbarui setelah edit/hapus; ambang 80%/100%; salin bulan lalu tanpa duplikasi | ✅ |
| 8 | Data tetap ada setelah database ditutup & dibuka ulang (file SQLite) | ✅ |
| 9 | Backup → restore (ganti & gabung) tanpa relasi yatim; ekspor CSV → impor dengan deteksi duplikasi | ✅ |
| 10 | Tanpa transaksi, nominal 0/negatif/desimal, tanggal/waktu tidak valid → tanpa NaN, tanpa % palsu | ✅ |
| 11 | Angka dashboard = hitung ulang mandiri dari baris database (tidak ada hardcode) | ✅ |
| 12 | Layout tidak terpotong di layar kecil | ⚠️ Diperiksa lewat pratinjau browser 360×740 & 390×844; belum di perangkat fisik |

Tambahan: zona waktu WIB, format Rupiah/tanggal, periode laporan, transaksi berulang (akhir bulan 31→28/29, tanggal berakhir, manual vs otomatis, anti-dobel), insight tanpa data cukup.

**Smoke test UI** (`node tests/preview/run.mjs <folder>`; butuh Playwright + esbuild): menjalankan layar-layar asli di Chromium dengan shim react-native dan database SQLite sungguhan, lalu mengklik alur nyata — isi data contoh, simpan pengeluaran lewat formulir, transfer (total aset tetap), tambah anggaran, backup, buat PIN (tersimpan sebagai hash), kunci & buka dengan PIN, tema gelap. Hasil: tanpa error runtime. Shim hanya untuk pengujian; tampilan di Android bisa sedikit berbeda (font, ikon, bayangan).

Type-check aplikasi: `npx tsc --noEmit` (setelah `npm install`).
