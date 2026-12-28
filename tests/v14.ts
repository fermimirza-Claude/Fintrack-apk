/* 1.4.0: payday months, safe to spend, goals, debts, shared bills, receipts, automatic backup. */
import assert from 'node:assert/strict';
import type { Repo } from '../src/db/repo';
import { cycleMonth, monthRange, setClock, setMonthStartDay, todayJakarta } from '../src/domain/dates';
import { DEBT_ACCOUNT_ID, readDebt, readSplit, splitShares } from '../src/domain/debt';
import { previousPeriod, resolvePeriod } from '../src/domain/periods';
import { lastAmount, readReceipt, type OcrLine } from '../src/domain/receipt';
import { fillBuckets, makeBuckets } from '../src/domain/analytics';
import { createBackup, parseBackup, restoreBackup } from '../src/services/backup';
import { backupNotice, DATE_KEY, DIR_KEY, ERROR_KEY, runAutoBackup, SHARED_KEY, snoozeBackup, type BackupFolder } from '../src/services/autoBackup';
import { loadDashboard } from '../src/services/dashboard';
import { forgiveDebt, parseNames } from '../src/services/debts';
import { planQuick, saveQuick } from '../src/services/quickEntry';
import { processPending, QUICK_SOURCE } from '../src/services/notifCapture';
import { LIMIT_KEY, loadGoals, loadSafe } from '../src/services/safe';

type Test = (name: string, fn: () => Promise<void> | void) => void;
/** Plain rows, one per line, as a clean photo would give. "a | b" are two pieces at the same height. */
export const lines = (text: string): OcrLine[] => text.trim().split('\n').flatMap((row, i) => row.split('|').map((t, k) => ({ text: t.trim(), left: 10 + k * 200, right: 180 + k * 200, top: i * 30 + k * 4, bottom: i * 30 + 22 + k * 4 })));

export function register14Tests(test: Test, fresh: () => Promise<{ db: any; repo: Repo }>) {
  const D = todayJakarta(); // 2026-10-23
  const reset = () => { setClock(() => Date.UTC(2026, 9, 23, 3, 0, 0)); setMonthStartDay(1); };
  const buy = (repo: Repo, amount: number, date = D, accountId = 'acc_cash', extra: any = {}) => repo.createTransaction({ type: 'expense', amount, title: 'Belanja', categoryId: 'cat_food', accountId, date, time: '08:00', ...extra });

  test('Gajian: periode, pembanding, dan ember bulanan mengikuti tanggal mulai', () => {
    try {
      assert.deepEqual(monthRange('2026-02'), { from: '2026-02-01', to: '2026-02-28' });
      setMonthStartDay(25);
      assert.deepEqual(monthRange('2026-10'), { from: '2026-09-25', to: '2026-10-24' });
      assert.deepEqual(monthRange('2027-01'), { from: '2026-12-25', to: '2027-01-24' });
      assert.deepEqual(['2026-10-24', '2026-10-25', '2026-12-31'].map(cycleMonth), ['2026-10', '2026-11', '2027-01']);
      assert.deepEqual(resolvePeriod('this_month'), { preset: 'this_month', from: '2026-09-25', to: '2026-10-24' });
      assert.deepEqual(resolvePeriod('last_month'), { preset: 'last_month', from: '2026-08-25', to: '2026-09-24' });
      assert.deepEqual(resolvePeriod('last_3_months'), { preset: 'last_3_months', from: '2026-07-25', to: '2026-10-24' });
      assert.deepEqual(previousPeriod({ from: '2026-07-25', to: '2026-10-24' }), { from: '2026-04-25', to: '2026-07-24' });
      const b = fillBuckets(makeBuckets('2026-08-25', '2026-10-24', 'month'), [{ date: '2026-09-24', income: 0, expense: 5 }, { date: '2026-09-25', income: 7, expense: 0 }], 'month');
      assert.deepEqual(b.map((x) => [x.key, x.from, x.to, x.income, x.expense]), [['2026-09', '2026-08-25', '2026-09-24', 0, 5], ['2026-10', '2026-09-25', '2026-10-24', 7, 0]]);
      setMonthStartDay(5);
      assert.deepEqual(monthRange('2026-10'), { from: '2026-10-05', to: '2026-11-04' }); assert.equal(cycleMonth('2026-10-04'), '2026-09');
      setMonthStartDay(99); assert.equal(cycleMonth('2026-10-04'), '2026-10');
      // Every day belongs to exactly the month whose range contains it.
      for (let s = 1; s <= 28; s++) { setMonthStartDay(s); for (const d of ['2026-01-01', '2026-02-28', '2028-02-29', '2026-12-31', '2026-06-15', '2026-06-16']) { const r = monthRange(cycleMonth(d)); assert.ok(r.from <= d && d <= r.to, `${s} ${d}`); } }
    } finally { reset(); }
  });

  test('Gajian: anggaran dan dashboard memakai periode yang sama', async () => {
    const { repo } = await fresh();
    try {
      setMonthStartDay(25);
      await buy(repo, 10_000, '2026-09-24'); await buy(repo, 20_000, '2026-09-25'); await buy(repo, 30_000, D);
      await repo.upsertBudget('2026-10', 'cat_food', 100_000);
      assert.equal((await repo.budgetStatuses('2026-10'))[0].spent, 50_000);
      const d = await loadDashboard(repo);
      assert.deepEqual([d.expense, d.monthFrom, d.month], [50_000, '2026-09-25', '2026-10']);
    } finally { reset(); }
  });

  test('Aman dibelanjakan: tagihan, kartu, tabungan, target, batas, dan sisa hari', async () => {
    const { repo } = await fresh();
    const bca = await repo.createAccount({ name: 'BCA', type: 'bank', openingBalance: 2_000_000 });
    const tab = await repo.createAccount({ name: 'Tabungan', type: 'savings', openingBalance: 9_000_000 });
    const cc = await repo.createAccount({ name: 'Visa', type: 'credit_card', openingBalance: -200_000 });
    let s = await loadSafe(repo); // 23–31 Oct = 9 days
    assert.deepEqual([s.daysLeft, s.free, s.perDay, s.left], [9, 1_800_000, 200_000, 200_000]);
    const rule = (o: any) => repo.saveRecurring({ type: 'expense', amount: 360_000, title: 'Listrik', categoryId: 'cat_bills', accountId: bca, frequency: 'monthly', interval: 1, startDate: '2026-10-28', autoPost: false, remind: false, ...o });
    const id = await rule({});
    await rule({ title: 'Nabung', type: 'transfer', categoryId: null, toAccountId: tab, amount: 90_000 });
    await rule({ title: 'Bayar kartu', type: 'transfer', categoryId: null, toAccountId: cc, amount: 200_000 });
    await rule({ title: 'Bulan depan', startDate: '2026-11-02' });
    s = await loadSafe(repo);
    assert.deepEqual([s.bills, s.moves, s.free, s.perDay], [360_000, 90_000, 1_350_000, 150_000]);
    // Spending today lowers what is left today, not the daily amount.
    await buy(repo, 50_000, D, bca); await buy(repo, 20_000, D, cc);
    s = await loadSafe(repo);
    assert.deepEqual([s.spentToday, s.perDay, s.left, s.next], [70_000, 150_000, 80_000, 160_000]);
    // Paying the scheduled bill changes nothing: it was already set aside, and its date (28 Oct) is still ahead.
    await repo.postRecurringNow(id);
    assert.deepEqual([(await loadSafe(repo)).left, (await loadSafe(repo)).bills], [80_000, 360_000]);
    await repo.setSetting(LIMIT_KEY, '700000'); // 70 spent, 360 still to pay -> 270 left
    s = await loadSafe(repo);
    assert.deepEqual([s.limited, s.free, s.perDay, s.left], [true, 270_000, 37_000, 0]);
    await repo.deleteSetting(LIMIT_KEY);
    await buy(repo, 5_000_000, D, bca);
    s = await loadSafe(repo);
    assert.ok(s.free < 0); assert.deepEqual([s.left, s.next], [0, 0]);
  });

  test('Target: sisihkan, tenggat, akun khusus, dan pengaruhnya ke aman belanja', async () => {
    const { repo } = await fresh();
    const bca = await repo.createAccount({ name: 'BCA', type: 'bank', openingBalance: 3_000_000 });
    const dana = await repo.createAccount({ name: 'Dana darurat', type: 'savings', openingBalance: 0 });
    const g = await repo.saveGoal({ name: 'Liburan', target: 1_200_000, targetDate: '2026-12-20', accountId: null }); // Oct, Nov, Dec
    let v = (await loadGoals(repo))[0];
    assert.deepEqual([v.perMonth, v.dueNow, v.percent], [400_000, 400_000, 0]);
    assert.equal((await loadSafe(repo)).free, 2_600_000);
    await repo.addGoalEntry(g, 300_000);
    v = (await loadGoals(repo))[0];
    assert.deepEqual([v.saved, v.dueNow, v.percent], [300_000, 100_000, 25]);
    assert.equal((await loadSafe(repo)).free, 2_600_000); // set aside instead of due: same freedom
    await assert.rejects(() => repo.addGoalEntry(g, -300_001), /lebih besar/);
    await repo.addGoalEntry(g, -100_000); assert.equal((await loadGoals(repo))[0].saved, 200_000);
    await repo.deleteGoal(g); assert.equal((await loadSafe(repo)).free, 3_000_000);
    await repo.saveGoal({ name: 'Darurat', target: 600_000, targetDate: '2026-11-30', accountId: dana });
    await assert.rejects(() => repo.saveGoal({ name: 'Dobel', target: 1, targetDate: null, accountId: dana }), /sudah dipakai/);
    await repo.createTransaction({ type: 'transfer', amount: 300_000, title: 'Nabung', categoryId: null, accountId: bca, toAccountId: dana, date: D, time: '08:00' });
    v = (await loadGoals(repo))[0];
    assert.deepEqual([v.saved, v.dueNow, (await loadSafe(repo)).free], [300_000, 0, 2_700_000]);
    await repo.saveGoal({ id: v.id, name: 'Darurat', target: 600_000, targetDate: '2026-10-01', accountId: dana });
    assert.deepEqual([(await loadGoals(repo))[0].late, (await loadGoals(repo))[0].dueNow], [true, 0]);
  });

  test('Utang: kalimat dibaca benar, belanja biasa tidak ikut terbaca', () => {
    for (const [t, kind, person] of [['budi pinjam', 'lend', 'Budi'], ['tadi si budi pinjam uang', 'lend', 'Budi'], ['kak ani ngutang', 'lend', 'Kak Ani'], ['pinjamin budi', 'lend', 'Budi'], ['kasih pinjam ke pak jono', 'lend', 'Pak Jono'],
      ['aku pinjam ke budi', 'borrow', 'Budi'], ['ngutang sama ani', 'borrow', 'Ani'], ['pinjam uang dari budi', 'borrow', 'Budi'], ['bayar utang ke budi', 'repay', 'Budi'], ['balikin uang ani', 'repay', 'Ani'], ['lunasin utang budi', 'repay', 'Budi'],
      ['budi bayar utang', 'repaid', 'Budi'], ['ani balikin uang', 'repaid', 'Ani'], ['budi balikin', 'repaid', 'Budi'], ['rina udah bayar utang', 'repaid', 'Rina']] as const) assert.deepEqual(readDebt(t), { kind, person }, t);
    for (const t of ['kopi', 'pinjam buku', 'bayar cicilan', 'bayar listrik', 'makan sama budi', 'pinjam', 'utang', 'aku pinjam', 'beli buku utang', 'bayar parkir budi']) assert.equal(readDebt(t), null, t);
    assert.deepEqual(readSplit('makan patungan sama budi dan ani'), { title: 'makan', people: ['Budi', 'Ani'] });
    assert.deepEqual(readSplit('makan dibagi 3 sama budi, ani'), { title: 'makan', people: ['Budi', 'Ani'] });
    assert.deepEqual(readSplit('patungan makan malam sama budi'), { title: 'makan malam', people: ['Budi'] });
    assert.ok('error' in readSplit('makan dibagi 4 sama budi')!); assert.ok('error' in readSplit('makan patungan')!);
    assert.deepEqual(readSplit('makan dibagi 4 sama budi rina dan mbak sari'), { title: 'makan', people: ['Budi', 'Rina', 'Mbak Sari'] });
    assert.deepEqual(readSplit('makan patungan sama mbak sari dan budi'), { title: 'makan', people: ['Mbak Sari', 'Budi'] });
    assert.ok('error' in readSplit('makan patungan sama budi rina dan dewi')!);
    assert.equal(readSplit('makan sama budi'), null); assert.equal(readSplit('bagi rapor'), null);
    for (const [t, n] of [[100_000, 2], [100_001, 2], [10, 3]]) { const s = splitShares(t, n); assert.equal(s.mine + s.each * n, t); }
    assert.deepEqual(parseNames('budi, Ani dan budi\ncitra'), ['Budi', 'Ani', 'Citra']);
  });

  test('Utang: saldo, laporan, lunas, ikhlas, dan hapus transaksi', async () => {
    const { repo } = await fresh();
    await repo.updateAccount('acc_cash', { openingBalance: 1_000_000 });
    const say = async (t: string) => { const p = await planQuick(repo, t); assert.equal(p.error, null, t); return saveQuick(repo, p.items); };
    const cash = async () => (await repo.accountsWithBalance())[0].balance;
    const net = async () => Object.fromEntries((await repo.debtPeople()).map((p) => [p.person, p.net]));
    await say('Budi pinjam 200 ribu terus kopi 25 ribu');
    assert.deepEqual([await cash(), await repo.totalBalance(), (await repo.totals(D, D)).expense, await net()], [775_000, 975_000, 25_000, { Budi: 200_000 }]);
    await say('budi bayar utang 50 ribu'); assert.deepEqual([await cash(), (await net()).Budi, (await repo.totals(D, D)).income], [825_000, 150_000, 0]);
    await say('makan 300 ribu patungan sama Budi dan Ani terus parkir 2 ribu');
    assert.deepEqual([await cash(), await net(), (await repo.totals(D, D)).expense], [523_000, { Budi: 250_000, Ani: 100_000 }, 127_000]);
    await say('aku pinjam ke Citra 80 ribu'); assert.equal((await net()).Citra, -80_000);
    const d = await loadDashboard(repo);
    assert.deepEqual([d.receivable, d.liabilities, d.assets + d.liabilities === d.balance], [350_000, -80_000, true]);
    // The hidden account never shows up as a choice.
    assert.ok(!(await repo.listAccounts()).some((a) => a.id === DEBT_ACCOUNT_ID));
    // Without a recorded debt these are ordinary entries.
    const plain = await planQuick(repo, 'bayar utang ke bank 500rb, doni bayar utang 10rb');
    assert.deepEqual(plain.items.map((i) => [i.input.type, i.input.person]), [['expense', undefined], ['income', undefined]]);
    await forgiveDebt(repo, 'Budi'); assert.equal((await net()).Budi, 0);
    await assert.rejects(() => forgiveDebt(repo, 'Budi'), /lunas/);
    await forgiveDebt(repo, 'Citra'); assert.equal((await net()).Citra, 0);
    const lent = (await repo.debtHistory('Ani'))[0];
    await assert.rejects(() => repo.duplicateTransaction(lent.id), /Utang/);
    await repo.deleteTransaction(lent.id); assert.equal((await net()).Ani, undefined);
    assert.equal((await planQuick(repo, 'makan 90rb patungan sama Budi, Ani')).items.length, 3);
    // Same rules for notes from the notification panel.
    const q: any = { queue: [{ id: 'p', packageName: QUICK_SOURCE, title: '', text: 'Ani pinjam 40rb', postedAt: Date.UTC(2026, 9, 23, 2, 0) }], getPending: async () => q.queue, removePending: async () => { q.queue = []; }, setConfig: async () => undefined };
    assert.equal((await processPending(repo, q)).recorded, 1); assert.equal((await net()).Ani, 40_000);
  });

  test('Backup: utang dan target ikut, file lama tetap bisa dipulihkan', async () => {
    const { repo, db } = await fresh();
    await saveQuick(repo, (await planQuick(repo, 'Budi pinjam 200rb')).items);
    const g = await repo.saveGoal({ name: 'HP', target: 500_000, targetDate: null, accountId: null }); await repo.addGoalEntry(g, 70_000);
    await repo.setSetting(DIR_KEY, 'content://x');
    const text = JSON.stringify(await createBackup(db));
    assert.ok(!text.includes('content://x'));
    const b = await fresh();
    await b.repo.setSetting(DIR_KEY, 'content://mine');
    await restoreBackup(b.db, parseBackup(text).backup, 'replace');
    assert.deepEqual([(await b.repo.debtPeople())[0].net, (await loadGoals(b.repo))[0].saved, await b.repo.getSetting(DIR_KEY)], [200_000, 70_000, 'content://mine']);
    await restoreBackup(b.db, parseBackup(text).backup, 'merge'); assert.equal((await b.repo.debtPeople())[0].net, 200_000);
    const old = JSON.parse(text); for (const t of ['debt_entries', 'goals', 'goal_entries']) delete old.data[t]; old.schemaVersion = 3;
    await restoreBackup(b.db, parseBackup(JSON.stringify(old)).backup, 'replace'); assert.equal((await b.repo.listGoals()).length, 0);
    const bad = JSON.parse(text); bad.data.debt_entries.push({ tx_id: 'hilang', person: 'X' }); bad.data.goal_entries.push({ id: 'z', goal_id: 'hilang', amount: 1, date: D, created_at: '' });
    await restoreBackup(b.db, parseBackup(JSON.stringify(bad)).backup, 'replace');
    await b.repo.wipeAll(); assert.equal((await b.repo.debtPeople()).length + (await b.repo.listGoals()).length, 0);
  });

  test('Backup otomatis: sekali sehari, 14 hari disimpan, gagal terlihat, data kosong tidak menimpa', async () => {
    const { repo } = await fresh();
    const files = new Map<string, string>(); let broken = false; let n = 0;
    files.set('u/catatan.json', 'punya orang');
    const folder: BackupFolder = {
      write: async (_d, name, text) => { const uri = `u${++n}/${name}`; files.set(uri, broken ? text.slice(0, 50) : text); return uri; },
      read: async (u) => files.get(u)!, remove: async (u) => { files.delete(u); }, list: async () => [...files.keys()].map((uri) => ({ uri, name: uri.slice(uri.indexOf('/') + 1) })),
    };
    try {
      assert.equal(await runAutoBackup(repo, folder), 'skipped');
      await repo.setSetting(DIR_KEY, 'dir'); assert.equal(await runAutoBackup(repo, folder), 'skipped'); // nothing recorded yet
      await buy(repo, 1000);
      assert.equal(await runAutoBackup(repo, folder), 'done'); assert.equal(await runAutoBackup(repo, folder), 'skipped');
      assert.equal(await runAutoBackup(repo, folder, true), 'done'); assert.equal(files.size, 2); // same day replaced
      for (let d = 24; d < 24 + 20; d++) { setClock(() => Date.UTC(2026, 9, d, 3)); assert.equal(await runAutoBackup(repo, folder), 'done'); }
      assert.equal(files.size, 15); assert.ok(files.has('u/catatan.json'));
      broken = true; setClock(() => Date.UTC(2026, 10, 20, 3));
      assert.equal(await runAutoBackup(repo, folder), 'failed'); assert.equal(files.size, 15);
      assert.equal((await backupNotice(repo))?.kind, 'failed'); assert.ok(await repo.getSetting(ERROR_KEY));
      broken = false; assert.equal(await runAutoBackup(repo, folder), 'done'); assert.equal(await backupNotice(repo), null); // too few records to nag
      for (let i = 0; i < 10; i++) await buy(repo, 1000 + i, todayJakarta());
      assert.deepEqual(await backupNotice(repo), { kind: 'share', days: null });
      await repo.setSetting(SHARED_KEY, todayJakarta()); assert.equal(await backupNotice(repo), null);
      setClock(() => Date.UTC(2026, 11, 5, 3)); assert.deepEqual(await backupNotice(repo), { kind: 'share', days: 15 });
      await snoozeBackup(repo); assert.equal(await backupNotice(repo), null);
      await repo.deleteSetting(DIR_KEY); setClock(() => Date.UTC(2027, 0, 5, 3)); assert.equal((await backupNotice(repo))?.kind, 'setup');
      assert.ok(await repo.getSetting(DATE_KEY));
    } finally { reset(); }
  });

  test('Struk: total, toko, dan tanggal; yang tidak jelas dikosongkan', () => {
    const R = (t: string) => { const r = readReceipt(lines(t), D); return [r.total, r.store, r.date]; };
    assert.deepEqual(R('INDOMARET\nJL. MARGONDA RAYA NO 10\nNPWP 01.234.567.8-901\n21.10.26-18:22/2.0.45/T123\nSUSU UHT 1L | 2 | 18.500 | 37,000\nROTI TAWAR | 1 | 16.000 | 16,000\nHARGA JUAL : | 53,000\nTOTAL : | 53,000\nTUNAI : | 100,000\nKEMBALI : | 47,000\nPPN DPP= 47,748 PPN= 5,252'), [53_000, 'Indomaret', '2026-10-21']);
    assert.deepEqual(R('Kopi Kenangan Senja\nJl. Kenari 5\n22/10/2026 09:14\nEs Kopi Susu | 25.000\nSubtotal | 25.000\nPB1 10% | 2.500\nGrand Total | Rp27.500\nQRIS | 27.500'), [27_500, 'Kopi Kenangan Senja', '2026-10-22']);
    assert.deepEqual(R('*** ALFAMART ***\nTotal Item | 5\nTotal Belanja | 81.300\nTotal Disc | 5.000\nTunai | 100.000\nKembalian | 18.700\nTgl. 20-10-2026'), [81_300, 'Alfamart', '2026-10-20']);
    assert.deepEqual(R('WARUNG BU SRI\nNasi rames | 18.000\nTunai | 50.000\nKembali | 32.000'), [18_000, 'Warung Bu Sri', null]);
    assert.deepEqual(R('SPBU 34.16406\nPertalite\nTotal Harga\nRp. 100.000\nTanggal 19 Okt 2026'), [100_000, 'Pertalite', '2026-10-19']);
    assert.deepEqual(R('Nasi goreng 20.000\nEs teh 5.000'), [null, null, null]);
    assert.deepEqual(R('TOKO MAJU\nTOTAL 45.0O0\n23/12/2029'), [45_000, 'Toko Maju', null]);
    for (const [t, n] of [['Rp 1.250.000,00', 1_250_000], ['TOTAL 25 000', 25_000], ['12/10/2026', null], ['0812-3456-7890', null], ['x 3', null]] as const) assert.equal(lastAmount(t), n, t);
  });
}
