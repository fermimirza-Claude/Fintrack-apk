/* 1.2.0: panel notes, favourites, balance check, evening numbers. */
import assert from 'node:assert/strict';
import type { Repo } from '../src/db/repo';
import { addDays, todayJakarta } from '../src/domain/dates';
import { shortAmount } from '../src/domain/money';
import { approveCapture, ENABLED_KEY, processPending, QUICK_SOURCE, type RawNotif } from '../src/services/notifCapture';
import { saveFavorite } from '../src/services/quickEntry';
import { recordedBalance, reconcile } from '../src/services/reconcile';
import { PANEL_KEY, syncPanel, updateSnapshot } from '../src/services/panel';

type Test = (name: string, fn: () => Promise<void> | void) => void;

export function register12Tests(test: Test, fresh: () => Promise<{ db: any; repo: Repo }>) {
  const T0 = Date.UTC(2026, 9, 23, 2, 0); // 23 Oct 2026 09:00 WIB
  let n = 0;
  const note = (text: string, min = 0): RawNotif => ({ id: `q${++n}`, packageName: QUICK_SOURCE, title: '', text, postedAt: T0 + min * 60_000 });
  const native = (queue: RawNotif[]) => { const q = { queue: [...queue], getPending: async () => [...q.queue], removePending: async (ids: string[]) => { q.queue = q.queue.filter((x) => !ids.includes(x.id)); }, setConfig: async () => undefined }; return q; };

  test('Panel: catatan masuk dengan jam saat ditulis, walau catat otomatis mati', async () => {
    const { repo } = await fresh();
    const bank: RawNotif = { ...note('Pembayaran Rp10.000 di Toko berhasil'), packageName: 'bank' };
    const q = native([note('kopi 25rb, parkir 2rb'), note('kemarin bensin 100rb', 5), note('sahur 15rb', -9 * 60 - 10), bank]);
    assert.deepEqual(await processPending(repo, q), { recorded: 4, review: 0 });
    const tx = Object.fromEntries((await repo.listTransactions()).map((t) => [t.title, [t.amount, t.date, t.time, t.categoryId, t.tags.join()]]));
    assert.deepEqual(tx, { Kopi: [25000, '2026-10-23', '09:00', 'cat_food_3', 'panel'], Parkir: [2000, '2026-10-23', '09:00', 'cat_transport_3', 'panel'], Bensin: [100000, '2026-10-22', '09:05', 'cat_transport_1', 'panel'], Sahur: [15000, '2026-10-22', '23:50', 'cat_other_exp', 'panel'] });
    assert.deepEqual(q.queue.map((x) => x.packageName), ['bank']); // bank notifications stay untouched while that feature is off
  });

  test('Panel: aplikasi mati di tengah proses tidak membuat dobel; dua parkir tetap dua', async () => {
    const { repo } = await fresh();
    const a = note('kopi 25rb, parkir 2rb');
    await processPending(repo, native([a])); await processPending(repo, native([a]));
    assert.equal(await repo.transactionCount(), 2);
    assert.deepEqual(await processPending(repo, native([note('parkir 2rb', 10)])), { recorded: 1, review: 0 });
  });

  test('Panel: yang tidak terbaca atau mirip notifikasi bank menunggu di Perlu dicek', async () => {
    const { repo } = await fresh();
    await repo.saveNotifSource({ packageName: 'bank', label: 'BCA', accountId: 'acc_cash' });
    await repo.setSetting(ENABLED_KEY, '1');
    const bank: RawNotif = { ...note('Pembayaran QRIS Rp25.000 ke Kopi ABC berhasil'), packageName: 'bank' };
    assert.deepEqual(await processPending(repo, native([bank, note('kopi 25rb', 3), note('kopi 10rb 5rb', 4)])), { recorded: 1, review: 2 });
    const review = await repo.listCaptures('review');
    assert.deepEqual(review.map((r) => [r.body, r.amount]), [['kopi 10rb 5rb', 10000], ['kopi 25rb', 25000]]);
    assert.ok(await approveCapture(repo, review[1]));
    assert.equal(await repo.transactionCount(), 2);
  });

  test('Favorit: hanya yang diulang sendiri, bisa disembunyikan', async () => {
    const { repo } = await fresh();
    const D = todayJakarta();
    const buy = (title: string, amount: number, date = D, tags: string[] = [], categoryId = 'cat_food_3') => repo.createTransaction({ type: 'expense', amount, title, categoryId, accountId: 'acc_cash', date, time: '08:00', tags });
    for (let i = 0; i < 3; i++) await buy('Kopi', 25000, addDays(D, -i));
    await buy('kopi', 25000, addDays(D, 0), [], 'cat_food_1');
    await buy('Parkir', 2000); await buy('Parkir', 2000, addDays(D, -1));
    await buy('Roti', 10000); // once
    await buy('Netflix', 54000, D, ['otomatis']); await buy('Netflix', 54000, addDays(D, -30), ['otomatis']);
    await buy('Lama', 7000, addDays(D, -200)); await buy('Lama', 7000, addDays(D, -190));
    const f = await repo.favorites();
    assert.deepEqual(f.map((x) => [x.title.toLowerCase(), x.amount]), [['kopi', 25000], ['parkir', 2000]]);
    const id = await saveFavorite(repo, f[1]);
    assert.deepEqual([(await repo.getTransaction(id))!.title, (await repo.getTransaction(id))!.amount], ['Parkir', 2000]);
    await repo.hideFavorite(f[0].key);
    assert.deepEqual((await repo.favorites()).map((x) => x.title), ['Parkir']);
    await repo.updateAccount('acc_cash', { isActive: false });
    assert.equal((await repo.favorites()).length, 0);
    assert.deepEqual([25000, 1500000, 18500, 2000000, 950000, 999, 1250000].map(shortAmount), ['25rb', '1,5jt', '18.500', '2jt', '950rb', '999', '1.250.000']);
  });

  test('Cocokkan saldo: kurang, lebih, pas, kartu kredit, transaksi masa depan', async () => {
    const { repo } = await fresh();
    const bca = await repo.createAccount({ name: 'BCA', type: 'bank', openingBalance: 500_000 });
    const cc = await repo.createAccount({ name: 'Visa', type: 'credit_card', openingBalance: -200_000 });
    await repo.createTransaction({ type: 'expense', amount: 90_000, title: 'Nanti', categoryId: 'cat_food', accountId: bca, date: addDays(todayJakarta(), 3), time: '08:00' });
    assert.equal(await reconcile(repo, bca, 450_000, ''), -50_000);
    assert.equal(await reconcile(repo, bca, 450_000, ''), 0);
    assert.equal(await reconcile(repo, bca, 460_000, 'Bunga'), 10_000);
    assert.equal(await reconcile(repo, cc, -250_000, ''), -50_000);
    assert.deepEqual([await recordedBalance(repo, bca), await recordedBalance(repo, cc)], [460_000, -250_000]);
    const t = await repo.listTransactions({ search: 'penyesuaian saldo' });
    assert.ok(t.length === 2 && t.every((x) => x.type === 'expense' && x.categoryId === 'cat_other_exp'));
    await assert.rejects(() => reconcile(repo, 'hilang', 1, ''), /tidak ditemukan/);
  });

  test('Ringkasan malam: angka benar, disembunyikan bila memakai PIN', async () => {
    const { repo } = await fresh();
    const calls: any[] = [];
    const p = { setQuickPanel: async (v: boolean) => { calls.push(['panel', v]); }, setEveningSummary: async (v: boolean) => { calls.push(['summary', v]); }, setSnapshot: async (...a: any[]) => { calls.push(a); }, setAllowance: async (...a: any[]) => { calls.push(['aman', ...a]); } };
    await repo.createTransaction({ type: 'expense', amount: 30_000, title: 'A', categoryId: 'cat_food', accountId: 'acc_cash', date: todayJakarta(), time: '08:00' });
    await repo.createTransaction({ type: 'income', amount: 90_000, title: 'B', categoryId: 'cat_salary', accountId: 'acc_cash', date: todayJakarta(), time: '08:00' });
    await updateSnapshot(repo, p, false); await updateSnapshot(repo, p, true);
    await repo.setSetting(PANEL_KEY, '1'); await syncPanel(repo, p);
    assert.deepEqual(calls, [['2026-10-23', 30_000, 1, 0], ['aman', '2026-10-23', 0, 7000], ['2026-10-23', -1, 1, 0], ['aman', '2026-10-23', -1, -1], ['panel', true], ['summary', false]]);
  });
}
