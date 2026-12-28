/* Dictated sentences, several purchases at once. */
import assert from 'node:assert/strict';
import { parseQuick } from '../src/domain/quickEntry';
import { wordsToNumbers } from '../src/domain/spoken';

type Test = (name: string, fn: () => Promise<void> | void) => void;
const acc = (name: string, type = 'bank') => ({ id: name, name, type }) as any;
const ACC = [acc('Dompet', 'cash'), acc('BCA'), acc('GoPay', 'ewallet')];
const T = '2026-10-23';
const Y = '2026-10-22';

// [title, amount, account?, date?]
type Want = [string, number, string?, string?][];
export const SPOKEN: [string, Want][] = [
  ['kopi 25.000 parkir 2000', [['Kopi', 25000], ['Parkir', 2000]]],
  ['kopi 25.000 sama parkir 2.000', [['Kopi', 25000], ['Parkir', 2000]]],
  ['kopi 25 ribu terus parkir 2 ribu terus bensin 100 ribu', [['Kopi', 25000], ['Parkir', 2000], ['Bensin', 100000]]],
  ['tadi aku beli kopi dua puluh lima ribu, terus parkir dua ribu, sama makan siang tiga puluh lima ribu', [['Kopi', 25000], ['Parkir', 2000], ['Makan siang', 35000]]],
  ['kopi dua puluh lima ribu parkir dua ribu lima ratus bensin seratus ribu', [['Kopi', 25000], ['Parkir', 2500], ['Bensin', 100000]]],
  ['Kopi 25.000. Parkir 2.000. Makan 30.000.', [['Kopi', 25000], ['Parkir', 2000], ['Makan', 30000]]],
  ['bensin 100 ribu pakai BCA parkir 2 ribu', [['Bensin', 100000, 'BCA'], ['Parkir', 2000]]],
  ['bensin 100 ribu BCA terus kopi 25 ribu pakai GoPay', [['Bensin', 100000, 'BCA'], ['Kopi', 25000, 'GoPay']]],
  ['kopi 25 ribu parkir 2 ribu semuanya pakai GoPay', [['Kopi', 25000, 'GoPay'], ['Parkir', 2000, 'GoPay']]],
  ['kemarin makan 30 ribu terus bensin 50 ribu', [['Makan', 30000, , Y], ['Bensin', 50000, , Y]]],
  ['kemarin makan 30 ribu terus tadi pagi kopi 20 ribu', [['Makan', 30000, , Y], ['Kopi', 20000]]],
  ['nasi goreng sama es teh 28 ribu terus parkir 2 ribu', [['Nasi goreng sama es teh', 28000], ['Parkir', 2000]]],
  ['25 ribu buat kopi 2 ribu buat parkir', [['Kopi', 25000], ['Parkir', 2000]]],
  ['makan 35 ribu di warteg terus parkir 2 ribu', [['Makan di warteg', 35000], ['Parkir', 2000]]],
  ['kopi 25 ribu parkir 2 ribu total 27 ribu', [['Kopi', 25000], ['Parkir', 2000]]],
  ['laptop satu setengah juta mouse seratus lima puluh ribu', [['Laptop', 1500000], ['Mouse', 150000]]],
  ['parkir goceng gorengan ceban', [['Parkir', 5000], ['Gorengan', 10000]]],
  ['dua roti dua puluh ribu dua kopi lima puluh ribu', [['Dua roti', 20000], ['Dua kopi', 50000]]],
  ['tadi siang aku makan bakso seharga 20 ribu', [['Makan bakso', 20000]]],
  ['belanja sejuta dua ratus ribu, listrik 350 ribu', [['Belanja', 1200000], ['Listrik', 350000]]],
  ['habis makan 40 ribu dan jajan 15 ribu dan parkir 3 ribu', [['Makan', 40000], ['Jajan', 15000], ['Parkir', 3000]]],
  ['tadi sarapan bubur 15 ribu, siangnya makan padang 32 ribu, sorenya kopi 22 ribu', [['Sarapan bubur', 15000], ['Makan padang', 32000], ['Kopi', 22000]]],
  ['galon dua puluh ribu gas dua puluh dua ribu telur tiga puluh ribu', [['Galon', 20000], ['Gas', 22000], ['Telur', 30000]]],
  ['top up GoPay 100 ribu dari BCA terus kopi 25 ribu', [['Top up GoPay', 100000, 'BCA'], ['Kopi', 25000]]],
  ['tol 12 ribu 500 terus bensin 200 ribu', [['Tol', 12500], ['Bensin', 200000]]],
];

export function registerSpokenTests(test: Test) {
  test('Suara: angka dalam kata', () => {
    for (const [s, want] of [['dua puluh lima ribu', '25000'], ['seratus dua puluh lima ribu lima ratus', '125500'], ['sebelas ribu', '11000'], ['lima belas ribu', '15000'], ['satu juta dua ratus lima puluh ribu', '1250000'],
      ['setengah juta', '500000'], ['dua setengah juta', '2500000'], ['2 setengah juta', '2,5 juta'], ['seribu', '1000'], ['dua ratus ribu', '200000'], ['lima ratus', '500'], ['dua kopi', 'dua kopi'], ['Toko Tiga Saudara', 'Toko Tiga Saudara'], ['tiga puluh ribu tiga roti', '30000 tiga roti']]) assert.equal(wordsToNumbers(s), want, s);
  });

  test(`Suara: ${SPOKEN.length} kalimat dengan satu atau banyak belanja`, () => {
    const wrong = SPOKEN.map(([t, want]) => {
      const r = parseQuick(t, ACC, T);
      const got = r.items?.map((i) => [i.title, i.amount, i.account?.name ?? '', i.date]);
      const exp = want.map((w) => [w[0], w[1], w[2] ?? '', w[3] ?? T]);
      return JSON.stringify(got) === JSON.stringify(exp) ? null : { t, got: got ?? r.error };
    }).filter(Boolean);
    assert.deepEqual(wrong, []);
  });

  test('Suara: yang meragukan ditolak, bukan ditebak', () => {
    for (const t of ['kopi 25 ribu parkir 2 ribu total 30 ribu', 'kopi 25 ribu 30 ribu', 'kopi terus parkir', 'kopi 25 ribu terus parkir']) {
      const r = parseQuick(t, ACC, T);
      assert.ok(r.error, `${t}: ${JSON.stringify(r.items?.map((i) => [i.title, i.amount]))}`);
    }
  });
}
