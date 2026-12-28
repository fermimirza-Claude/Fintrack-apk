/* Tests for automatic recording from notifications. Texts are representative examples, not verified bank templates. */
import assert from 'node:assert/strict';
import { createBackup, parseBackup, restoreBackup } from '../src/services/backup';
import { approveCapture, ENABLED_KEY, processPending, type NotifNative, type RawNotif } from '../src/services/notifCapture';
import { guessCategoryId, isOtpText, maskSensitive, parseNotifAmount, parseNotification } from '../src/domain/notifParser';
import { HELD_OUT } from './notifSamples';
import type { Repo } from '../src/db/repo';

type Test = (name: string, fn: () => Promise<void> | void) => void;

// [text, verdict, amount, merchant?]
export const SAMPLES: [string, string, number, (string | null)?][] = [
  // clear payments
  ['Pembayaran QRIS Rp25.000 ke Kopi ABC berhasil', 'record', 25000, 'Kopi ABC'],
  ['Pembayaran berhasil\nKamu telah membayar Rp 18.500 di WARTEG BAHARI', 'record', 18500, 'WARTEG BAHARI'],
  ['Transaksi QRIS sebesar IDR 45,000.00 di INDOMARET DEPOK telah berhasil. Saldo Anda Rp1.250.000', 'record', 45000, 'INDOMARET DEPOK'],
  ['QRIS berhasil! Rp12.000,00 ke PT. Sumber Rejeki pada 27/12/2026 10:15', 'record', 12000, 'PT Sumber Rejeki'],
  ['Transfer berhasil. Transfer Rp500.000 ke BUDI SANTOSO berhasil dilakukan', 'record', 500000, 'BUDI SANTOSO'],
  ['Transfer ke rekening 1234567890 a.n. SITI AMINAH sebesar Rp1.250.000 berhasil', 'record', 1250000, 'SITI AMINAH'],
  ['You have paid Rp50.000 to Toko Maju', 'record', 50000, 'Toko Maju'],
  ['Pembayaran PLN Rp102.500 berhasil. Dapatkan cashback hingga Rp10.000!', 'record', 102500],
  ['Kartu debit Anda digunakan untuk belanja Rp310.000 di SUPERINDO CINERE. Jangan berikan OTP kepada siapapun', 'record', 310000, 'SUPERINDO CINERE'],
  ['Top up GoPay Rp100.000 berhasil', 'record', 100000],
  ['Tarik tunai Rp300.000 berhasil di ATM', 'record', 300000],
  ['Transfer Rp100.000 ke ANDI berhasil. Biaya admin Rp2.500. Total Rp102.500', 'record', 100000, 'ANDI'],
  ['Transfer BI-FAST ke BCA 7123456789 DEWI LESTARI Rp250.000 berhasil', 'record', 250000, 'DEWI LESTARI'],
  ['Anda telah transfer Rp 1.000.000 ke Mandiri - AGUS WIJAYA', 'record', 1000000, 'AGUS WIJAYA'],
  ['m-Transfer BERHASIL 27/12 10:30:11 Ke 7123456789 BUDI HARTONO Rp 150.000,00', 'record', 150000, 'BUDI HARTONO'],
  ['Rek. *1234 didebet Rp50.000,00 tgl 27/12/26 QRIS MIXUE BEJI', 'record', 50000, 'MIXUE BEJI'],
  ['Kamu bayar Rp14.000 ke Gojek pakai GoPay', 'record', 14000, 'Gojek'],
  ['Autodebet BPJS Kesehatan Rp105.000 berhasil', 'record', 105000],
  // wording styles seen in open-source trackers for Indonesian banks (names and amounts changed)
  ['OVO Cash: 14/09 16:30 Transaksi QRIS Kedai Senja Depok Rp 35.000 Berhasil', 'record', 35000, 'Kedai Senja Depok'],
  ['Bank Jago: 08/09 03:00 Kantong Utama Debit Spotify Family Rp 86.000 Berhasil', 'record', 86000, 'Spotify Family'],
  ['BNI: Transaksi Kartu Debit Rp25,000.00 Tgl 24/09/2026 17:01:23 di SUPERINDO', 'record', 25000, 'SUPERINDO'],
  ['BRI: Transaksi QRIS Rp30.000 tgl 24/09/2026 17:05 di TOKO JAYA', 'record', 30000, 'TOKO JAYA'],
  ['BCA: TRSF E-BANKING DB 24/09 250000.00 KE 1234567890 RINA MARLINA', 'record', 250000, 'RINA MARLINA'],
  ['BCA: TRK 50000 TGL 24/09 17:01:23 di BLIBLI QRIS', 'record', 50000],
  ['Trx Rek. 1234xxxx: Transfer IBNK ANDI TO RINA MARLINA Rp. 750000.00 7/06/25 21:22:13 Info Promo BRI : promo.bri.co.id', 'record', 750000, 'RINA MARLINA'],
  ["You've paid Rp20.000 with GoPay Tabungan Transaction. Need help?", 'record', 20000],
  ['Berhasil! Rp15.000 terkirim untuk Warung Bu Tini', 'record', 15000, 'Warung Bu Tini'],
  ['Kamu berhasil transfer saldo sebesar Rp 25.000 ke Tono', 'record', 25000, 'Tono'],
  ['Kamu berhasil menarik uang sebesar Rp 50.000 di Alfamart', 'record', 50000],
  ['Pembayaran tagihan BPJS Kesehatan Rp 70.000 berhasil', 'record', 70000, 'BPJS Kesehatan'],
  ['Kartu Kredit Anda dipakai untuk transaksi IDR 325.000 di TOKO BUKU PIM', 'record', 325000, 'TOKO BUKU PIM'],
  // must ask
  ['Pembayaran Rp20.000 ke Toko A telah diterima', 'review', 20000],
  ['Transaksi Rp75.000', 'review', 75000],
  ['Pembayaran Rp75.000 sedang diproses ke Toko A', 'review', 75000],
  ['Pembayaran Anda Rp20.000 telah diterima oleh Kopi B', 'review', 20000],
  ['Pembayaran berhasil Rp20.000 dan Rp35.000 di Toko C', 'review', 20000],
  // must never be recorded
  ['Kode OTP Anda 482913 untuk transaksi Rp250.000. Jangan berikan kepada siapapun', 'ignore', 0],
  ['Transfer masuk Rp2.000.000 dari ANDI berhasil', 'ignore', 2000000],
  ['Kamu menerima Rp50.000 dari Rina', 'ignore', 50000],
  ['Pembayaran QRIS Rp25.000 ke Kopi ABC gagal', 'ignore', 25000],
  ['Promo! Diskon hingga Rp50.000 untuk belanja di Toko D', 'ignore', 0],
  ['Yuk belanja cuma Rp1.000, buruan!', 'ignore', 1000],
  ['Tagihan kartu kredit Rp1.500.000 jatuh tempo besok. Segera bayar', 'ignore', 1500000],
  ['Rina meminta uang Rp50.000', 'ignore', 50000],
  ['Refund Rp30.000 dari Tokopedia telah masuk', 'ignore', 30000],
  ['Rek. *1234 dikredit Rp800.000,00 dari SINTA', 'ignore', 800000],
  ['Pembayaran Rp20.000 tidak berhasil karena saldo kurang', 'ignore', 20000],
  ['Tagihan PLN Rp310.000 sudah tersedia. Bayar sekarang', 'ignore', 310000],
  ['Selamat! Kamu sudah dapat voucher belanja Rp50.000', 'ignore', 0],
  ['Transaksi QRIS Rp120.000 berhasil dari Joko', 'ignore', 120000],
  ['Transfer: Rp 350.000,00 dari HENDRA telah masuk ke rek 1234567890', 'ignore', 350000],
  ['Pembayaran QRIS Rp50.000 berhasil diterima dari Tono S.', 'ignore', 50000],
  ['Gak bisa bayar Rp59.900 ke Spotify karena saldonya kurang', 'ignore', 59900],
  ['Limit transaksi harian Anda telah diubah menjadi Rp10.000.000', 'ignore', 10000000],
  ['Pembayaran Rp60.000 belum selesai, lanjutkan sekarang', 'ignore', 60000],
  ['Total pengeluaran kamu minggu ini Rp850.000', 'ignore', 850000],
  ['Tagihan paylater Rp200.000 siap dibayar', 'review', 200000],
  ['Tono telah mengirim uang Rp50.000 kepada Anda', 'ignore', 50000],
  ['Top up sebesar Rp 100.000 berhasil masuk', 'ignore', 100000],
  ['TRSF E-BANKING CR 24/09 1.500.000,00 DARI RINA MARLINA', 'ignore', 1500000],
  ['Trx Rek. 115XXX: CN MASUK KE TABUNGAN Rp3.000.000.00 10/03/25 16:21:25.', 'ignore', 3000000],
  ['Alokasi Tabungan Kantong Dana Darurat Rp 1.500.000 Berhasil', 'ignore', 1500000],
  ['Pembayaran QRIS cuma Rp50rb sudah dapat hadiah', 'ignore', 0],
  ['Saldo Anda Rp1.000.000', 'ignore', 0],
  ['Login berhasil dari perangkat baru', 'ignore', 0],
  ['Dapatkan cashback Rp10.000 setiap transaksi QRIS', 'ignore', 0],
  ['Bayar pakai QRIS, hemat Rp15.000 di Kopi ABC', 'ignore', 0],
  ['Pesanan telah sampai. Belanja lagi mulai dari Rp10.000 di Toko E', 'review', 10000],
];

export function registerNotifTests(test: Test, fresh: () => Promise<{ db: any; repo: Repo }>) {
  const T0 = Date.UTC(2026, 9, 23, 2, 0, 0); // 23 Oct 2026 09:00 WIB
  const fake = (items: RawNotif[]) => {
    const n = { queue: [...items], getPending: async () => [...n.queue], removePending: async (ids: string[]) => { n.queue = n.queue.filter((x) => !ids.includes(x.id)); }, setConfig: async () => undefined };
    return n as NotifNative & { queue: RawNotif[] };
  };
  let seq = 0;
  const msg = (text: string, min = 0, packageName = 'bank', title = ''): RawNotif => ({ id: `n${++seq}`, packageName, title, text, postedAt: T0 + min * 60_000 });
  const setup = async () => {
    const { db, repo } = await fresh();
    const bank = await repo.createAccount({ name: 'BCA', type: 'bank', openingBalance: 1_000_000 });
    await repo.saveNotifSource({ packageName: 'bank', label: 'myBCA', accountId: bank });
    await repo.setSetting(ENABLED_KEY, '1');
    const balance = async (id: string) => (await repo.accountsWithBalance()).find((a) => a.id === id)!.balance;
    return { db, repo, bank, balance };
  };

  test(`Notifikasi: ${SAMPLES.length} contoh teks dibaca dengan benar`, () => {
    const wrong = SAMPLES.filter(([t, v, a, m]) => { const p = parseNotification('', t); return p.verdict !== v || p.amount !== a || (m !== undefined && p.merchant !== m); })
      .map(([t]) => ({ t, got: parseNotification('', t) }));
    assert.deepEqual(wrong, []);
  });

  test(`Notifikasi: ${HELD_OUT.length} contoh tambahan, tidak ada yang salah tercatat`, () => {
    const wrong = HELD_OUT.filter(([k, t, a, m]) => { const p = parseNotification('', t); return k === 'N' ? p.verdict === 'record' : p.verdict !== 'record' || p.amount !== a || (m !== undefined && p.merchant !== m); })
      .map(([k, t]) => ({ k, t, got: parseNotification('', t) }));
    assert.deepEqual(wrong, []);
  });

  test('Notifikasi: format nominal, OTP, dan penyamaran data', () => {
    for (const [s, n] of [['25.000', 25000], ['25.000,00', 25000], ['25,000.00', 25000], ['25000', 25000], ['1.250.000,-', 1250000], ['1.250.000.', 1250000]] as [string, number][]) assert.equal(parseNotifAmount(s.replace(/-$/, '')), n, s);
    assert.ok(isOtpText('123456 adalah kode verifikasi Anda'));
    assert.ok(!isOtpText('Bayar Rp 250000 berhasil. Jangan berikan OTP'));
    const m = maskSensitive('Transfer Rp12.500.000 ke 1234567890 berhasil. Saldo Rp9.876.543');
    assert.ok(m.includes('Rp12.500.000') && m.includes('••••7890') && !m.includes('1234567890') && !m.includes('9.876.543'), m);
  });

  test('Notifikasi: pembayaran tercatat, saldo berkurang, kategori & waktu benar', async () => {
    const { repo, bank, balance } = await setup();
    const n = fake([msg('Pembayaran QRIS Rp25.000 ke Kopi ABC berhasil')]);
    assert.deepEqual(await processPending(repo, n), { recorded: 1, review: 0 });
    const [t] = await repo.listTransactions();
    assert.deepEqual([t.title, t.amount, t.categoryId, t.paymentMethod, t.date, t.time, t.tags[0]], ['Kopi ABC', 25000, 'cat_food_3', 'qris', '2026-10-23', '09:00', 'otomatis']);
    assert.equal(await balance(bank), 975_000);
    assert.equal(n.queue.length, 0);
  });

  test('Notifikasi: tidak pernah tercatat dua kali', async () => {
    const { repo } = await setup();
    const a = msg('Pembayaran QRIS Rp25.000 ke Kopi ABC berhasil');
    await processPending(repo, fake([a]));
    await processPending(repo, fake([{ ...a, id: 'again' }])); // app reopened / service reconnected
    await processPending(repo, fake([{ ...a, id: 'repost', postedAt: a.postedAt + 30_000 }]));
    const n = fake([msg('Pembayaran QRIS Rp40.000 ke Toko X berhasil', 30)]);
    await Promise.all([processPending(repo, n), processPending(repo, n)]);
    assert.equal((await repo.listTransactions()).length, 2);
    // Same amount within minutes with different text is held for the user, not silently dropped.
    assert.deepEqual(await processPending(repo, fake([msg('Transaksi Rp40.000 di TOKO X berhasil', 32)])), { recorded: 0, review: 1 });
    assert.match((await repo.listCaptures('review'))[0].reason!, /dobel/);
  });

  test('Notifikasi: top up & tarik tunai = transfer, bukan pengeluaran', async () => {
    const { repo, bank, balance } = await setup();
    assert.deepEqual(await processPending(repo, fake([msg('Top up GoPay Rp100.000 berhasil')])), { recorded: 0, review: 1 });
    const gopay = await repo.createAccount({ name: 'GoPay', type: 'ewallet', openingBalance: 0 });
    await processPending(repo, fake([msg('Top up GoPay Rp50.000 berhasil. Biaya admin Rp1.000', 20), msg('Tarik tunai Rp300.000 berhasil', 40)]));
    assert.equal(await balance(gopay), 50_000);
    assert.equal(await balance('acc_cash'), 300_000);
    assert.equal(await balance(bank), 1_000_000 - 51_000 - 300_000);
    assert.equal((await repo.totals('2026-10-01', '2026-10-31')).expense, 1000);
  });

  test('Notifikasi: OTP, uang masuk, dan aplikasi yang tidak dipilih tidak tercatat', async () => {
    const { db, repo } = await setup();
    await processPending(repo, fake([msg('Kode OTP 482913 untuk Rp250.000'), msg('Transfer masuk Rp90.000 dari ANDI berhasil', 1), msg('Pembayaran Rp10.000 di Toko berhasil', 2, 'lain')]));
    assert.equal((await repo.listTransactions()).length, 0);
    const rows = await db.all('SELECT * FROM notif_captures');
    assert.equal(rows.length, 1);
    assert.ok(!JSON.stringify(rows).includes('482913'));
  });

  test('Notifikasi: item dicek pengguna, koreksi kategori dipelajari', async () => {
    const { repo, bank } = await setup();
    await repo.setSetting('profile_name', 'Fermi Mirza');
    await processPending(repo, fake([msg('Transfer Rp70.000 ke FERMI MIRZA berhasil'), msg('Pembayaran Rp15.000 di Barokah Jaya berhasil', 10)]));
    const [r] = await repo.listCaptures('review');
    assert.match(r.reason!, /rekening sendiri/);
    const input = { type: 'expense' as const, amount: 70000, title: 'Arisan', categoryId: 'cat_household', accountId: bank, date: '2026-10-23', time: '09:00' };
    await repo.recordCapture(r.id, input);
    await assert.rejects(() => repo.recordCapture(r.id, input), /sudah dicatat/);
    const [t] = await repo.listTransactions({ search: 'barokah' });
    assert.equal(t.categoryId, 'cat_other_exp');
    await repo.updateTransaction(t.id, { ...t, categoryId: 'cat_household' });
    await processPending(repo, fake([msg('Pembayaran Rp16.000 di Barokah Jaya berhasil', 60)]));
    assert.ok((await repo.listTransactions({ search: 'barokah' })).every((x) => x.categoryId === 'cat_household'));
    await repo.deleteTransaction(t.id); // deleting a recorded transaction keeps the history row
    assert.equal(await repo.captureCount('recorded'), 3);
  });

  test('Notifikasi: kategori ditebak dari nama merchant', () => {
    const cases: [string, string | null][] = [['Mie Gacoan Margonda', 'cat_food_1'], ['JANJI JIWA', 'cat_food_3'], ['ALFAMIDI', 'cat_food_2'], ['SPBU 34.164', 'cat_transport_1'], ['Secure Parking', 'cat_transport_3'],
      ['PLN PASCA', 'cat_bills_1'], ['Apotek K24', 'cat_health_1'], ['Netflix', 'cat_entertainment_1'], ['Tokopedia', 'cat_shopping'], ['MR DIY', 'cat_household_2'], ['BPJS Kesehatan', 'cat_health_3'],
      ['ShopeePay', null], ['Informasi', null], ['Budi Santoso', null], [null as any, null]];
    for (const [m, c] of cases) assert.equal(guessCategoryId(m), c, String(m));
  });

  test('Notifikasi: belajar dari keputusan pengguna', async () => {
    const { repo, bank, balance } = await setup();
    // Unclear wording: one approval is enough for the same format, two rejections to stop asking.
    await processPending(repo, fake([msg('Transaksi Rp75.000 ref 111')]));
    assert.ok(await approveCapture(repo, (await repo.listCaptures('review'))[0]));
    assert.deepEqual(await processPending(repo, fake([msg('Transaksi Rp20.000 ref 222', 20)])), { recorded: 1, review: 0 });
    for (const m of [40, 60]) { await processPending(repo, fake([msg(`Info akun Rp1${m}.000`, m)])); await repo.ignoreCapture((await repo.listCaptures('review'))[0].id); }
    assert.deepEqual(await processPending(repo, fake([msg('Info akun Rp99.000', 80)])), { recorded: 0, review: 0 });
    // A payment in progress is never learned.
    await processPending(repo, fake([msg('Pembayaran Rp5.000 ke Toko sedang diproses', 100)]));
    await approveCapture(repo, (await repo.listCaptures('review'))[0]);
    assert.deepEqual(await processPending(repo, fake([msg('Pembayaran Rp6.000 ke Toko sedang diproses', 120)])), { recorded: 0, review: 1 });
    // Renamed shop and recipient that is really an own account.
    await processPending(repo, fake([msg('Pembayaran Rp11.000 di MAKMUR 88 JKT berhasil', 140)]));
    const [t] = await repo.listTransactions({ search: 'makmur' });
    await repo.updateTransaction(t.id, { ...t, title: 'Sayur Pak Min', categoryId: 'cat_food_2' });
    await processPending(repo, fake([msg('Pembayaran Rp12.000 di MAKMUR 88 JKT berhasil', 160)]));
    assert.deepEqual((await repo.listTransactions({ search: 'pak min' })).map((x) => x.categoryId), ['cat_food_2', 'cat_food_2']);
    const jago = await repo.createAccount({ name: 'Jago', type: 'bank', openingBalance: 0 });
    await processPending(repo, fake([msg('Transfer Rp30.000 ke F MIRZA berhasil', 180)]));
    const [f] = await repo.listTransactions({ search: 'mirza' });
    await repo.updateTransaction(f.id, { ...f, type: 'transfer', categoryId: null, accountId: bank, toAccountId: jago });
    await processPending(repo, fake([msg('Transfer Rp40.000 ke F MIRZA berhasil', 200)]));
    assert.equal(await balance(jago), 70_000);
  });

  test('Notifikasi: top up yang dilaporkan bank dan e-wallet hanya tercatat sekali', async () => {
    const { repo, balance } = await setup();
    const gopay = await repo.createAccount({ name: 'GoPay', type: 'ewallet', openingBalance: 0 });
    await repo.saveNotifSource({ packageName: 'gopay', label: 'GoPay', accountId: gopay });
    await processPending(repo, fake([msg('Top up GoPay Rp50.000 berhasil'), msg('Top up GoPay Rp50.000 berhasil', 0, 'gopay')]));
    assert.equal(await balance(gopay), 50_000);
    assert.equal((await repo.listTransactions()).length, 1);
    assert.equal(await repo.captureCount('review'), 1);
  });

  test('Notifikasi: akun belum dipilih & fitur mati', async () => {
    const { repo, bank } = await setup();
    await repo.saveNotifSource({ packageName: 'bank', label: 'myBCA', accountId: null });
    assert.deepEqual(await processPending(repo, fake([msg('Pembayaran Rp15.000 di Toko berhasil')])), { recorded: 0, review: 1 });
    await repo.saveNotifSource({ packageName: 'bank', label: 'myBCA', accountId: bank });
    await repo.setSetting(ENABLED_KEY, '0');
    assert.deepEqual(await processPending(repo, fake([msg('Pembayaran Rp15.000 di Toko berhasil', 30)])), { recorded: 0, review: 0 });
  });

  test('Notifikasi: backup lama tetap bisa direstore, teks notifikasi tidak ikut backup', async () => {
    const { db, repo, bank } = await setup();
    await processPending(repo, fake([msg('Pembayaran QRIS Rp25.000 ke Kopi ABC berhasil')]));
    const file = await createBackup(db);
    assert.ok(!JSON.stringify(file).includes('QRIS Rp25.000'));
    const old = JSON.parse(JSON.stringify(file));
    old.schemaVersion = 1; delete old.data.notif_sources;
    await restoreBackup(db, parseBackup(JSON.stringify(old)).backup, 'replace');
    assert.deepEqual((await repo.listNotifSources()).map((s) => s.accountId), [bank]);
    await restoreBackup(db, parseBackup(JSON.stringify(file)).backup, 'merge');
    assert.equal((await repo.listTransactions()).length, 1);
    await repo.wipeAll();
    assert.equal((await repo.listNotifSources()).length, 0);
  });
}
