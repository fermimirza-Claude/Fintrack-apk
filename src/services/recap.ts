/** Numbers for the monthly recap picture. Amounts are kept apart, so the picture can leave them out. */
import type { Repo } from '../db/repo';
import { addDays, cycleMonth, DAYS_LONG, diffDays, monthRange, shiftMonth, todayJakarta, weekday } from '../domain/dates';
import { DEBT_ACCOUNT_ID } from '../domain/debt';
import { AUTO_TAG } from './notifCapture';
import { ADJUST_TAG } from './reconcile';

export const MIN_RECAP_TX = 5;
const SEEN_KEY = 'recap_seen';

export interface Recap {
  month: string;
  from: string;
  to: string;
  /** Still running: everything counts up to today. */
  partial: boolean;
  count: number;
  auto: number;
  total: number;
  top: { name: string; count: number } | null;
  categories: { name: string; percent: number; amount: number }[];
  freeDays: number;
  busiest: string | null;
  /** Spending against the month before, in percent; null when that month was not fully recorded. */
  change: number | null;
}

/** Names of people do not belong in a picture for others: "Sayur (Istri)" -> "Sayur", transfers and debts are skipped. */
const PRIVATE = /^(?:transfer|patungan|pinjam|bayar utang|ikhlaskan|utang|top ?up|penyesuaian|biaya|pembayaran|pengeluaran|kirim)\b|\bbayar utang$/i;
export function shareableTitle(title: string): string | null {
  const t = title.replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
  return t.length < 2 || PRIVATE.test(t) || /\d{5,}/.test(t) ? null : t;
}

export async function loadRecap(repo: Repo, month: string): Promise<Recap> {
  const today = todayJakarta();
  const { from, to } = monthRange(month);
  const partial = to >= today;
  const end = partial ? today : to;
  const rows = (await repo.listTransactions({ from, to: end, type: 'expense' })).filter((t) => t.accountId !== DEBT_ACCOUNT_ID && !t.tags.includes(ADJUST_TAG));
  const total = rows.reduce((s, t) => s + t.amount, 0);

  const parents = new Map((await repo.listCategories('expense')).map((c) => [c.id, c.name]));
  const names = new Map<string, { name: string; count: number }>();
  const days = new Map<string, number>();
  const weekdays = new Array(7).fill(0);
  const cats = new Map<string, number>();
  for (const t of rows) {
    const cat = (t.parentCategoryId ? parents.get(t.parentCategoryId) : null) ?? t.categoryName ?? 'Lain-lain';
    cats.set(cat, (cats.get(cat) ?? 0) + t.amount);
    if (t.recurringId) continue; // rent and bills are no choice of the day
    days.set(t.date, (days.get(t.date) ?? 0) + t.amount);
    weekdays[weekday(t.date)] += t.amount;
    const name = shareableTitle(t.title);
    if (!name) continue;
    const k = name.toLowerCase();
    names.set(k, { name: name[0].toUpperCase() + name.slice(1), count: (names.get(k)?.count ?? 0) + 1 });
  }
  const top = [...names.values()].sort((a, b) => b.count - a.count)[0];

  const first = (await repo.raw.first<{ d: string | null }>('SELECT MIN(date) AS d FROM transactions'))?.d ?? today;
  const start = first > from ? first : from;
  const prev = monthRange(shiftMonth(month, -1));
  let change: number | null = null;
  if (first <= addDays(prev.from, 3)) {
    const until = partial ? addDays(prev.from, diffDays(end, from)) : prev.to;
    const before = (await repo.listTransactions({ from: prev.from, to: until > prev.to ? prev.to : until, type: 'expense' }))
      .filter((t) => t.accountId !== DEBT_ACCOUNT_ID && !t.tags.includes(ADJUST_TAG)).reduce((s, t) => s + t.amount, 0);
    if (before > 0) change = Math.round(((total - before) / before) * 100);
  }
  const most = Math.max(...weekdays);
  return {
    month, from, to: end, partial, count: rows.length, auto: rows.filter((t) => t.tags.includes(AUTO_TAG)).length, total,
    top: top && top.count >= 3 ? top : null,
    categories: [...cats].map(([name, amount]) => ({ name, amount, percent: total ? Math.round((amount / total) * 100) : 0 })).sort((a, b) => b.amount - a.amount).slice(0, 3),
    freeDays: start <= end ? diffDays(end, start) + 1 - [...days.keys()].filter((d) => d >= start).length : 0,
    busiest: most > 0 && days.size >= 7 ? DAYS_LONG[weekdays.indexOf(most)] : null,
    change,
  };
}

/** During the first week of a month: last month's recap, until it was opened once. */
export async function recapReady(repo: Repo): Promise<string | null> {
  const today = todayJakarta();
  const month = cycleMonth(today);
  if (diffDays(today, monthRange(month).from) >= 7) return null;
  const last = shiftMonth(month, -1);
  if ((await repo.getSetting(SEEN_KEY)) === last) return null;
  return (await loadRecap(repo, last)).count >= MIN_RECAP_TX ? last : null;
}
export const markRecapSeen = async (repo: Repo, month: string) => {
  if (month === shiftMonth(cycleMonth(todayJakarta()), -1)) await repo.setSetting(SEEN_KEY, month);
};
