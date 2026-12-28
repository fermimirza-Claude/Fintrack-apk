/** Brings the recorded balance of an account in line with the real one through a visible transaction. */
import { ValidationError, type Repo } from '../db/repo';
import { nowTimeJakarta, todayJakarta } from '../domain/dates';

export const ADJUST_TAG = 'penyesuaian';

/** Balance up to today: entries dated in the future have not left the account yet. */
export async function recordedBalance(repo: Repo, accountId: string): Promise<number> {
  const a = (await repo.accountsWithBalance(todayJakarta())).find((x) => x.id === accountId);
  if (!a) throw new ValidationError('Akun tidak ditemukan.');
  return a.balance;
}

/** Returns the difference that was recorded; 0 when the balance already matched. */
export async function reconcile(repo: Repo, accountId: string, actual: number, title: string): Promise<number> {
  const diff = actual - (await recordedBalance(repo, accountId));
  if (diff === 0) return 0;
  const type = diff < 0 ? 'expense' : 'income';
  const cats = await repo.listCategories(type);
  const cat = cats.find((c) => c.id === (diff < 0 ? 'cat_other_exp' : 'cat_other_inc')) ?? cats[0];
  if (!cat) throw new ValidationError('Belum ada kategori yang cocok.');
  await repo.createTransaction({ type, amount: Math.abs(diff), title: title.trim() || 'Penyesuaian saldo', categoryId: cat.id, accountId, date: todayJakarta(), time: nowTimeJakarta(), tags: [ADJUST_TAG] });
  return diff;
}
