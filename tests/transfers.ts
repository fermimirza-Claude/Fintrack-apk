/* 1.5.0: "untuk apa?" after an outgoing transfer, and named recipients. */
import assert from 'node:assert/strict';
import type { Repo } from '../src/db/repo';
import { ENABLED_KEY, processPending, syncCaptureConfig } from '../src/services/notifCapture';
import { ANSWER_SOURCE, answerTransfer, isContact, listRecipients, openQuestions, saveContact, setAskEnabled } from '../src/services/transfers';

type Test = (name: string, fn: () => Promise<void> | void) => void;
export function registerTransferTests(test: Test, fresh: () => Promise<{ db: any; repo: Repo }>) {
  const T0 = Date.UTC(2026, 9, 23, 1, 0);
  let n = 0;
  const bank = (text: string, min: number) => ({ id: `b${++n}`, packageName: 'bca', title: 'Transfer Berhasil', text, postedAt: T0 + min * 60_000 });
  const reply = (text: string, min: number, at = min + 1) => ({ id: `a${++n}`, packageName: ANSWER_SOURCE, title: `bca|${T0 + min * 60_000}`, text, postedAt: T0 + at * 60_000 });
  const run = (repo: Repo, ...items: any[]) => { let q = items; return processPending(repo, { getPending: async () => q, removePending: async (ids) => { q = q.filter((x) => !ids.includes(x.id)); }, setConfig: async () => undefined }); };
  const setup = async () => {
    const { repo } = await fresh();
    const bca = await repo.createAccount({ name: 'BCA', type: 'bank', openingBalance: 5_000_000 });
    await repo.saveNotifSource({ packageName: 'bca', label: 'BCA', accountId: bca }); await repo.setSetting(ENABLED_KEY, '1');
    return { repo, bca };
  };
  const all = async (repo: Repo) => (await repo.listTransactions({ sort: 'oldest' })).map((t) => [t.title, t.amount, t.categoryId, t.tags.join()]);

  test('Tanya transfer: jawaban dari notifikasi jadi nama dan kategori; tanpa jawaban tetap tercatat', async () => {
    const { repo } = await setup();
    const r = await run(repo, bank('Transfer Rp150.000 ke SITI AMINAH berhasil', 0), reply('sayur', 0), bank('Transfer Rp80.000 ke SITI AMINAH berhasil', 30), bank('Transfer Rp45.000 ke SITI AMINAH berhasil', 60), reply('beli token listrik', 60));
    assert.deepEqual(r, { recorded: 3, review: 0, answered: 2 });
    // The second one does not borrow "sayur" from the first.
    assert.deepEqual(await all(repo), [['Sayur (Siti Aminah)', 150_000, 'cat_food_2', 'otomatis'], ['Transfer ke SITI AMINAH', 80_000, 'cat_other_exp', 'otomatis'], ['Token listrik (Siti Aminah)', 45_000, 'cat_bills_1', 'otomatis']]);
    const q = await openQuestions(repo);
    assert.deepEqual(q.map((x) => [x.capture.amount, x.who, x.quick]), [[80_000, 'Siti Aminah', ['Beli token listrik', 'Sayur']]]);
    await answerTransfer(repo, q[0].capture, 'popok'); assert.equal((await openQuestions(repo)).length, 0);
    assert.equal((await all(repo))[1][0], 'Popok (Siti Aminah)');
    // Late answers, unknown references and empty ones do no harm.
    assert.deepEqual(await run(repo, reply('buah', 0, 90), reply('x', 999), reply('  ', 30)), { recorded: 0, review: 0, answered: 1 });
    assert.equal((await all(repo))[0][0], 'Buah (Siti Aminah)'); assert.equal(await repo.transactionCount(), 3);
  });

  test('Tanya transfer: kategori yang dikoreksi dipakai lagi; lewati, dimatikan, atau diubah sendiri tidak ditanya', async () => {
    const { repo } = await setup();
    await run(repo, bank('Transfer Rp90.000 ke SITI AMINAH berhasil', 0), reply('arisan', 0));
    const t = (await repo.listTransactions())[0]; assert.equal(t.categoryId, 'cat_other_exp');
    await repo.updateTransaction(t.id, { ...t, categoryId: 'cat_family', fee: undefined } as any).catch(async () => repo.updateTransaction(t.id, { ...t, categoryId: 'cat_shopping', fee: undefined } as any));
    const fixed = (await repo.getTransaction(t.id))!.categoryId;
    await run(repo, bank('Transfer Rp95.000 ke SITI AMINAH berhasil', 30), reply('Arisan', 30)); assert.equal((await repo.listTransactions())[0].categoryId, fixed);
    await run(repo, bank('Transfer Rp10.000 ke RUDI berhasil', 40), bank('Transfer Rp11.000 ke JOKO berhasil', 50));
    assert.equal((await openQuestions(repo)).length, 2);
    await answerTransfer(repo, (await openQuestions(repo))[0].capture, ''); assert.equal((await openQuestions(repo)).length, 1);
    const rudi = (await repo.listTransactions({ search: 'rudi' }))[0]; await repo.updateTransaction(rudi.id, { ...rudi, title: 'Servis AC', fee: undefined }); assert.equal((await openQuestions(repo)).length, 0);
    await run(repo, bank('Transfer Rp12.000 ke BAYU berhasil', 60), bank('Pembayaran QRIS Rp13.000 ke Kopi ABC berhasil', 65)); assert.equal((await openQuestions(repo)).length, 1);
    await setAskEnabled(repo, false); assert.equal((await openQuestions(repo)).length, 0);
  });

  test('Kontak Istri: nama, tag, dan total bulan ini; termasuk yang sudah tercatat', async () => {
    const { repo } = await setup();
    await run(repo, bank('Transfer Rp150.000 ke SITI AMINAH berhasil', 0), reply('sayur', 0), bank('Transfer Rp80.000 ke SITI AMINAH BCA berhasil', 30), bank('Transfer Rp20.000 ke RUDI berhasil', 40));
    const who = (await listRecipients(repo)).find((r) => r.merchant.startsWith('SITI'))!;
    await saveContact(repo, 'SITI AMINAH', 'Istri', true);
    assert.deepEqual((await all(repo)).map((x) => [x[0], x[3]]), [['Sayur (Istri)', 'otomatis,istri'], ['Transfer ke Istri', 'otomatis,istri'], ['Transfer ke RUDI', 'otomatis']]);
    await run(repo, bank('Transfer Rp70.000 ke SITI AMINAH berhasil', 60), reply('popok', 60));
    assert.deepEqual((await all(repo))[3], ['Popok (Istri)', 70_000, 'cat_food_2', 'otomatis,istri']);
    const list = await listRecipients(repo);
    assert.deepEqual([list[0].contact?.label, list[0].month, list[0].count, list.length], ['Istri', 300_000, 3, 2]); assert.ok(who);
    await saveContact(repo, 'SITI AMINAH', 'Bunda', false);
    assert.deepEqual([(await all(repo))[0][0], (await all(repo))[0][3], (await openQuestions(repo)).map((q) => q.who)], ['Sayur (Bunda)', 'otomatis,bunda', ['Rudi']]);
    await saveContact(repo, 'SITI AMINAH', '', true); assert.equal((await all(repo))[1][0], 'Transfer ke SITI AMINAH BCA'); assert.equal((await all(repo))[0][3], 'otomatis');
    assert.ok(isContact('SITI AMINAH BCA', { name: 'Siti Aminah' }) && !isContact('SITI RAHMA', { name: 'Siti Aminah' }) && !isContact(null, { name: 'x' }));
  });

  test('Tanya transfer: yang dikirim ke layanan latar belakang benar', async () => {
    const { repo, bca } = await setup();
    const jago = await repo.createAccount({ name: 'Jago', type: 'bank', openingBalance: 0 });
    await repo.setSetting('profile_name', 'Fermi Mirza');
    await run(repo, bank('Transfer Rp150.000 ke SITI AMINAH berhasil', 0), reply('sayur', 0), bank('Transfer Rp500.000 ke TABUNGAN JAGOKU berhasil', 30));
    const own = (await repo.listTransactions())[0];
    await repo.updateTransaction(own.id, { type: 'transfer', amount: 500_000, title: 'Ke Jago', categoryId: null, accountId: bca, toAccountId: jago, date: own.date, time: own.time });
    await saveContact(repo, 'SITI AMINAH', 'Istri', true);
    let got: any[] = [];
    const native: any = { setConfig: async () => undefined, setAsk: async (...a: any[]) => { got = a; }, clearAsks: async () => undefined };
    await syncCaptureConfig(repo, native);
    assert.deepEqual([got[0], got[1]], [true, false]);
    assert.deepEqual(JSON.parse(got[2]), [{ name: 'SITI AMINAH', label: 'Istri', ask: true, quick: ['Sayur'] }, { name: 'Fermi Mirza', label: '', ask: false, quick: [] }, { name: 'TABUNGAN JAGOKU', label: '', ask: false, quick: [] }]);
    await repo.setSetting('lock_enabled', '1'); await repo.setSetting('pin_hash', 'x'); await repo.setSetting(ENABLED_KEY, '0');
    await syncCaptureConfig(repo, native); assert.deepEqual([got[0], got[1]], [false, true]);
  });
}
