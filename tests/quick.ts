/* Quick entry: typed notes to transactions. */
import assert from 'node:assert/strict';
import type { Repo } from '../src/db/repo';
import { matchAccount, parseQuick } from '../src/domain/quickEntry';
import { guessWordCategoryId } from '../src/domain/notifParser';
import { bestHeard, planQuick, saveQuick } from '../src/services/quickEntry';

type Test = (name: string, fn: () => Promise<void> | void) => void;
const acc = (name: string, type = 'bank') => ({ id: name, name, type }) as any;
const ACC = [acc('Dompet', 'cash'), acc('BCA Tabungan'), acc('GoPay', 'ewallet'), acc('Bank Jago'), acc('DANA', 'ewallet')];
const T = '2026-10-23';

export function registerQuickTests(test: Test, fresh: () => Promise<{ db: any; repo: Repo }>) {
  test('Catat cepat: berbagai cara mengetik', () => {
    // title, amount, type, account, to, date
    const ok: [string, (string | number | null)[][]][] = [
      ['kopi 25rb', [['Kopi', 25000, 'expense', null, null, T]]], ['25rb kopi', [['Kopi', 25000, 'expense', null, null, T]]],
      ['makan siang 35k', [['Makan siang', 35000, 'expense', null, null, T]]], ['parkir 2000', [['Parkir', 2000, 'expense', null, null, T]]],
      ['bensin 100rb bca', [['Bensin', 100000, 'expense', 'BCA Tabungan', null, T]]], ['beli sabun 18.500 pakai gopay', [['Sabun', 18500, 'expense', 'GoPay', null, T]]],
      ['beli 2 roti 15rb', [['2 roti', 15000, 'expense', null, null, T]]], ['laptop 1,5jt', [['Laptop', 1500000, 'expense', null, null, T]]], ['tv 1jt 250rb', [['Tv', 1250000, 'expense', null, null, T]]],
      ['Rp 45.000 nasi padang', [['Nasi padang', 45000, 'expense', null, null, T]]], ['kos rp 1.250.000,00', [['Kos', 1250000, 'expense', null, null, T]]], ['sewa 1.500rb', [['Sewa', 1500000, 'expense', null, null, T]]],
      ['kopi 25rb, parkir 2rb', [['Kopi', 25000, 'expense', null, null, T], ['Parkir', 2000, 'expense', null, null, T]]],
      ['kopi 25rb\nroti 1,5jt jago', [['Kopi', 25000, 'expense', null, null, T], ['Roti', 1500000, 'expense', 'Bank Jago', null, T]]],
      ['kemarin makan 35k', [['Makan', 35000, 'expense', null, null, '2026-10-22']]], ['bakso 12.5rb tadi siang', [['Bakso', 12500, 'expense', null, null, T]]],
      ['listrik 350rb tgl 20', [['Listrik', 350000, 'expense', null, null, '2026-10-20']]], ['listrik 350rb tgl 28', [['Listrik', 350000, 'expense', null, null, '2026-09-28']]], ['pajak 1jt tgl 5 mei', [['Pajak', 1000000, 'expense', null, null, '2026-05-05']]],
      ['gaji 5jt bca', [['Gaji', 5000000, 'income', 'BCA Tabungan', null, T]]], ['dapat 200rb dari Andi', [['Dapat dari Andi', 200000, 'income', null, null, T]]],
      ['top up gopay 100rb dari bca', [['Top up GoPay', 100000, 'transfer', 'BCA Tabungan', 'GoPay', T]]], ['tarik tunai 300rb bca', [['Tarik tunai', 300000, 'transfer', 'BCA Tabungan', 'Dompet', T]]],
      ['dompet 150rb', [['Dompet', 150000, 'expense', null, null, T]]], ['sepatu 500rb bank jago', [['Sepatu', 500000, 'expense', 'Bank Jago', null, T]]],
    ];
    for (const [text, want] of ok) {
      const r = parseQuick(text, ACC, T);
      assert.deepEqual(r.items?.map((i) => [i.title, i.amount, i.type, i.account?.name ?? null, i.toAccount?.name ?? null, i.date]), want, `${text} -> ${r.error}`);
    }
    for (const bad of ['kopi', '25rb', 'kopi 25rb 10rb', 'top up ovo 50rb', 'tarik tunai 100rb', 'kopi 5', 'x 08123456789', 'makan 10rb tgl 40', 'kopi 25rb, teh']) assert.ok(parseQuick(bad, ACC, T).error, bad);
    assert.deepEqual(parseQuick('  ', ACC, T), { items: [], error: null });
  });

  test('Catat cepat: pencocokan akun dan kategori kata sehari-hari', () => {
    const list = [...ACC, acc('Mandiri 1'), acc('Mandiri 2')];
    assert.equal(matchAccount('go pay', list)?.id, 'GoPay'); assert.equal(matchAccount('Tunai', list)?.id, 'Dompet');
    assert.equal(matchAccount('mandiri', list), null); assert.equal(matchAccount('ovo', list), null);
    for (const [t, c] of [['Makan siang', 'cat_food_1'], ['Es teh', 'cat_food_3'], ['Telur', 'cat_food_2'], ['Ojek', 'cat_transport_2'], ['Baju', 'cat_shopping_1'], ['Kado', null]] as const) assert.equal(guessWordCategoryId(t, false), c, t);
  });

  test('Catat cepat: tersimpan, saldo benar, bisa dibatalkan, ada peringatan mirip', async () => {
    const { repo } = await fresh();
    const bca = await repo.createAccount({ name: 'BCA', type: 'bank', openingBalance: 1_000_000 });
    const bal = async (id: string) => (await repo.accountsWithBalance()).find((a) => a.id === id)!.balance;
    const p = await planQuick(repo, 'kopi 25rb, bensin 100rb bca, gaji 5jt bca, tarik tunai 300rb bca');
    assert.deepEqual(p.items.map((i) => [i.input.categoryId, i.accountName, i.toAccountName, i.similar]), [['cat_food_3', 'Dompet', null, null], ['cat_transport_1', 'BCA', null, null], ['cat_salary', 'BCA', null, null], [null, 'BCA', 'Dompet', null]]);
    assert.equal(await repo.transactionCount(), 0); // a preview stores nothing
    const ids = await saveQuick(repo, p.items);
    assert.deepEqual([await bal('acc_cash'), await bal(bca)], [275_000, 5_600_000]);
    assert.equal((await planQuick(repo, 'es kopi 25rb')).items[0].similar, 'Kopi, 10:00');
    for (const id of ids) await repo.deleteTransaction(id);
    assert.deepEqual([await bal('acc_cash'), await bal(bca)], [0, 1_000_000]);
    const broken = [...p.items.slice(0, 1), { ...p.items[1], input: { ...p.items[1].input, accountId: 'hilang' } }];
    await assert.rejects(() => saveQuick(repo, broken));
    assert.equal(await repo.transactionCount(), 0);
    assert.match((await planQuick(repo, 'top up dompet 50rb')).error!, /akun asal/);
  });

  test('Suara: tebakan pertama yang terbaca dipakai, tidak ada yang tersimpan sebelum ditekan', async () => {
    const { repo } = await fresh();
    assert.equal(await bestHeard(repo, ['kopi dulu ribu', 'kopi 20 ribu', 'kopi 25 ribu']), 'kopi 20 ribu');
    assert.equal(await bestHeard(repo, ['halo halo', 'halo']), 'halo halo'); assert.equal(await bestHeard(repo, []), '');
    assert.equal(await repo.transactionCount(), 0);
  });
}
