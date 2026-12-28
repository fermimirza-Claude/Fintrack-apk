/**
 * Turns the text of a bank / e-wallet notification into a proposed transaction.
 * Pure logic: no UI, database or native code. The rule of thumb is "when in doubt, ask":
 * only clear, completed outgoing payments get verdict 'record'.
 */
import type { PaymentMethod } from './types';

export type NotifKind = 'payment' | 'transfer_out' | 'topup' | 'withdrawal' | 'incoming';
export type NotifVerdict = 'record' | 'review' | 'ignore';

export interface ParsedNotif {
  verdict: NotifVerdict;
  kind: NotifKind;
  /** Rupiah, 0 when nothing usable was found. */
  amount: number;
  /** Separately stated admin/transfer fee, 0 when absent. */
  fee: number;
  merchant: string | null;
  method: PaymentMethod | null;
  /** Review only because the wording is unclear; the user's decision may be reused for the same wording. */
  teachable?: boolean;
  /** Shown to the user when the verdict is not 'record'. */
  reason: string | null;
}

const AMOUNT_SRC = '(?:\\brp|\\bidr)\\.?\\s*(\\d[\\d.,]*)';
/** Statement style without "Rp": "TRSF E-BANKING DB 24/09 250000.00", "TRK 50000 TGL 24/09". Keep in sync with NotifFilter.kt. */
const BARE_AMOUNT = /\b(?:trk|trsf[^\n\d]{0,30})\s*(?:\d{1,2}\/\d{1,2}\s+)?(\d[\d.,]{3,})/i;
const CODE_WORD = '(?:otp|one[\\s-]?time|kode\\s+(?:verifikasi|otentikasi|autentikasi|rahasia|keamanan|konfirmasi)|verification\\s+code|security\\s+code)';
const OTP = new RegExp(`\\b${CODE_WORD}\\b\\D{0,40}\\b\\d{4,8}\\b|\\b\\d{4,8}\\b\\D{0,40}\\b${CODE_WORD}\\b`, 'i');

/** True for one-time codes. Keep in sync with NotifFilter.kt. "Jangan berikan OTP" alone is not a code. */
export function isOtpText(text: string): boolean {
  return OTP.test(text.replace(new RegExp(AMOUNT_SRC, 'gi'), ' ').replace(BARE_AMOUNT, ' '));
}

/** "25.000" | "25.000,00" | "25,000.00" | "25000" -> 25000. Null when invalid. */
export function parseNotifAmount(raw: string): number | null {
  let s = raw.replace(/[.,]+$/, '');
  s = s.replace(/[.,]\d{1,2}$/, ''); // decimals: a last group of 1-2 digits is never thousands
  const digits = s.replace(/[.,]/g, '');
  if (!/^\d{1,12}$/.test(digits)) return null;
  return parseInt(digits, 10);
}

/** Hides account/card/phone numbers and balances before text is stored. */
export function maskSensitive(text: string): string {
  return text
    .replace(/((?:sisa\s+|total\s+)?(?:saldo|balance|limit)[^\d\n]{0,30})(\d[\d.,]*\d|\d)/gi, '$1•••')
    .replace(/(^|[^\d.,])(\d[\d -]{6,}\d)(?![.,]?\d)/g, (_m, pre: string, num: string) => {
      const d = num.replace(/\D/g, '');
      return d.length >= 8 ? `${pre}••••${d.slice(-4)}` : pre + num;
    });
}

type AmountRole = 'main' | 'total' | 'fee' | 'skip';

function findAmounts(text: string): { value: number; role: AmountRole }[] {
  const out: { value: number; role: AmountRole }[] = [];
  const re = new RegExp(AMOUNT_SRC, 'gi');
  let m: RegExpExecArray | null;
  let prevEnd = 0;
  while ((m = re.exec(text))) {
    // Only the words directly before this amount (and after the previous one) describe it.
    const before = text.slice(Math.max(prevEnd, m.index - 40), m.index).toLowerCase();
    const label = before.split(/[\n;|]|\.\s/).pop() ?? '';
    prevEnd = m.index + m[0].length;
    const value = parseNotifAmount(m[1]);
    // "Rp50rb" / "Rp1,5 juta" is how offers are written, never a completed transaction.
    if (!value || /^\s?(?:rb|ribu|jt|juta|k)\b/i.test(text.slice(prevEnd))) continue;
    let role: AmountRole = 'main';
    if (/saldo|balance|limit|poin|points?|cashback|diskon|promo|voucher|hemat|bonus|minimal|maksimal|min\.|maks\.?|hingga|s\.?\/?d\b/.test(label) && !/(pengisian|isi|top\s?-?up|transfer|kirim|mengirim)\s+saldo/.test(label)) role = 'skip';
    else if (/\b(biaya|admin|fee|ongkos)\b/.test(label)) role = 'fee';
    else if (/\btotal\b/.test(label)) role = 'total';
    out.push({ value, role });
  }
  if (!out.length) {
    const bare = BARE_AMOUNT.exec(text);
    const value = bare && parseNotifAmount(bare[1]);
    if (value) out.push({ value, role: 'main' });
  }
  return out;
}

const FAILED = /\b(gagal|belum (?:selesai|lunas|dibayar|terbayar)|dibatalkan|ditolak|(?:tidak|tak|belum) berhasil|(?:gak|ga|nggak|enggak|tidak|belum) (?:bisa|dapat)|(?:saldo(?:nya|mu)?|dana) (?:tidak (?:men)?cukupi?|kurang)|kedaluwarsa|kadaluarsa|failed|declined|cancell?ed|expired|unsuccessful|insufficient|unable)\b/i;
const PENDING = /\b(sedang diproses|dalam proses|diproses|menunggu|pending|processing)\b/i;
const REQUEST = /\b(meminta|minta (?:uang|dana|transfer|bayar)|permintaan (?:uang|dana|pembayaran)|request(?:ed|s)?)\b/i;
const REMINDER = /jatuh tempo|segera (?:bayar|lakukan|selesaikan)|belum (?:di)?bayar|jangan lupa|selesaikan pembayaran|bayar sebelum|tagihan .{0,40}(?:terbit|tersedia|sudah keluar)/i;
const PROMO = /\b(promo|diskon|voucher|gratis|dapatkan|nikmati|klaim|yuk|buruan|kesempatan|hingga|mulai dari|cuma|hanya|undian|hadiah|penawaran|cicilan 0%|bonus|when you pay)\b|\bs\/d\b/i;
/** Fixed footer in bank SMS ("Info Promo BRI : ..."), not an offer. */
const FOOTER = /\binfo promo\b.*$/gim;
const SUCCESS = /\b(didebe?i?t|terdebe?i?t|berhasil|sukses|telah|sudah|udah|selesai|dipakai|digunakan|success(?:ful(?:ly)?)?|completed|approved|settled|lunas)\b|\byou(?:'ve| have) (?:paid|sent|spent)\b/i;
/** A date with a clock time marks a statement line about something that happened. */
const STAMP = /\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\s+\d{1,2}[:.]\d{2}/;

const TOPUP = /\b(top\s?-?up|isi (?:ulang )?saldo|pengisian saldo)\b/i;
const WITHDRAW = /\b(tarik tunai|(?:penarikan|menarik|tarik) (?:uang|tunai|dana)|cash withdrawal)\b/i;
/** Requests, confirmations and schedules: the payment is still to come. */
const NOT_YET = /\?|\b(?:konfirmasi|masukkan|akan|untuk membayar|lanjutkan|siap dibayar|terjadwal|dijadwalkan|persetujuan)\b/i;
/** "Kamu bayar ...", "Rp15.000 dibayar ke ...": says it happened without a word like "berhasil". */
const PAID = /\b(?:kamu|anda)(?: baru(?: aja| saja)?)? (?:bayar|membayar|transfer|mentransfer|kirim|mengirim)\b|\bdibayar(?:kan)? (?:ke|di)\b|\bmelakukan (?:pembayaran|transfer|transaksi)\b|\bpengeluaran sebesar\b|\b(?:uang|dana) keluar\b|\bterkirim\b|\btrsf[^\n]{0,20}\bdb\b/i;
/** Limits, loans and settings: amounts that are not payments. */
const ACCOUNT_INFO = /\blimit\b.{0,60}\b(?:diubah|menjadi|naik|dinaikkan|baru)\b|\b(?:pinjaman|kredit|kta|paylater)\b.{0,60}\b(?:disetujui|cair(?:kan)?|ajukan)\b/i;
/** Recaps such as "total pengeluaran minggu ini". */
const RECAP = /\btotal (?:pengeluaran|transaksi|belanja)\b|\bmencapai\b|\b(?:minggu|bulan|tahun) (?:ini|lalu)\b|\bringkasan\b|\brekap\b/i;
const POCKET = /\b(alokasi tabungan|(?:pindah|dipindahkan|memindahkan|alokasi) .{0,40}(?:kantong|celengan|tabungan)|autosave|nabung otomatis)\b/i;
const ARRIVED = /\b(?:berhasil|telah|sudah) masuk\b|\bmasuk ke (?:rek|saldo|akun|dompet|tabungan|kantong)|\bcn masuk\b|\bmoney in\b|\bpemasukan\b|\bsetoran\b|\bbunga\b.{0,60}\bdikreditkan\b|\bada yang bayar\b|\b(?:ke|kepada|untuk) (?:kamu|anda)\b(?! (?:sendiri|di))|\bke rekening(?:mu| kamu| anda)\b|\bcair ke\b|\b(?:uang|dana|transfer) masuk\b|\btrsf[^\n]{0,20}\b(?:cr|dari)\b/i;
const IN = /\b(?:saldo|transaksi) masuk\b|\bmenerima\b|\bditerima\b|\bterima (?:uang|dana|transfer|pembayaran)\b|\btransfer (?:dana )?dari\b|\breceived\b|\brefund\b|\bpengembalian (?:dana|uang)\b|\bdikredit(?:kan)?\b|\bcashback (?:sebesar|masuk|rp)/i;
/** "Pembayaran QRIS Rp50.000 diterima": money for a seller, unless it says the shop received ours. */
const SELLER = /\b(?:pembayaran|qris|transaksi)\b.{0,60}\bditerima\b/i;
const BY_SHOP = /\b(?:oleh|kami terima|kami menerima)\b|\bke\s+(?!rek|saldo|akun|dompet|tabungan|kantong)[a-z]|\bpembayaran (?:anda|kamu)\b/i;
/** "... dari JOKO" names a sender; "dari saldo GoPay" only names the source of funds. */
const FROM_PERSON = /\bdari\s+(?!(?:saldo|rek(?:ening)?|tabungan|kantong|akun|kartu|sumber|gopay|ovo|dana|shopeepay|bca|bri|bni|mandiri|aplikasi|limit)\b)[a-z]/i;
const OUT = /\bpembayaran(?:mu)?\b|\b(?:dipakai|digunakan|dipergunakan) untuk (?:transaksi|belanja|bayar|pembayaran)\b|\bpembelian\b|\b(?:isi|beli) (?:ulang )?(?:pulsa|token|paket)\b|\bmembayar\b|\bbayar\b|\bdibayar(?:kan)?\b|\bpengeluaran\b|\bbelanja\b|\bmentransfer\b|\btransfer (?:(?:dana|uang|saldo) )?(?:ke|keluar)\b|\btransfer ibnk\b|\btrk\b|\btrsf[^\n]{0,20}\bdb\b|\b(?:kirim|mengirim|terkirim|dikirim)\b|\b(?:auto)?-?debe?i?t\b|\bdidebe?i?t\b|\bterdebe?i?t\b|\b(?:uang|dana|transaksi) keluar\b|\bpayment\b|\bpaid\b|\bpurchase\b|\bsent\b|\bspent\b/i;
/** Neutral words that mean "outgoing" only together with a sign of completion. */
const WEAK_OUT = /\b(transaksi|qris|transfer|transaction)\b/i;

const STOP = '(?=\\s+(?:berhasil|sukses|selesai|settled|telah|sudah|sebesar|senilai|sejumlah|pada|tgl|tanggal|dengan|menggunakan|melalui|via|pakai|pake|memakai|dari|saldo|rek|ref|idpel|no\\.?|sedang|gagal|success|completed|was|on|for|of|using|with|from|pukul|jam|ket|berita|info)\\b|\\s+(?:rp|idr)\\.?\\s*\\d|\\s+\\d{1,2}[/-]\\d{1,2}|\\s*[.,!;|()\\n]|\\s+-\\s|\\s*$)';
/** `capital`: the phrase before the name is too ordinary to trust a lower-case continuation. */
const NAME_RULES: { re: RegExp; capital?: boolean }[] = [
  { re: new RegExp(`\\b(?:a\\/?\\.?n\\.?|atas nama)\\s+(.{2,60}?)${STOP}`, 'gi') },
  { re: new RegExp(`\\b(?:penerima|tujuan)\\s*:?\\s+(.{2,60}?)${STOP}`, 'gi') },
  { re: new RegExp(`\\b(?:ke|kepada|di|oleh|to|at)\\s*:?\\s+(.{2,60}?)${STOP}`, 'gi') },
  { re: new RegExp(`\\b(?:terkirim|dikirim|bayar|pembayaran) untuk\\s+(.{2,60}?)${STOP}`, 'gi') },
  { re: new RegExp(`\\b(?:tagihan|pembelian)\\s+(.{3,60}?)${STOP}`, 'gi') },
  { re: new RegExp(`\\b(?:qris|edc|auto-?debe?i?t|debe?i?t|pembayaran|bayar|belanja)\\s+(.{2,60}?)${STOP}`, 'gi'), capital: true },
];
const NOT_A_NAME = /^(?:(?:rekening|rek|nomor|no|aplikasi|akun|bank|sini|kamu|anda|kami|merchant|penerima|tujuan|siapa ?pun|orang lain|kategori|pesanan|tagihan|qris|kartu|kredit|debit|transaksi|atm|edc|bca|bri|bni|bsi|mandiri|rp|idr|your|the)\b\s*)+$/i;

function cleanName(raw: string): string | null {
  let s = raw.replace(/^\s*\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\s+(?:\d{1,2}[:.]\d{2}\s+)?/, '')
   .replace(/[•*xX]{2,}\d*/g, ' ').replace(/\d[\d-]{4,}/g, ' ');
  s = s.replace(/^\s*(?:(?:rekening|rek|nomor|no|merchant|penerima|sdr|sdri|bpk|akun|virtual account|va|tagihan|pembayaran|pembelian|qris|edc|di|ke)\b\.?\s*)+/i, '');
  // "BCA BUDI" / "Mandiri - BUDI": the person matters, not the bank. A bank name on its own stays.
  s = s.replace(/^\s*(?:bank\s+)?(?:bca|bri|bni|mandiri|bsi|btn|cimb(?: niaga)?|permata|danamon|ocbc|jago|seabank)\b\s*-?\s+(?=[a-z])/i, '');
  s = s.replace(/["'“”]/g, '').replace(/\s+/g, ' ').replace(/^[\s:\-/]+|[\s:\-/]+$/g, '');
  if (s.length < 2 || !/[a-z]/i.test(s) || /^(?:rp|idr)\.?\s*\d/i.test(s) || NOT_A_NAME.test(s)) return null;
  return s.slice(0, 60);
}

export function extractMerchant(text: string): string | null {
  // "PT. Maju" / "St. Moritz": the dot is part of the name, not the end of a sentence.
  const t = text.replace(/\b(PT|CV|UD|TB|RM|dr|St|Jl)\.\s*/gi, '$1 ')
    .replace(/\b(bca|bri|bni|mandiri|bsi|btn|permata|danamon|jago|seabank)\s+-\s+/gi, '$1 ');
  for (const { re, capital } of NAME_RULES) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(t))) {
      const name = /^kategori\b/i.test(m[1]) ? null : cleanName(m[1]);
      if (name && (!capital || /^[A-Z0-9]/.test(name)) && !SUCCESS.test(name)) return name;
      re.lastIndex = m.index + 2;
    }
  }
  return null;
}

export function parseNotification(title: string, body: string): ParsedNotif {
  const text = `${title}\n${body}`.replace(/[\u00a0\u202f]/g, ' ').replace(/’/g, "'").replace(FOOTER, '');
  const res: ParsedNotif = { verdict: 'ignore', kind: 'payment', amount: 0, fee: 0, merchant: null, method: null, reason: null };
  const ignore = (reason: string): ParsedNotif => ({ ...res, verdict: 'ignore', reason });
  const review = (reason: string, teachable = false): ParsedNotif => ({ ...res, verdict: 'review', reason, teachable });

  if (isOtpText(text)) return ignore('Kode OTP');

  const amounts = findAmounts(text);
  const usable = amounts.filter((a) => a.role === 'main' || a.role === 'total');
  if (usable.length === 0) return ignore('Tidak ada nominal transaksi');
  const total = usable.find((a) => a.role === 'total');
  const mains = Array.from(new Set(usable.filter((a) => a.role === 'main').map((a) => a.value)));
  res.fee = amounts.find((a) => a.role === 'fee')?.value ?? 0;
  res.amount = total?.value ?? mains[0];
  res.merchant = extractMerchant(text);
  res.method = /\bqris\b/i.test(text) ? 'qris' : /\b(transfer|kirim|mengirim|terkirim|bi-?fast)\b/i.test(text) ? 'transfer' : null;

  const said = SUCCESS.test(text);
  const success = said || STAMP.test(text);
  const isTopup = TOPUP.test(text);
  const isWithdraw = WITHDRAW.test(text);
  const out = OUT.test(text);
  const strongOut = out || isTopup || isWithdraw;

  if (FAILED.test(text)) return ignore('Transaksi gagal atau dibatalkan');
  if (REQUEST.test(text)) return ignore('Permintaan uang, bukan pembayaran');
  if (REMINDER.test(text) && !/\b(berhasil|sukses|lunas)\b/i.test(text)) return ignore('Pengingat tagihan');
  if (PROMO.test(text) && !success) return ignore('Promo');
  if (ACCOUNT_INFO.test(text)) return ignore('Info akun, bukan pembayaran');
  if (RECAP.test(text) && !/\b(berhasil|sukses)\b/i.test(text)) return ignore('Ringkasan, bukan transaksi');
  if (POCKET.test(text)) return ignore('Pindah antar kantong tabungan');

  const arrived = ARRIVED.test(text) || (SELLER.test(text) && !BY_SHOP.test(text));
  const incoming = arrived || IN.test(text) || (FROM_PERSON.test(text) && !strongOut);
  if (arrived || (incoming && !strongOut)) { res.kind = 'incoming'; return ignore('Uang masuk'); }

  if (isWithdraw) res.kind = 'withdrawal';
  else if (isTopup) res.kind = 'topup';
  else if (res.method === 'transfer' || /\btrsf\b|\bmentransfer\b/i.test(text)) { res.kind = 'transfer_out'; res.method = res.method ?? 'transfer'; }

  if (PENDING.test(text.replace(/\bpesanan[^.\n]*diproses/gi, '').replace(/\b(?:berhasil|telah|sudah|selesai) (?:di)?proses\b/gi, ''))) return review('Transaksi masih diproses');
  if (!total && mains.length > 1) return review('Ada lebih dari satu nominal');
  if (incoming && out) return review('Belum jelas uang masuk atau keluar', true);
  if (!strongOut && !(WEAK_OUT.test(text) && success)) return review('Jenis transaksi belum jelas', true);
  if (PROMO.test(text) && !/\b(berhasil|sukses|approved|completed)\b/i.test(text)) return review('Mungkin hanya promo');
  // Recording without asking needs a sign that the money has really left.
  if (NOT_YET.test(text) && !/\b(berhasil|sukses|successful(?:ly)?|(?:\'ve|have) paid)\b/i.test(text)) return review('Sepertinya belum dibayar');
  if (!success && !PAID.test(text)) return review('Belum jelas apakah transaksi sudah berhasil', true);

  // Money moving to another own account must not count the fee twice; an expense includes it.
  if (res.fee > 0) {
    if (total && total.value > res.fee && (mains.length === 0 || mains.includes(total.value - res.fee))) res.amount = total.value - res.fee;
    else if (total) return review('Rincian biaya belum jelas');
  }
  return { ...res, verdict: 'record' };
}

// ---------------- category guess ----------------
/** First match wins. Ids are the seeded categories; the caller checks that they still exist. */
const CATEGORY_RULES: [RegExp, string][] = [
  [/gofood|grabfood|shopeefood/i, 'cat_food_1'],
  [/kopi|coffee|\bcafe\b|kafe|starbucks|kenangan|\bfore\b|tomoro|chatime|mixue|\broti\b|bakery|donat|donut|boba|es teh|teh poci|j\.?co\b|haus\b|janji jiwa|point coffee|momoyo|ice cream|es krim|martabak/i, 'cat_food_3'],
  [/indomaret|indomart|idm\b|alfamart|alfamidi|alfa express|superindo|super indo|hypermart|transmart|lottemart|lotte mart|\bhero\b|ranch market|sayur|minimarket|supermarket|swalayan|\bpasar\b|yogya|foodhall|farmers|aeon|sembako|grosir|circle ?k|lawson|familymart/i, 'cat_food_2'],
  [/resto|rumah makan|\brm\b|warung|\bwr\b|warteg|warmindo|bakso|\bmie\b|\bnasi\b|ayam|\bsate\b|\bsoto\b|padang|pizza|burger|\bmcd\b|mcdonald|\bkfc\b|hokben|solaria|geprek|seafood|sushi|\bdapur\b|kuliner|catering|bebek|gacoan|kantin|food ?court|foodcourt|steak|ramen|dimsum|pecel|penyet|angkringan|gudeg/i, 'cat_food_1'],
  [/pertamina|spbu|\bshell\b|\bvivo\b|bensin|bp akr|bp-akr|pertashop/i, 'cat_transport_1'],
  [/parkir|parking|\btol\b|jasa ?marga|e-?toll|secure park/i, 'cat_transport_3'],
  [/goride|gocar|gojek|\bgrab\b|maxim|indrive|bluebird|blue bird|taksi|taxi/i, 'cat_transport_2'],
  [/\bkai\b|\bkrl\b|commuter|\bmrt\b|\blrt\b|transjakarta|damri|kereta|whoosh/i, 'cat_transport_4'],
  [/bengkel|\bahass\b|auto2000|cuci (?:mobil|motor)|car ?wash/i, 'cat_transport'],
  [/\bpln\b|listrik/i, 'cat_bills_1'],
  [/\bpdam\b|\bpam\b/i, 'cat_bills_2'],
  [/indihome|biznet|first media|myrepublic|wifi|iconnet|internet/i, 'cat_bills_3'],
  [/pulsa|paket data|telkomsel|indosat|\bxl\b|smartfren|\bby\.?u\b/i, 'cat_bills_4'],
  [/bpjs|asuransi|prudential|allianz/i, 'cat_health_3'],
  [/apotek|apotik|kimia farma|guardian|watsons|century|halodoc/i, 'cat_health_1'],
  [/klinik|rumah sakit|\brs\b|\brsu\b|\brsia\b|dokter|\bdr\b|laboratorium|prodia/i, 'cat_health_2'],
  [/netflix|spotify|youtube|disney|vidio|\bwetv\b|\bviu\b|google play|apple\.com|icloud/i, 'cat_entertainment_1'],
  [/traveloka|tiket\.?com|hotel|agoda|airbnb/i, 'cat_entertainment_2'],
  [/\bxxi\b|\bcgv\b|cinepolis|bioskop|timezone|steam|playstation/i, 'cat_entertainment'],
  [/gramedia|kursus|udemy|ruangguru/i, 'cat_education_2'],
  [/sekolah|universitas|\bspp\b/i, 'cat_education_1'],
  [/paylater|cicilan|kredivo|akulaku|angsuran/i, 'cat_debt'],
  [/bibit|ajaib|bareksa|reksa ?dana|pluang|pegadaian/i, 'cat_invest'],
  [/barbershop|salon|laundry|skincare|sociolla/i, 'cat_shopping_3'],
  [/uniqlo|\bh&m\b|zalora|\bzara\b|matahari/i, 'cat_shopping_1'],
  [/erafone|ibox|electronic|elektronik/i, 'cat_shopping_2'],
  [/ace hardware|\bazko\b|mr\.? ?diy|ikea|\binforma\b|mitra10|toko bangunan|\btb\b/i, 'cat_household_2'],
  [/tokopedia|shopee(?!pay)|lazada|blibli|bukalapak|tiktok|miniso/i, 'cat_shopping'],
];

/** Everyday words people type themselves; too loose for shop names, so tried only after CATEGORY_RULES. */
const WORD_RULES: [RegExp, string][] = [
  [/\b(makan|sarapan|lunch|dinner|lauk|gorengan|mie ayam|indomie)\b/i, 'cat_food_1'],
  [/\b(jajan|snack|cemilan|camilan|minum|minuman|es|teh|jus|susu|kue)\b/i, 'cat_food_3'],
  [/\b(beras|telur|telor|sabun|deterjen|galon|gas|minyak|gula|buah|daging|ikan|belanja (?:bulanan|dapur|mingguan)|tisu|popok)\b/i, 'cat_food_2'],
  [/\b(ojek|ojol|angkot)\b/i, 'cat_transport_2'],
  [/\b(obat|vitamin)\b/i, 'cat_health_1'],
  [/\b(baju|celana|sepatu|sandal|jaket|kaos)\b/i, 'cat_shopping_1'],
  [/\b(cukur|potong rambut|sampo|shampoo)\b/i, 'cat_shopping_3'],
  [/\b(kabel|charger|headset|mouse|keyboard)\b/i, 'cat_shopping_2'],
  [/\b(kos|kost|kontrakan|sewa)\b/i, 'cat_household_1'],
  [/\b(art|pembantu|mbak)\b/i, 'cat_household_3'],
  [/\b(buku|les)\b/i, 'cat_education_2'],
  [/\b(nonton|game|gym|futsal|badminton)\b/i, 'cat_entertainment'],
  [/\b(admin)\b/i, 'cat_fees'],
];
const INCOME_WORDS: [RegExp, string][] = [
  [/\bgaji/i, 'cat_salary'], [/\b(bonus|thr)\b/i, 'cat_bonus'], [/\b(honor|freelance|project|proyek)\b/i, 'cat_freelance'], [/\b(jual|jualan|dagang|laundry)\b/i, 'cat_business'], [/\b(dividen|bunga)\b/i, 'cat_invest_inc'],
];
export function guessWordCategoryId(title: string, income: boolean): string | null {
  const hit = (rules: [RegExp, string][]) => rules.find(([re]) => re.test(title))?.[1] ?? null;
  return income ? hit(INCOME_WORDS) : guessCategoryId(title) ?? hit(WORD_RULES);
}

/** Looks at the merchant only: the rest of the text ("internet banking", "ShopeePay") would mislead. */
export function guessCategoryId(merchant: string | null): string | null {
  return (merchant && CATEGORY_RULES.find(([re]) => re.test(merchant))?.[1]) || null;
}

/** The fixed wording of a notification with names, numbers and amounts taken out, to recognise the same format later. */
export function templateOf(title: string, body: string, merchant: string | null): string {
  let t = `${title}\n${body}`.toLowerCase();
  if (merchant) t = t.split(merchant.toLowerCase()).join('@');
  return t.replace(/[\d][\d.,:/*x-]*/g, '#').replace(/\s+/g, ' ').trim().slice(0, 400);
}

// ---------------- known apps ----------------
export type SourceType = 'bank' | 'ewallet';

const WALLET_NAMES = /\b(gopay|gojek|ovo|dana|shopeepay|shopee|linkaja|astrapay|i\.?saku|sakuku|flip|doku|jenius ?pay)\b/i;
const BANK_NAMES = /\b(my ?bca|bca|blu|livin|mandiri|brimo|bri|bni|wondr|btn|bale|bsi|byond|cimb|octo|permata|permatamobile|danamon|d-?bank|ocbc|nyala|maybank|m2u|panin|mega|m-?smile|jenius|btpn|jago|seabank|neo|allo|superbank|line bank|hibank|raya|krom|sinarmas|simobi|muamalat|uob|tmrw|bjb|digi|jconnect|bank)\b/i;

/** Best-effort recognition of financial apps by their launcher name, used only to sort suggestions. */
export function financialAppType(label: string): SourceType | null {
  if (WALLET_NAMES.test(label)) return 'ewallet';
  if (BANK_NAMES.test(label)) return 'bank';
  return null;
}

const WALLET_ALIASES = ['gopay', 'ovo', 'dana', 'shopeepay', 'linkaja', 'astrapay', 'isaku', 'sakuku', 'flazz', 'e-money', 'brizzi', 'tapcash'];

/** Finds the user's own account that a top-up went to, e.g. "Top up GoPay" -> account "GoPay". */
export function matchTopupAccount<A extends { id: string; name: string }>(text: string, accounts: A[], sourceId: string): A | null {
  // "dana" is also the Indonesian word for "funds": only the wallet spelling counts.
  const has = (hay: string, w: string) => (w === 'dana' ? /\bDANA\b|top\s?-?up dana\b/.test(hay) || /\bke dana\b/i.test(hay) : new RegExp(`\\b${w}\\b`, 'i').test(hay));
  const wanted = WALLET_ALIASES.filter((w) => has(text, w));
  for (const w of wanted) {
    const a = accounts.find((x) => x.id !== sourceId && new RegExp(`\\b${w}\\b`, 'i').test(x.name));
    if (a) return a;
  }
  return null;
}
