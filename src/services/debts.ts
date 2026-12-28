/** Debts and shared bills as ordinary rows: the money moves between a wallet and the hidden debt account. */
import type { Repo } from '../db/repo';
import { DEBT_ACCOUNT_ID, DEBT_TITLE, personName, splitShares, type DebtKind } from '../domain/debt';
import { nowTimeJakarta, todayJakarta } from '../domain/dates';
import type { NewTransactionInput } from '../domain/types';
import { ValidationError } from '../db/repo';

/** Not an income or expense: lent money is still the user's. */
export function debtInput(d: { kind: DebtKind; person: string; amount: number; accountId: string; date: string; time: string; note?: string }): NewTransactionInput {
  const out = d.kind === 'lend' || d.kind === 'repay';
  return {
    type: 'transfer', amount: d.amount, title: DEBT_TITLE[d.kind](d.person), categoryId: null, date: d.date, time: d.time, note: d.note,
    accountId: out ? d.accountId : DEBT_ACCOUNT_ID, toAccountId: out ? DEBT_ACCOUNT_ID : d.accountId, person: d.person,
  };
}

/** The user paid the whole bill: the own share is an expense, every other share is owed. First item is the own share. */
export function splitInputs(s: { title: string; total: number; people: string[]; accountId: string; categoryId: string; date: string; time: string; cash?: boolean }): NewTransactionInput[] {
  const { mine, each } = splitShares(s.total, s.people.length);
  if (each <= 0) throw new ValidationError('Nominalnya terlalu kecil untuk dibagi.');
  return [
    { type: 'expense', amount: mine, title: s.title, categoryId: s.categoryId, accountId: s.accountId, date: s.date, time: s.time, paymentMethod: s.cash ? 'cash' : null,
      note: `Patungan ${s.people.length + 1} orang, total Rp${s.total.toLocaleString('id-ID')}` },
    ...s.people.map((person) => ({ ...debtInput({ kind: 'lend', person, amount: each, accountId: s.accountId, date: s.date, time: s.time }), title: `Patungan ${s.title}: ${person}`.slice(0, 80) })),
  ];
}

/** "Budi, Ani dan Citra" -> names without repeats. */
export function parseNames(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/\s*(?:,|&|\n|\bdan\b)\s*/i)) {
    const n = personName(raw);
    if (n && !out.some((x) => x.toLowerCase() === n.toLowerCase())) out.push(n);
  }
  return out;
}

/** Closes what is left without money changing hands: a gift, booked as expense (or income when the user was let off). */
export async function forgiveDebt(repo: Repo, person: string): Promise<string> {
  const p = (await repo.debtPeople()).find((x) => x.person === person);
  if (!p || p.net === 0) throw new ValidationError('Sudah lunas.');
  const type = p.net > 0 ? 'expense' as const : 'income' as const;
  const cats = await repo.listCategories(type);
  const cat = cats.find((c) => c.id === (type === 'expense' ? 'cat_other_exp' : 'cat_other_inc')) ?? cats[0];
  if (!cat) throw new ValidationError('Belum ada kategori yang cocok.');
  return repo.createTransaction({ type, amount: Math.abs(p.net), title: type === 'expense' ? `Ikhlaskan utang ${person}` : `Utang ke ${person} dianggap lunas`,
    categoryId: cat.id, accountId: DEBT_ACCOUNT_ID, date: todayJakarta(), time: nowTimeJakarta(), person });
}
