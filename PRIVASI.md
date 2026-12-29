# Kebijakan privasi FinTrack

Berlaku sejak 29 Desember 2026.

## Singkatnya

FinTrack tidak punya server, akun, iklan, atau pelacak. Catatan Anda disimpan di HP Anda, dan pembuat FinTrack tidak bisa melihatnya.

## Data yang disimpan di HP

Transaksi, akun, saldo, anggaran, utang, target, foto struk, dan pengaturan yang Anda isi atau yang tercatat otomatis.

## Notifikasi

Bila Anda mengaktifkan Catat otomatis, FinTrack membaca notifikasi dari aplikasi yang Anda pilih saja. Notifikasi tanpa nominal dan kode OTP langsung dibuang. Yang memuat nominal menunggu di HP sampai FinTrack dibuka, lalu disimpan dengan nomor rekening dan saldo disamarkan. Isi teksnya dihapus setelah 30 hari, kecuali yang masih perlu Anda cek. Fitur ini bisa dimatikan kapan saja.

## Suara

Suara diubah menjadi teks oleh layanan suara di HP Anda, biasanya milik Google, dan mengikuti kebijakan layanan itu. FinTrack hanya menerima teksnya.

## Foto struk

Struk dibaca di HP dengan komponen ML Kit dari Google. Foto tidak dikirim, tetapi ML Kit dapat mengirim data teknis pemakaian ke Google.

## Cadangan Android

Bila pencadangan Google aktif di HP Anda, Android dapat menyertakan data aplikasi, termasuk FinTrack, di cadangan akun Google Anda. Ini diatur di pengaturan HP.

## File yang Anda buat

File backup, ekspor, dan gambar rekap hanya keluar dari HP bila Anda membagikannya. File backup tidak dikunci sandi, jadi simpan di tempat aman.

## Menghapus data

Pengaturan → Hapus seluruh data, atau hapus aplikasinya. File backup yang sudah Anda simpan perlu dihapus sendiri.

## Pertanyaan

Tulis di https://github.com/fermimirza-Claude/Fintrack-apk/issues. Halaman itu terbuka untuk umum, jadi jangan sertakan data keuangan Anda.

## Ringkasan akses notifikasi

**Yang dibaca**

- Notifikasi dari aplikasi bank atau e-wallet yang Anda pilih
- Hanya yang memuat nominal rupiah, untuk mengambil jumlah, penerima, dan waktunya

**Yang tidak dibaca atau tidak disimpan**

- Chat dan aplikasi lain yang tidak Anda pilih
- Kode OTP: dibuang sebelum disimpan
- PIN, kata sandi, atau login bank: FinTrack tidak pernah memintanya
