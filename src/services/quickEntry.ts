/** Turns typed notes into ready-to-save transactions, shown to the user before anything is stored. */
import type { Favorite, Repo } from '../db/repo';
import type { Account, NewTransactionInput } from '../domain/types';
import { debtInput, splitInputs } from './debts';
import { jakartaDateTime, nowTimeJakarta, todayJakarta } from '../domain/dates';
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

/** Notes typed in the notification panel carry this tag. */
export const PANEL_TAG = 'panel';

/** Account for entries that name none: the one used last in the form. */
export async function usualAccount(repo: Repo): Promise<Account | null> {
  const accounts = await repo.listAccounts(false);
  const lastId = await repo.getSetting('last_account_id');
  return accounts.find((a) => a.id === lastId) ?? accounts[0] ?? null;
}

/** `at`: when the text was written, for notes read later from the panel queue. Default is now. */
export async function planQuick(repo: Repo, text: string, at?: number): Promise<QuickPlan> {
  if (!text.trim()) return { items: [], error: null };
  const accounts = await repo.listAccounts(false);
  const written = at === undefined ? { date: todayJakarta(), time: nowTimeJakarta() } : jakartaDateTime(at);
  const parsed = parseQuick(text, accounts, written.date);
  if (!parsed.items) return { items: [], error: parsed.error };
  const usual = await usualAccount(repo);
  if (!usual) return { items: [], error: 'Belum ada akun aktif.' };
  const time = written.time;
  const items: QuickPlanItem[] = [];
  for (const q of parsed.items) {
    const account = q.account ?? usual;
    if (q.debt) {
      const { kind, person } = q.debt;
      const net = (await repo.debtPeople()).find((p) => p.person.toLowerCase() === person.toLowerCase())?.net ?? 0;
      // Paying back only makes sense when that debt is on record; otherwise it is an ordinary entry.
      if (kind === 'lend' || kind === 'borrow' || (kind === 'repaid' ? net > 0 : net < 0)) {
        const out = kind === 'lend' || kind === 'repay';
        items.push({ accountName: out ? account.name : person, toAccountName: out ? person : account.name, categoryName: 'Utang & piutang', similar: null,
          input: debtInput({ kind, person, amount: q.amount, accountId: account.id, date: q.date, time }) });
        continue;
      }
    }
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
      .find((t) => t.amount === q.amount && t.type === q.type && !(at !== undefined && t.tags.includes(PANEL_TAG)) && Math.abs(minutes(t.time) - minutes(time)) <= DUPLICATE_MINUTES);
    if (q.split) {
      const [own, ...shares] = splitInputs({ title: q.title, total: q.amount, people: q.split, accountId: account.id, categoryId: categoryId!, date: q.date, time, cash: account.type === 'cash' });
      items.push({ accountName: account.name, toAccountName: null, categoryName: `${categoryName} · bagian Anda`, similar: near ? `${near.title}, ${near.time}` : null, input: own });
      for (const s of shares) items.push({ accountName: account.name, toAccountName: s.person!, categoryName: 'Utang & piutang', similar: null, input: s });
      continue;
    }
    items.push({
      accountName: account.name, toAccountName: q.toAccount?.name ?? null, categoryName, similar: near ? `${near.title}, ${near.time}` : null,
      input: { type: q.type, amount: q.amount, title: q.title, categoryId, accountId: account.id, toAccountId: q.toAccount?.id ?? null, date: q.date, time,
        paymentMethod: q.type === 'expense' && account.type === 'cash' ? 'cash' : null },
    });
  }
  return { items, error: null };
}

/** Speech services return several guesses; the first one that can be read wins, else the best guess is shown to fix. */
export async function bestHeard(repo: Repo, heard: string[]): Promise<string> {
  for (const h of heard) {
    const p = await planQuick(repo, h);
    if (p.items.length && !p.error) return h;
  }
  return heard[0] ?? '';
}

/** All or nothing. Returns the ids for "Batalkan". */
export async function saveQuick(repo: Repo, items: QuickPlanItem[]): Promise<string[]> {
  return repo.createTransactions(items.map((i) => i.input));
}

/** One tap on a favourite: the same purchase again, now. */
export async function saveFavorite(repo: Repo, f: Favorite): Promise<string> {
  const account = (await repo.listAccounts()).find((a) => a.id === f.accountId);
  return repo.createTransaction({ type: 'expense', amount: f.amount, title: f.title, categoryId: f.categoryId, accountId: f.accountId, date: todayJakarta(), time: nowTimeJakarta(),
    paymentMethod: account?.type === 'cash' ? 'cash' : null });
}
