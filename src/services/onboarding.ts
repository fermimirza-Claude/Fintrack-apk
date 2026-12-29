/** First start: balances, bank apps and permission. Everything here can also be changed later in the normal screens. */
import type { Repo } from '../db/repo';
import { financialAppType } from '../domain/notifParser';
import type { AccountType } from '../domain/types';
import { ENABLED_KEY } from './notifCapture';

const DONE_KEY = 'onboarded';
const STEP_KEY = 'onboarding_step';

/** The step to show, or null for people who already use the app. An interrupted start continues where it stopped. */
export async function onboardingStep(repo: Repo): Promise<number | null> {
  if ((await repo.getSetting(DONE_KEY)) === '1') return null;
  const step = parseInt((await repo.getSetting(STEP_KEY)) ?? '', 10);
  if (step > 0) return step;
  const accounts = await repo.listAccounts();
  if ((await repo.transactionCount()) > 0 || accounts.length > 1 || accounts.some((a) => a.openingBalance !== 0) || (await repo.listNotifSources()).length > 0) {
    await repo.setSetting(DONE_KEY, '1');
    return null;
  }
  return 0;
}
export const saveOnboardingStep = (repo: Repo, step: number) => repo.setSetting(STEP_KEY, String(step));
export async function finishOnboarding(repo: Repo): Promise<void> {
  await repo.setSetting(DONE_KEY, '1');
  await repo.deleteSetting(STEP_KEY);
}

export const ACCOUNT_CHOICES: { name: string; type: AccountType; color: string }[] = [
  { name: 'BCA', type: 'bank', color: '#2563EB' }, { name: 'Mandiri', type: 'bank', color: '#1D4ED8' }, { name: 'BRI', type: 'bank', color: '#0369A1' },
  { name: 'BNI', type: 'bank', color: '#F97316' }, { name: 'GoPay', type: 'ewallet', color: '#0EA5E9' }, { name: 'OVO', type: 'ewallet', color: '#7C3AED' },
  { name: 'DANA', type: 'ewallet', color: '#3B82F6' }, { name: 'ShopeePay', type: 'ewallet', color: '#EA580C' },
];

/** Balances the user typed, by account name. Going back and changing one updates it instead of adding a second account. */
export async function saveBalances(repo: Repo, balances: { name: string; amount: number }[]): Promise<void> {
  const accounts = await repo.listAccounts();
  for (const b of balances) {
    const old = accounts.find((a) => a.name.toLowerCase() === b.name.toLowerCase());
    if (old) { await repo.updateAccount(old.id, { openingBalance: b.amount }); continue; }
    const known = ACCOUNT_CHOICES.find((x) => x.name === b.name);
    await repo.createAccount({ name: b.name, type: known?.type ?? 'bank', color: known?.color, openingBalance: b.amount });
  }
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** "BCA mobile" -> BCA, "Livin' by Mandiri" -> Mandiri, "BRImo" -> BRI. */
export const accountForApp = <A extends { name: string }>(label: string, accounts: A[]): A | null =>
  accounts.find((a) => plain(a.name).length >= 3 && plain(label).includes(plain(a.name))) ?? null;

/** Starts reading the chosen apps. An app without a matching account gets its own. */
export async function connectApps(repo: Repo, apps: { packageName: string; label: string }[]): Promise<void> {
  for (const s of await repo.listNotifSources()) if (!apps.some((a) => a.packageName === s.packageName)) await repo.deleteNotifSource(s.packageName);
  const have = new Set((await repo.listNotifSources()).map((s) => s.packageName));
  for (const a of apps) {
    if (have.has(a.packageName)) continue;
    const accountId = accountForApp(a.label, await repo.listAccounts(false))?.id
      ?? (await repo.createAccount({ name: a.label, type: financialAppType(a.label) ?? 'other', openingBalance: 0 }));
    await repo.saveNotifSource({ packageName: a.packageName, label: a.label, accountId });
  }
  await repo.setSetting(ENABLED_KEY, apps.length ? '1' : '0');
}
