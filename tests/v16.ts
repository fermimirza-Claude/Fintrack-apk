/* 1.6.0: first start, privacy text, monthly recap. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { Repo } from '../src/db/repo';
import { setClock, setMonthStartDay } from '../src/domain/dates';
import { privacyMarkdown } from '../src/domain/privacy';
import { ENABLED_KEY } from '../src/services/notifCapture';
import { accountForApp, connectApps, finishOnboarding, onboardingStep, saveBalances, saveOnboardingStep } from '../src/services/onboarding';
import { loadRecap, markRecapSeen, recapReady, shareableTitle } from '../src/services/recap';
import { loadSafe } from '../src/services/safe';

type Test = (name: string, fn: () => Promise<void> | void) => void;
export function register16Tests(test: Test, fresh: () => Promise<{ db: any; repo: Repo }>) {
  const reset = () => { setClock(() => Date.UTC(2026, 9, 23, 3, 0, 0)); setMonthStartDay(1); };

  test('Perkenalan: hanya untuk pengguna baru, dilanjutkan bila terputus', async () => {
    const a = await fresh();
    assert.equal(await onboardingStep(a.repo), 0);
    await saveBalances(a.repo, [{ name: 'Dompet', amount: 200_000 }, { name: 'BCA', amount: 1_000_000 }]); await saveOnboardingStep(a.repo, 2);
    assert.equal(await onboardingStep(a.repo), 2);
    await finishOnboarding(a.repo); assert.equal(await onboardingStep(a.repo), null);
    const b = await fresh(); // somebody who updates from an older version
    await b.repo.createTransaction({ type: 'expense', amount: 1000, title: 'A', categoryId: 'cat_food', accountId: 'acc_cash', date: '2026-10-20', time: '08:00' });
    assert.equal(await onboardingStep(b.repo), null); assert.equal(await b.repo.getSetting('onboarded'), '1');
    const c = await fresh(); await c.repo.updateAccount('acc_cash', { openingBalance: 5000 }); assert.equal(await onboardingStep(c.repo), null);
  });

  test('Perkenalan: saldo diperbarui tanpa akun dobel, aplikasi dipasangkan ke akunnya', async () => {
    const { repo } = await fresh();
    await saveBalances(repo, [{ name: 'Dompet', amount: 100_000 }, { name: 'BCA', amount: 900_000 }]);
    await saveBalances(repo, [{ name: 'Dompet', amount: 150_000 }, { name: 'BCA', amount: 1_650_000 }]);
    assert.deepEqual((await repo.listAccounts()).map((a) => [a.name, a.type, a.openingBalance]), [['Dompet', 'cash', 150_000], ['BCA', 'bank', 1_650_000]]);
    assert.equal((await loadSafe(repo)).left, 200_000); // 1.8 million over 9 days
    const acc = [{ name: 'BCA' }, { name: 'Mandiri' }, { name: 'BRI' }, { name: 'BNI' }, { name: 'DANA' }];
    for (const [l, n] of [['BCA mobile', 'BCA'], ['myBCA', 'BCA'], ["Livin' by Mandiri", 'Mandiri'], ['BRImo', 'BRI'], ['wondr by BNI', 'BNI'], ['DANA', 'DANA'], ['Jago', undefined]] as const) assert.equal(accountForApp(l, acc)?.name, n, l);
    await connectApps(repo, [{ packageName: 'bca', label: 'BCA mobile' }, { packageName: 'jago', label: 'Jago' }]);
    await connectApps(repo, [{ packageName: 'bca', label: 'BCA mobile' }, { packageName: 'jago', label: 'Jago' }]);
    const src = await repo.listNotifSources(); const names = Object.fromEntries((await repo.listAccounts()).map((a) => [a.id, a.name]));
    assert.deepEqual(src.map((s) => [s.packageName, names[s.accountId!]]), [['bca', 'BCA'], ['jago', 'Jago']]); assert.equal((await repo.listAccounts()).length, 3);
    assert.equal(await repo.getSetting(ENABLED_KEY), '1');
    await connectApps(repo, []); assert.equal((await repo.listNotifSources()).length, 0); assert.equal(await repo.getSetting(ENABLED_KEY), '0');
  });

  test('Rekap: angka benar, nama orang tidak ikut, pembanding hanya bila bulan lalu lengkap', async () => {
    const { repo } = await fresh();
    const add = (title: string, amount: number, date: string, extra: any = {}) => repo.createTransaction({ type: 'expense', amount, title, categoryId: 'cat_food', accountId: 'acc_cash', date, time: '08:00', ...extra });
    try {
      for (const [d, n] of [['2026-09-02', 'kopi'], ['2026-09-05', 'Kopi'], ['2026-09-09', 'Kopi (Istri)'], ['2026-09-12', 'Transfer ke SITI AMINAH'], ['2026-09-12', 'Transfer ke SITI AMINAH'], ['2026-09-13', 'Transfer ke SITI AMINAH'], ['2026-09-13', 'Transfer ke SITI AMINAH']] as const) await add(n, 10_000, d, d === '2026-09-05' ? { tags: ['otomatis'] } : {});
      await add('Bensin', 30_000, '2026-09-20', { categoryId: 'cat_transport' }); await add('Bensin', 0 + 100_000, '2026-09-26', { categoryId: 'cat_transport' });
      let r = await loadRecap(repo, '2026-09');
      assert.deepEqual([r.count, r.auto, r.total, r.top, r.partial, r.change, r.busiest], [9, 1, 200_000, { name: 'Kopi', count: 3 }, false, null, 'Sabtu']);
      assert.deepEqual(r.categories.map((c) => [c.percent, c.amount]), [[65, 130_000], [35, 70_000]]);
      assert.equal(r.freeDays, 29 - 7); // recorded since 2 Sep, seven days with spending
      await add('Kopi', 80_000, '2026-10-10'); r = await loadRecap(repo, '2026-10');
      assert.deepEqual([r.partial, r.to, r.change, r.top], [true, '2026-10-23', -20, null]); // 80 against 100 thousand up to 23 Sep
      assert.equal(await recapReady(repo), null); // day 23
      setClock(() => Date.UTC(2026, 9, 3, 3)); assert.equal(await recapReady(repo), '2026-09');
      await markRecapSeen(repo, '2026-08'); assert.equal(await recapReady(repo), '2026-09'); await markRecapSeen(repo, '2026-09'); assert.equal(await recapReady(repo), null);
    } finally { reset(); }
    for (const t of ['Transfer ke Budi', 'Patungan makan: Budi', 'Bayar utang ke Budi', 'Budi bayar utang', 'Penyesuaian saldo', 'VA 88081234567', 'A']) assert.equal(shareableTitle(t), null, t);
    assert.equal(shareableTitle('Sayur (Istri)'), 'Sayur'); assert.equal((await loadRecap((await fresh()).repo, '2026-10')).count, 0);
  });

  test('Kebijakan privasi: PRIVASI.md sama dengan yang tampil di aplikasi', () => {
    if (process.env.WRITE_PRIVACY) writeFileSync('PRIVASI.md', privacyMarkdown());
    assert.ok(existsSync('PRIVASI.md')); assert.equal(readFileSync('PRIVASI.md', 'utf8'), privacyMarkdown());
  });
}
