/** Turns typed notes into ready-to-save transactions, shown to the user before anything is stored. */
import type { Repo } from '../db/repo';
import type { NewTransactionInput } from '../domain/types';
import { nowTimeJakarta, todayJakarta } from '../domain/dates';
import { guessWordCategoryId } from '../domain/notifParser';
import { parseQuick } from '../domain/quickEntry';

export interface QuickPlanItem {
  input: NewTransactionInput;
  accountName: string;
  toAccountName: string | null;
  categoryName: string | null;
  /** Something already recorded that looks like the same payment. */
  similar: string | null;
}
export type QuickPlan = { items: QuickPlanItem[]; error: string | null };

const DUPLICATE_MINUTES = 60;
const minutes = (t: string) => parseInt(t.slice(0, 2), 10) * 60 + parseInt(t.slice(3), 10);

export async function planQuick(repo: Repo, text: string): Promise<QuickPlan> {
  if (!text.trim()) return { items: [], error: null };
  const accounts = await repo.listAccounts(false);
  const parsed = parseQuick(text, accounts, todayJakarta());
  if (!parsed.items) return { items: [], error: parsed.error };
  // Same default as the full form: the account used last.
  const lastId = await repo.getSetting('last_account_id');
  const usual = accounts.find((a) => a.id === lastId) ?? accounts[0];
  if (!usual) return { items: [], error: 'Belum ada akun aktif.' };
  const time = nowTimeJakarta();
  const items: QuickPlanItem[] = [];
  for (const q of parsed.items) {
    const account = q.account ?? usual;
    if (q.toAccount && q.toAccount.id === account.id) return { items: [], error: `Sebut akun asalnya, contoh: ${q.title.toLowerCase()} 100rb dari bca` };
    let categoryId: string | null = null;
    let categoryName: string | null = null;
    if (q.type !== 'transfer') {
      const cats = await repo.listCategories(q.type);
      const pick = (id: string | null) => cats.find((c) => c.id === id) ?? null;
      const cat = pick(q.type === 'expense' ? await repo.lastCategoryFor(q.title) : null) ?? pick(guessWordCategoryId(q.title, q.type === 'income'))
        ?? pick(q.type === 'income' ? 'cat_other_inc' : 'cat_other_exp') ?? cats[0];
      if (!cat) return { items: [], error: 'Belum ada kategori yang cocok.' };
      categoryId = cat.id; categoryName = cat.name;
    }
    const near = (await repo.listTransactions({ from: q.date, to: q.date }))
      .find((t) => t.amount === q.amount && t.type === q.type && Math.abs(minutes(t.time) - minutes(time)) <= DUPLICATE_MINUTES);
    items.push({
      accountName: account.name, toAccountName: q.toAccount?.name ?? null, categoryName, similar: near ? `${near.title}, ${near.time}` : null,
      input: { type: q.type, amount: q.amount, title: q.title, categoryId, accountId: account.id, toAccountId: q.toAccount?.id ?? null, date: q.date, time,
        paymentMethod: q.type === 'expense' && account.type === 'cash' ? 'cash' : null },
    });
  }
  return { items, error: null };
}

/** All or nothing: when one fails, the ones before it are taken back. Returns the ids for "Batalkan". */
export async function saveQuick(repo: Repo, items: QuickPlanItem[]): Promise<string[]> {
  const ids: string[] = [];
  try {
    for (const i of items) ids.push(await repo.createTransaction(i.input));
  } catch (e) {
    for (const id of ids) await repo.deleteTransaction(id);
    throw e;
  }
  return ids;
}
