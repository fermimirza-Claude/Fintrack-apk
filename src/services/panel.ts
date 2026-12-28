/** Settings and data for the two native helpers: the reply panel and the evening summary. */
import type { Repo } from '../db/repo';
import { todayJakarta } from '../domain/dates';
import { loadSafe } from './safe';

export const PANEL_KEY = 'quick_panel_enabled';
export const SUMMARY_KEY = 'evening_summary_enabled';

export interface PanelNative {
  setQuickPanel(enabled: boolean): Promise<void>;
  setEveningSummary(enabled: boolean): Promise<void>;
  setSnapshot(date: string, spent: number, count: number, review: number): Promise<void>;
  setAllowance(date: string, today: number, next: number): Promise<void>;
}

export async function syncPanel(repo: Repo, native: PanelNative | null): Promise<void> {
  if (!native) return;
  await native.setQuickPanel((await repo.getSetting(PANEL_KEY)) === '1');
  await native.setEveningSummary((await repo.getSetting(SUMMARY_KEY)) === '1');
}

/** With a PIN set, amounts must not appear outside the app: -1 tells the summary to leave them out. */
export async function updateSnapshot(repo: Repo, native: PanelNative | null, hideAmounts: boolean): Promise<void> {
  if (!native) return;
  const today = todayJakarta();
  const spent = (await repo.listTransactions({ from: today, to: today, type: 'expense' }));
  await native.setSnapshot(today, hideAmounts ? -1 : spent.reduce((s, t) => s + t.amount, 0), spent.length, await repo.captureCount('review'));
  const s = await loadSafe(repo);
  const shown = !hideAmounts && s.money > 0;
  await native.setAllowance(today, shown ? s.left : -1, shown ? s.next ?? -1 : -1);
}
