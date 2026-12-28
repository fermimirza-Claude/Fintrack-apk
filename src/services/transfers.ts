/** Asks what an outgoing transfer was for, and knows the people the user often sends money to. */
import type { Repo } from '../db/repo';
import { cycleMonth, monthRange, nowIso, todayJakarta } from '../domain/dates';
import { guessWordCategoryId } from '../domain/notifParser';
import type { NotifCapture, TxView } from '../domain/types';

/** Queue source of answers given in the notification. Same as AskTransfer.SOURCE. */
export const ANSWER_SOURCE = '@answer';
const CONTACTS_KEY = 'transfer_contacts';
const ASK_KEY = 'ask_transfers';
const ASK_DAYS = 3;

export interface Contact { name: string; label: string; ask: boolean }

const words = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 1);
/** "SITI AMINAH" also matches "SITI AMINAH BCA". */
export const isContact = (merchant: string | null, c: Pick<Contact, 'name'>) => {
  const own = words(c.name);
  return !!merchant && own.length > 0 && own.every((w) => words(merchant).includes(w));
};
export const labelTag = (label: string) => label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const proper = (s: string) => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|\s)[a-z]/g, (x) => x.toUpperCase()) : s);

export async function listContacts(repo: Repo): Promise<Contact[]> {
  try { return JSON.parse((await repo.getSetting(CONTACTS_KEY)) ?? '[]'); } catch { return []; }
}
export async function contactFor(repo: Repo, merchant: string | null): Promise<Contact | null> {
  return (await listContacts(repo)).find((c) => isContact(merchant, c)) ?? null;
}
export async function isAskEnabled(repo: Repo): Promise<boolean> { return (await repo.getSetting(ASK_KEY)) !== '0'; }
export async function setAskEnabled(repo: Repo, on: boolean): Promise<void> { await repo.setSetting(ASK_KEY, on ? '1' : '0'); }

/** Title, category and tag for a transfer to a person. `answer`: what the user said it was for. */
export async function describeTransfer(repo: Repo, merchant: string | null, answer: string | null): Promise<{ title: string; categoryId: string | null; tag: string | null }> {
  const contact = await contactFor(repo, merchant);
  const who = contact?.label || (merchant ? proper(merchant) : '');
  const tag = contact?.label ? labelTag(contact.label) || null : null;
  const said = (answer ?? '').replace(/\s+/g, ' ').trim().replace(/^(?:untuk|buat|bayar|beli|ganti(?:in)?)\s+(?=\S)/i, '');
  if (!said) return { title: (who ? `Transfer ke ${contact?.label || merchant}` : 'Transfer').slice(0, 80), categoryId: null, tag };
  const title = (who ? `${cap(said)} (${who})` : cap(said)).slice(0, 80);
  const known = new Set((await repo.listCategories('expense')).map((c) => c.id));
  // What the user chose for the same thing before, then the meaning of the word. Never the category of another purchase.
  for (const id of [await repo.lastCategoryFor(title), await repo.lastCategoryFor(said), guessWordCategoryId(said, false), 'cat_other_exp']) {
    if (id && known.has(id)) return { title, categoryId: id, tag };
  }
  return { title, categoryId: null, tag };
}

const withTag = (tags: string[], tag: string | null) => (tag && !tags.includes(tag) ? [...tags, tag] : tags);

/** Stores the answer and renames the recorded transfer. An empty answer means "do not ask again about this one". */
export async function answerTransfer(repo: Repo, capture: NotifCapture, answer: string): Promise<void> {
  const text = answer.trim().slice(0, 60);
  await repo.setCaptureAnswer(capture.id, text);
  const t = text && capture.txId ? await repo.getTransaction(capture.txId) : null;
  if (!t || t.type !== 'expense') return;
  const d = await describeTransfer(repo, capture.merchant, text);
  await repo.updateTransaction(t.id, { ...t, title: d.title, categoryId: d.categoryId ?? t.categoryId, tags: withTag(t.tags, d.tag), fee: undefined });
}

/** An answer from the notification: "package|time" points at the transfer it belongs to. */
export async function handleAnswer(repo: Repo, ref: string, text: string): Promise<boolean> {
  const cut = ref.lastIndexOf('|');
  const capture = cut > 0 ? await repo.captureAt(ref.slice(0, cut), Number(ref.slice(cut + 1))) : null;
  if (!capture || !text.trim()) return false;
  await answerTransfer(repo, capture, text);
  return true;
}

export interface OpenQuestion { capture: NotifCapture; who: string; quick: string[] }
/** Recorded transfers of the last days that still carry the automatic name. Newest first. */
export async function openQuestions(repo: Repo): Promise<OpenQuestion[]> {
  if (!(await isAskEnabled(repo))) return [];
  const contacts = await listContacts(repo);
  const out: OpenQuestion[] = [];
  for (const c of await repo.unansweredTransfers(Date.parse(nowIso()) - ASK_DAYS * 86_400_000)) {
    const contact = contacts.find((x) => isContact(c.merchant, x));
    if (contact && !contact.ask) continue;
    const t = await repo.getTransaction(c.txId!);
    // Renamed or turned into something else by hand: that already is the answer.
    if (!t || t.type !== 'expense' || !/^Transfer(?: ke .+)?$/.test(t.title)) continue;
    out.push({ capture: c, who: contact?.label || (c.merchant ? proper(c.merchant) : ''), quick: await topAnswers(repo, c.merchant) });
  }
  return out;
}

async function topAnswers(repo: Repo, merchant: string | null, limit = 3): Promise<string[]> {
  const count = new Map<string, { text: string; n: number }>();
  for (const a of await repo.transferAnswers()) {
    if (!merchant || !a.merchant || !(isContact(a.merchant, { name: merchant }) || isContact(merchant, { name: a.merchant }))) continue;
    const k = a.answer.toLowerCase();
    count.set(k, { text: count.get(k)?.text ?? cap(a.answer), n: (count.get(k)?.n ?? 0) + 1 });
  }
  return [...count.values()].sort((a, b) => b.n - a.n).slice(0, limit).map((x) => x.text);
}

export interface Recipient { merchant: string; contact: Contact | null; count: number; month: number; items: TxView[] }
/** People money was sent to, with what went to them this month. */
export async function listRecipients(repo: Repo): Promise<Recipient[]> {
  const contacts = await listContacts(repo);
  const { from } = monthRange(cycleMonth(todayJakarta()));
  const groups = new Map<string, Recipient>();
  for (const r of await repo.transferRecipients()) {
    const contact = contacts.find((c) => isContact(r.merchant, c)) ?? null;
    const key = contact ? contact.name : words(r.merchant).join(' ') || r.merchant;
    const g = groups.get(key) ?? { merchant: contact?.name ?? r.merchant, contact, count: 0, month: 0, items: [] };
    const t = await repo.getTransaction(r.txId);
    if (t && t.type === 'expense') { g.items.push(t); g.count++; if (t.date >= from) g.month += t.amount; }
    groups.set(key, g);
  }
  // A saved contact stays visible even when its transfers are gone, e.g. after a restore.
  for (const c of contacts) if (!groups.has(c.name)) groups.set(c.name, { merchant: c.name, contact: c, count: 0, month: 0, items: [] });
  return [...groups.values()].filter((g) => g.count || g.contact).sort((a, b) => Number(!!b.contact?.label) - Number(!!a.contact?.label) || b.month - a.month || b.count - a.count);
}

/** Saves the name for a recipient and applies it to the transfers recorded so far. */
export async function saveContact(repo: Repo, merchant: string, label: string, ask: boolean): Promise<void> {
  const clean = label.trim().slice(0, 30);
  const all = await listContacts(repo);
  const old = all.find((c) => c.name === merchant) ?? null;
  await repo.setSetting(CONTACTS_KEY, JSON.stringify([...all.filter((c) => c.name !== merchant), ...(clean || !ask ? [{ name: merchant, label: clean, ask }] : [])]));
  const oldTag = old?.label ? labelTag(old.label) : null;
  const tag = clean ? labelTag(clean) || null : null;
  for (const r of await repo.transferRecipients()) {
    if (!isContact(r.merchant, { name: merchant })) continue;
    const t = await repo.getTransaction(r.txId);
    if (!t || t.type !== 'expense') continue;
    const before = old?.label || proper(r.merchant);
    const after = clean || proper(r.merchant);
    const title = /^Transfer ke /.test(t.title) ? `Transfer ke ${clean || r.merchant}` : t.title.endsWith(` (${before})`) ? `${t.title.slice(0, -before.length - 3)} (${after})` : t.title;
    const tags = withTag(t.tags.filter((x) => x !== oldTag), tag);
    if (title !== t.title || tags.join() !== t.tags.join()) await repo.updateTransaction(t.id, { ...t, title: title.slice(0, 80), tags, fee: undefined });
  }
}

export interface AskNative {
  setAsk(enabled: boolean, hideAmounts: boolean, contacts: string): Promise<void>;
  clearAsks(): Promise<void>;
}
/** What the background service needs to ask by itself. Transfers between own accounts are left out. */
export async function syncAsk(repo: Repo, native: AskNative | null, captureOn: boolean): Promise<void> {
  if (!native) return;
  const list: { name: string; label: string; ask: boolean; quick: string[] }[] = [];
  const contacts = await listContacts(repo);
  for (const c of contacts) list.push({ ...c, quick: await topAnswers(repo, c.name, 2) });
  for (const name of [(await repo.getSetting('profile_name')) ?? '', ...(await repo.ownTransferNames())]) if (words(name).join('').length >= 4) list.push({ name, label: '', ask: false, quick: [] });
  for (const r of await repo.transferRecipients()) {
    if (list.some((c) => isContact(r.merchant, c))) continue;
    list.push({ name: r.merchant, label: proper(r.merchant), ask: true, quick: await topAnswers(repo, r.merchant, 2) });
    if (list.length >= 60) break;
  }
  const locked = (await repo.getSetting('lock_enabled')) === '1' && !!(await repo.getSetting('pin_hash'));
  await native.setAsk(captureOn && (await isAskEnabled(repo)), locked, JSON.stringify(list));
}
