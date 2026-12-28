/** Savings goals and the amount that is safe to spend today. Pure logic. */
import { cycleMonth, diffDays, enumerateMonths, monthRange } from './dates';
import type { Goal } from './types';

export interface GoalProgress {
  saved: number;
  remaining: number;
  percent: number;
  /** Set aside every month to make the target date; null without a date, when late, or when done. */
  perMonth: number | null;
  /** Part of this month's amount that has not been set aside yet. */
  dueNow: number;
  late: boolean;
}

/** savedBefore: what was saved when the current month started. */
export function goalProgress(g: Pick<Goal, 'target' | 'targetDate'>, saved: number, savedBefore: number, today: string): GoalProgress {
  const remaining = Math.max(0, g.target - saved);
  const base = { saved, remaining, percent: g.target > 0 ? Math.max(0, (saved / g.target) * 100) : 0 };
  if (!g.targetDate || !remaining) return { ...base, perMonth: null, dueNow: 0, late: false };
  if (g.targetDate < today) return { ...base, perMonth: null, dueNow: 0, late: true };
  const months = Math.max(1, enumerateMonths(cycleMonth(today), cycleMonth(g.targetDate)).length);
  const perMonth = Math.ceil(Math.max(0, g.target - savedBefore) / months / 1000) * 1000; // whole thousands
  return { ...base, perMonth, dueNow: Math.min(remaining, Math.max(0, perMonth - Math.max(0, saved - savedBefore))), late: false };
}

export interface SafeInput {
  today: string;
  /** Cash, bank and e-wallet money, without savings accounts. */
  money: number;
  /** Open credit card bills, as a positive number. */
  cardDebt: number;
  /** Scheduled bills until the end of the month. */
  bills: number;
  /** Scheduled transfers out of the spending accounts, e.g. to savings. */
  moves: number;
  /** Money already set aside for goals but still in those accounts. */
  goalSaved: number;
  goalDue: number;
  /** Optional ceiling per month, and what counts against it. */
  limit: number | null;
  spentMonth: number;
  spentToday: number;
}
export interface SafeToSpend extends SafeInput {
  daysLeft: number;
  until: string;
  /** What is free until the end of the month, after everything above. Can be negative. */
  free: number;
  perDay: number;
  /** Left for today. Never negative. */
  left: number;
  /** Tomorrow's amount when nothing else is spent today; null on the last day. */
  next: number | null;
  limited: boolean;
}

const down = (n: number) => Math.max(0, Math.floor(n / 1000) * 1000);

export function safeToSpend(i: SafeInput): SafeToSpend {
  const until = monthRange(cycleMonth(i.today)).to;
  const daysLeft = diffDays(until, i.today) + 1;
  const own = i.money - i.cardDebt - i.bills - i.moves - i.goalSaved - i.goalDue;
  const capped = i.limit === null ? Infinity : i.limit - i.spentMonth - i.bills;
  const free = Math.min(own, capped);
  // Today's spending is added back first, so the daily amount does not shrink while the day goes on.
  const perDay = down((free + i.spentToday) / daysLeft);
  const left = Math.max(0, Math.min(perDay - i.spentToday, Math.max(0, free)));
  return { ...i, daysLeft, until, free, perDay, left, next: daysLeft > 1 ? down(free / (daysLeft - 1)) : null, limited: capped < own };
}
