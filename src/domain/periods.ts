import { addDays, cycleMonth, diffDays, enumerateMonths, formatDate, monthRange, shiftMonth, startOfWeek, todayJakarta } from './dates';

export type PeriodPreset =
  | 'today'
  | 'this_week'
  | 'this_month'
  | 'last_month'
  | 'last_3_months'
  | 'last_6_months'
  | 'this_year'
  | 'custom';

export interface Period {
  preset: PeriodPreset;
  from: string;
  to: string;
}

export const PERIOD_LABEL: Record<PeriodPreset, string> = {
  today: 'Hari ini',
  this_week: 'Minggu ini',
  this_month: 'Bulan ini',
  last_month: 'Bulan lalu',
  last_3_months: '3 bulan terakhir',
  last_6_months: '6 bulan terakhir',
  this_year: 'Tahun ini',
  custom: 'Rentang khusus',
};

export function resolvePeriod(preset: PeriodPreset, custom?: { from: string; to: string }): Period {
  const t = todayJakarta();
  const cur = cycleMonth(t);
  const months = (back: number, last = 0) => ({ preset, from: monthRange(shiftMonth(cur, -back)).from, to: monthRange(shiftMonth(cur, -last)).to });
  switch (preset) {
    case 'today':
      return { preset, from: t, to: t };
    case 'this_week':
      return { preset, from: startOfWeek(t), to: addDays(startOfWeek(t), 6) };
    case 'this_month':
      return months(0);
    case 'last_month':
      return months(1, 1);
    case 'last_3_months':
      return months(2);
    case 'last_6_months':
      return months(5);
    case 'this_year':
      return { preset, from: t.slice(0, 4) + '-01-01', to: t.slice(0, 4) + '-12-31' };
    case 'custom': {
      const from = custom?.from ?? monthRange(cur).from;
      const to = custom?.to ?? t;
      return from <= to ? { preset, from, to } : { preset, from: to, to: from };
    }
  }
}

/** The equally long period immediately before the given one (used for comparisons). */
export function previousPeriod(p: { from: string; to: string }): { from: string; to: string } {
  // Whole months compare against the same number of whole months before.
  const first = cycleMonth(p.from);
  const last = cycleMonth(p.to);
  if (p.from === monthRange(first).from && p.to === monthRange(last).to) {
    const n = enumerateMonths(first, last).length;
    return { from: monthRange(shiftMonth(first, -n)).from, to: monthRange(shiftMonth(first, -1)).to };
  }
  const len = diffDays(p.to, p.from) + 1;
  return { from: addDays(p.from, -len), to: addDays(p.from, -1) };
}

export function periodLabel(p: { from: string; to: string }): string {
  if (p.from === p.to) return formatDate(p.from);
  return `${formatDate(p.from)} – ${formatDate(p.to)}`;
}

/** Month key when the range is exactly one of the user's months, else null. */
export function wholeMonth(from: string, to: string): string | null {
  const m = cycleMonth(from);
  const r = monthRange(m);
  return r.from === from && r.to === to ? m : null;
}

/** Number of elapsed days of the period up to today (at least 1). */
export function elapsedDays(p: { from: string; to: string }): number {
  const t = todayJakarta();
  const end = t < p.to ? t : p.to;
  if (end < p.from) return 0;
  return diffDays(end, p.from) + 1;
}

export function totalDays(p: { from: string; to: string }): number {
  return diffDays(p.to, p.from) + 1;
}
