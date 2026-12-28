/** Connects the native notification queue, the text parser and the repository. */
import { ValidationError, type Repo } from '../db/repo';
import { findAmounts } from '../domain/quickEntry';
import { PANEL_TAG, planQuick, usualAccount } from './quickEntry';
import { ANSWER_SOURCE, contactFor, describeTransfer, handleAnswer, syncAsk, type AskNative } from './transfers';
import { formatRupiah } from '../domain/money';
import type { NewTransactionInput, NotifCapture, PaymentMethod } from '../domain/types';
import { jakartaDateTime, nowIso, todayJakarta } from '../domain/dates';
import { guessCategoryId, isOtpText, maskSensitive, matchTopupAccount, parseNotification, templateOf, type ParsedNotif } from '../domain/notifParser';

export const ENABLED_KEY = 'notif_capture_enabled';
/** Transactions recorded automatically carry this tag, so they can be searched. */
export const AUTO_TAG = 'otomatis';
/** Queue source of notes typed in the notification panel. Same as QuickPanel.SOURCE. */
export const QUICK_SOURCE = '@quick';
const REPOST_MS = 2 * 60_000;
const DUPLICATE_MINUTES = 5;
const KEEP_MS = 30 * 86_400_000;

export interface RawNotif { id: string; packageName: string; title: string; text: string; postedAt: number }

export interface NotifNative extends Partial<AskNative> {
  setConfig(enabled: boolean, packages: string[]): Promise<void>;
  getPending(): Promise<RawNotif[]>;
  removePending(ids: string[]): Promise<void>;
}

export const isCaptureEnabled = async (repo: Repo) => (await repo.getSetting(ENABLED_KEY)) === '1';

/** Pushes the on/off switch and the chosen apps to the background service. */
export async function syncCaptureConfig(repo: Repo, native: NotifNative | null): Promise<void> {
  if (!native) return;
  await native.setConfig(await isCaptureEnabled(repo), (await repo.listNotifSources()).map((s) => s.packageName));
  if (native.setAsk) await syncAsk(repo, native as AskNative, await isCaptureEnabled(repo));
}

/** Small stable hash (FNV-1a) for the fingerprint; not used for security. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16);
}

const minutes = (t: string) => parseInt(t.slice(0, 2), 10) * 60 + parseInt(t.slice(3), 10);

/** Proposed form values for a notification. Also used to prefill the form when the user checks an item. */
export async function proposeTransaction(
  repo: Repo, p: Pick<ParsedNotif, 'kind' | 'amount' | 'fee' | 'merchant' | 'method'> & { answer?: string | null }, rawText: string, accountId: string | null, postedAt: number,
): Promise<{ input: Omit<NewTransactionInput, 'accountId'> & { accountId: string | null }; issue: string | null }> {
  const accounts = await repo.listAccounts(false);
  const account = accounts.find((a) => a.id === accountId) ?? null;
  const { date, time } = jakartaDateTime(postedAt);
  const base = { amount: p.amount, date, time, note: '', tags: [AUTO_TAG], accountId: account?.id ?? null };
  let issue = account ? null : 'Akun belum dipilih untuk aplikasi ini';

  if (p.kind === 'topup' || p.kind === 'withdrawal') {
    const to = !account ? null
      : p.kind === 'topup' ? matchTopupAccount(rawText, accounts, account.id)
        : accounts.find((a) => a.type === 'cash' && a.id !== account.id) ?? null;
    if (to) {
      return { issue, input: { ...base, type: 'transfer', title: p.kind === 'topup' ? `Top up ${to.name}` : 'Tarik tunai', categoryId: null, toAccountId: to.id, fee: p.fee } };
    }
    issue = issue ?? (p.kind === 'topup' ? 'Top up: akun tujuan belum ada di FinTrack' : 'Tarik tunai: belum ada akun tunai');
  }

  const incoming = p.kind === 'incoming';
  const last = !incoming && p.merchant ? await repo.lastForMerchant(p.merchant) : null;
  // The user once turned this recipient into a transfer between own accounts: do the same again.
  if (account && last?.type === 'transfer' && last.toAccountId !== account.id && accounts.some((a) => a.id === last.toAccountId)) {
    return { issue, input: { ...base, type: 'transfer', title: last.title, categoryId: null, toAccountId: last.toAccountId, fee: p.fee } };
  }
  // A renamed shop keeps its new name; a person can be paid for many things, so there only the category is reused.
  const title = last?.type === 'expense' && p.kind === 'payment' ? last.title : p.kind === 'topup' ? 'Top up' : p.kind === 'withdrawal' ? 'Tarik tunai'
    : p.merchant ? (p.kind === 'transfer_out' ? `Transfer ke ${p.merchant}`.slice(0, 80) : p.merchant)
      : incoming ? 'Uang masuk' : p.kind === 'transfer_out' ? 'Transfer' : p.method === 'qris' ? 'Pembayaran QRIS' : 'Pembayaran';
  const person = p.kind === 'transfer_out' ? await describeTransfer(repo, p.merchant, p.answer ?? null) : null;
  const cats = await repo.listCategories(incoming ? 'income' : 'expense');
  const pick = (id: string | null) => (id && cats.some((c) => c.id === id) ? id : null);
  const learned = last?.type === 'expense' ? pick(last.categoryId) : !incoming && p.merchant ? pick(await repo.lastCategoryFor(title)) : null;
  const categoryId = incoming ? pick('cat_other_inc') : pick(person?.categoryId ?? null) ?? learned ?? pick(guessCategoryId(p.merchant)) ?? pick('cat_other_exp');
  if (!categoryId) issue = issue ?? 'Kategori perlu dipilih';
  const method: PaymentMethod | null = p.method
    ?? (account?.type === 'credit_card' ? 'credit' : account?.type === 'ewallet' ? 'ewallet' : account?.type === 'bank' ? 'debit' : null);
  // The fee left the account too, so the expense is what was really spent.
  const fee = incoming ? 0 : p.fee;
  return {
    issue,
    input: { ...base, amount: p.amount + fee, type: incoming ? 'income' : 'expense', title: person?.title ?? title, categoryId, paymentMethod: method, tags: person?.tag ? [AUTO_TAG, person.tag] : base.tags, note: fee ? `Termasuk biaya ${formatRupiah(fee)}` : '' },
  };
}

const sameName = (a: string, b: string) => {
  const words = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 1);
  const own = words(b);
  return own.length > 0 && own.join('').length >= 4 && own.every((w) => words(a).includes(w));
};

/** A panel note may hold several items; each is stored on its own, so a crash halfway repeats nothing. */
async function handleQuick(repo: Repo, n: RawNotif): Promise<CaptureResult> {
  const out: CaptureResult = { recorded: 0, review: 0 };
  const base = { packageName: QUICK_SOURCE, appLabel: 'Panel notifikasi', title: '', body: n.text, postedAt: n.postedAt, fee: 0, method: null, template: null };
  const plan = await planQuick(repo, n.text, n.postedAt);
  if (plan.error || !plan.items.length) {
    // Never lose what was typed: the user finishes it in the form.
    const row = { ...base, kind: 'payment' as const, amount: findAmounts(n.text)[0]?.value ?? 0, merchant: null, status: 'review' as const, reason: plan.error ?? 'Belum terbaca' };
    if (await repo.addCapture(row, `${QUICK_SOURCE}|${n.id}`, null)) out.review++;
    return out;
  }
  for (const [i, item] of plan.items.entries()) {
    const type = item.input.type;
    const similar = type !== 'transfer' && item.similar;
    const status = similar ? 'review' as const : 'recorded' as const;
    const row = { ...base, kind: type === 'income' ? 'incoming' as const : type === 'transfer' ? 'transfer_out' as const : 'payment' as const,
      amount: item.input.amount, merchant: item.input.title, status, reason: similar ? `Mungkin sudah tercatat: ${item.similar}` : null };
    if (await repo.addCapture(row, `${QUICK_SOURCE}|${n.id}|${i}`, similar ? null : { ...item.input, tags: [PANEL_TAG] })) out[status]++;
  }
  return out;
}

/** Account a capture belongs to: the one chosen for its app, or the usual one for panel notes. */
export async function captureAccountId(repo: Repo, packageName: string): Promise<string | null> {
  if (packageName === QUICK_SOURCE) return (await usualAccount(repo))?.id ?? null;
  return (await repo.listNotifSources()).find((s) => s.packageName === packageName)?.accountId ?? null;
}

async function handleOne(repo: Repo, n: RawNotif): Promise<NotifCapture['status'] | null> {
  const source = (await repo.listNotifSources()).find((s) => s.packageName === n.packageName);
  // App was removed from the list meanwhile, or a one-time code slipped through: store nothing.
  if (!source || isOtpText(`${n.title}\n${n.text}`)) return null;
  const raw = `${n.title}\n${n.text}`;
  const title = maskSensitive(n.title);
  const body = maskSensitive(n.text);
  if (await repo.hasRecentCapture(n.packageName, title, body, n.postedAt, REPOST_MS)) return null;

  const p = parseNotification(n.title, n.text);
  let status: NotifCapture['status'] = p.verdict === 'record' ? 'recorded' : p.verdict === 'review' ? 'review' : 'ignored';
  let reason = p.reason;
  let input: NewTransactionInput | null = null;
  // Only unclear wording is learned. A payment still in progress or with several amounts must be looked at every time.
  const template = p.verdict === 'review' && p.teachable ? templateOf(n.title, n.text, p.merchant) : null;
  if (template) {
    const past = await repo.templateDecisions(n.packageName, template);
    if (past[0] === 'expense') { status = 'recorded'; reason = null; }
    else if (past[0] === 'ignore' && past[1] === 'ignore') { status = 'ignored'; reason = 'Format ini biasa Anda abaikan'; }
  }

  if (status === 'recorded') {
    const prop = await proposeTransaction(repo, p, raw, source.accountId, n.postedAt);
    // The wallet app reports the same top-up as the bank it came from; the bank's notification records it.
    const own = (await repo.listAccounts()).find((a) => a.id === source.accountId);
    if (p.kind === 'topup' && prop.input.type !== 'transfer' && own?.type === 'ewallet') prop.issue = 'Top up masuk: catat dari akun asalnya';
    const profile = (await repo.getSetting('profile_name')) ?? '';
    reason = prop.issue;
    if (!reason && prop.input.date > todayJakarta()) reason = 'Tanggal notifikasi tidak wajar';
    if (!reason && p.kind === 'transfer_out' && p.merchant && prop.input.type !== 'transfer' && sameName(p.merchant, profile) && !(await contactFor(repo, p.merchant))) reason = 'Mungkin transfer ke rekening sendiri';
    if (!reason) {
      const sameDay = await repo.listTransactions({ from: prop.input.date, to: prop.input.date });
      const near = sameDay.some((t) => t.type !== 'income' && Math.abs(minutes(t.time) - minutes(prop.input.time)) <= DUPLICATE_MINUTES
        && (t.amount === prop.input.amount || t.amount === p.amount));
      if (near) reason = 'Mungkin dobel: ada transaksi bernominal sama';
    }
    if (reason) status = 'review';
    else input = prop.input as NewTransactionInput;
  }

  const fingerprint = `${n.packageName}|${n.postedAt}|${hash(raw)}`;
  const row = {
    packageName: n.packageName, appLabel: source.label, title, body, postedAt: n.postedAt, kind: p.kind, amount: p.amount, fee: p.fee,
    merchant: p.merchant, method: p.method, template,
  };
  try {
    return (await repo.addCapture({ ...row, status, reason }, fingerprint, input)) ? status : null;
  } catch (e) {
    // One item the database refuses must not block the rest of the queue: let the user look at it.
    if (!(e instanceof ValidationError)) throw e;
    return (await repo.addCapture({ ...row, status: 'review', reason: e.message }, fingerprint, null)) ? 'review' : null;
  }
}

/** One-tap approval from the review list. False when something is still missing and the form is needed. */
export async function approveCapture(repo: Repo, cap: NotifCapture): Promise<boolean> {
  const prop = await proposeTransaction(repo, cap, `${cap.title}\n${cap.body}`, await captureAccountId(repo, cap.packageName), cap.postedAt);
  if (prop.issue || cap.amount <= 0) return false;
  await repo.recordCapture(cap.id, prop.input as NewTransactionInput);
  return true;
}

export interface CaptureResult { recorded: number; review: number; answered?: number }
let running: Promise<CaptureResult> | null = null;

/** Handles everything the service queued. Safe to call often; overlapping calls share one run. */
export function processPending(repo: Repo, native: NotifNative | null): Promise<CaptureResult> {
  if (!native) return Promise.resolve({ recorded: 0, review: 0 });
  if (!running) {
    running = (async () => {
      const out: CaptureResult = { recorded: 0, review: 0 };
      const enabled = await isCaptureEnabled(repo);
      const queue = (await native.getPending()).filter((n) => enabled || n.packageName === QUICK_SOURCE || n.packageName === ANSWER_SOURCE).sort((a, b) => a.postedAt - b.postedAt);
      for (const n of queue) {
        if (n.packageName === ANSWER_SOURCE) {
          if (await handleAnswer(repo, n.title, n.text)) out.answered = (out.answered ?? 0) + 1;
          await native.removePending([n.id]);
          continue;
        }
        if (n.packageName === QUICK_SOURCE) {
          const r = await handleQuick(repo, n);
          await native.removePending([n.id]);
          out.recorded += r.recorded; out.review += r.review;
          continue;
        }
        const status = await handleOne(repo, n);
        // Removed only after it is safely in the database; a crash in between is caught by the fingerprint.
        await native.removePending([n.id]);
        if (status === 'recorded') out.recorded++;
        if (status === 'review') out.review++;
      }
      await repo.pruneCaptures(Date.parse(nowIso()) - KEEP_MS);
      return out;
    })().finally(() => { running = null; });
  }
  return running;
}
