/** Collects the numbers behind "Aman dibelanjakan hari ini" and the savings goals. */
import type { Repo } from '../db/repo';
import { addDays, cycleMonth, monthRange, todayJakarta } from '../domain/dates';
import { goalProgress, safeToSpend, type GoalProgress, type SafeToSpend } from '../domain/goals';
import { dueOccurrences } from '../domain/recurring';
import type { Goal } from '../domain/types';
import { ADJUST_TAG } from './reconcile';

export const LIMIT_KEY = 'monthly_spending_limit';

export interface GoalView extends Goal, GoalProgress { accountName: string | null }

export async function loadGoals(repo: Repo): Promise<GoalView[]> {
  const today = todayJakarta();
  const before = addDays(monthRange(cycleMonth(today)).from, -1);
  const goals = await repo.listGoals();
  if (!goals.length) return [];
  const [now, then] = [await repo.accountsWithBalance(today), await repo.accountsWithBalance(before)];
  const out: GoalView[] = [];
  for (const g of goals) {
    const account = now.find((a) => a.id === g.accountId);
    const saved = account ? account.balance : await repo.goalSaved(g.id, today);
    const savedBefore = account ? then.find((a) => a.id === g.accountId)?.balance ?? 0 : await repo.goalSaved(g.id, before);
    out.push({ ...g, ...goalProgress(g, saved, savedBefore, today), accountName: account?.name ?? null });
  }
  return out;
}

export async function loadSafe(repo: Repo): Promise<SafeToSpend> {
  const today = todayJakarta();
  const { from, to } = monthRange(cycleMonth(today));
  const goals = await loadGoals(repo);
  const linked = new Set(goals.map((g) => g.accountId).filter(Boolean));
  const accounts = (await repo.accountsWithBalance(today, false)).filter((a) => !linked.has(a.id));
  const cards = accounts.filter((a) => a.type === 'credit_card');
  const wallets = accounts.filter((a) => a.type !== 'credit_card' && a.type !== 'savings');
  const mine = new Set(wallets.map((a) => a.id));
  const paying = new Set([...mine, ...cards.map((a) => a.id)]);

  let bills = 0;
  let moves = 0;
  const planned = new Map<string, number>(); // goal account -> transfers already scheduled into it
  for (const r of await repo.listRecurring()) {
    if (!r.isActive || !paying.has(r.accountId) || r.type === 'income') continue;
    // A transfer only matters when the money leaves for good: to savings or a goal, not to another wallet or to a card
    // whose debt is already counted.
    if (r.type === 'transfer' && r.toAccountId && paying.has(r.toAccountId)) continue;
    // An overdue bill that was not confirmed yet still has to be paid.
    const sum = dueOccurrences(r, to).dates.length * r.amount;
    if (r.type === 'expense') { bills += sum; continue; }
    moves += sum;
    if (r.toAccountId) planned.set(r.toAccountId, (planned.get(r.toAccountId) ?? 0) + sum);
  }
  // Recorded ahead of time (a bill confirmed before its date): the balance of today does not show it yet.
  for (const t of await repo.listTransactions({ from: addDays(today, 1), to })) {
    if (!paying.has(t.accountId) || t.type === 'income') continue;
    if (t.type === 'expense') bills += t.amount;
    else if (!t.toAccountId || !paying.has(t.toAccountId)) moves += t.amount;
  }
  const spent = (await repo.listTransactions({ from, to: today, type: 'expense' })).filter((t) => paying.has(t.accountId));
  const limit = parseInt((await repo.getSetting(LIMIT_KEY)) ?? '', 10);
  return safeToSpend({
    today, bills, moves,
    money: wallets.reduce((s, a) => s + a.balance, 0),
    cardDebt: cards.reduce((s, a) => s + Math.max(0, -a.balance), 0),
    goalSaved: goals.filter((g) => !g.accountId).reduce((s, g) => s + g.saved, 0),
    goalDue: goals.reduce((s, g) => s + Math.max(0, g.dueNow - (planned.get(g.accountId ?? '') ?? 0)), 0),
    limit: limit > 0 ? limit : null,
    spentMonth: spent.reduce((s, t) => s + t.amount, 0),
    // Scheduled bills and balance corrections are not a choice made today.
    spentToday: spent.filter((t) => t.date === today && !t.recurringId && !t.tags.includes(ADJUST_TAG)).reduce((s, t) => s + t.amount, 0),
  });
}
