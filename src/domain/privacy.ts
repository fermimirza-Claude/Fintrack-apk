/** The privacy policy. PRIVASI.md is generated from this text (tests/run.ts checks that both are the same). */
export const PRIVACY_DATE = '29 Desember 2026';
export const PRIVACY_CONTACT = 'https://github.com/fermimirza-Claude/Fintrack-apk/issues';

export const READS = [
  'Notifikasi dari aplikasi bank atau e-wallet yang Anda pilih',
  'Hanya yang memuat nominal rupiah, untuk mengambil jumlah, penerima, dan waktunya',
];
export const NEVER_READS = [
  'Chat dan aplikasi lain yang tidak Anda pilih',
  'Kode OTP: dibuang sebelum disimpan',
  'PIN, kata sandi, atau login bank: FinTrack tidak pernah memintanya',
];

export const PRIVACY: { title: string; text: string }[] = [
  { title: 'Singkatnya', text: 'FinTrack tidak punya server, akun, iklan, atau pelacak. Catatan Anda disimpan di HP Anda, dan pembuat FinTrack tidak bisa melihatnya.' },
  { title: 'Data yang disimpan di HP', text: 'Transaksi, akun, saldo, anggaran, utang, target, foto struk, dan pengaturan yang Anda isi atau yang tercatat otomatis.' },
  { title: 'Notifikasi', text: 'Bila Anda mengaktifkan Catat otomatis, FinTrack membaca notifikasi dari aplikasi yang Anda pilih saja. Notifikasi tanpa nominal dan kode OTP langsung dibuang. Yang memuat nominal menunggu di HP sampai FinTrack dibuka, lalu disimpan dengan nomor rekening dan saldo disamarkan. Isi teksnya dihapus setelah 30 hari, kecuali yang masih perlu Anda cek. Fitur ini bisa dimatikan kapan saja.' },
  { title: 'Suara', text: 'Suara diubah menjadi teks oleh layanan suara di HP Anda, biasanya milik Google, dan mengikuti kebijakan layanan itu. FinTrack hanya menerima teksnya.' },
  { title: 'Foto struk', text: 'Struk dibaca di HP dengan komponen ML Kit dari Google. Foto tidak dikirim, tetapi ML Kit dapat mengirim data teknis pemakaian ke Google.' },
  { title: 'Cadangan Android', text: 'Bila pencadangan Google aktif di HP Anda, Android dapat menyertakan data aplikasi, termasuk FinTrack, di cadangan akun Google Anda. Ini diatur di pengaturan HP.' },
  { title: 'File yang Anda buat', text: 'File backup, ekspor, dan gambar rekap hanya keluar dari HP bila Anda membagikannya. File backup tidak dikunci sandi, jadi simpan di tempat aman.' },
  { title: 'Menghapus data', text: 'Pengaturan → Hapus seluruh data, atau hapus aplikasinya. File backup yang sudah Anda simpan perlu dihapus sendiri.' },
  { title: 'Pertanyaan', text: `Tulis di ${PRIVACY_CONTACT}. Halaman itu terbuka untuk umum, jadi jangan sertakan data keuangan Anda.` },
];

export const privacyMarkdown = () => [
  '# Kebijakan privasi FinTrack', '', `Berlaku sejak ${PRIVACY_DATE}.`, '',
  ...PRIVACY.flatMap((p) => [`## ${p.title}`, '', p.text, '']),
  '## Ringkasan akses notifikasi', '', '**Yang dibaca**', '', ...READS.map((r) => `- ${r}`), '', '**Yang tidak dibaca atau tidak disimpan**', '', ...NEVER_READS.map((r) => `- ${r}`), '',
].join('\n');
