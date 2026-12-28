/** Reads short typed notes such as "kopi 25rb" or "bensin 100rb bca, parkir 2rb". Pure logic. */
import { addDays, daysInMonth, isValidDate, parseYMD, startOfMonth, toYMD } from './dates';
import { readDebt, readSplit, SPLIT_WORD, type DebtNote } from './debt';
import { cleanSpokenTitle, splitByAmounts, wordsToNumbers } from './spoken';
import type { Account, TxType } from './types';

export interface QuickItem {
  type: TxType;
  title: string;
  amount: number;
  date: string;
  /** null: not mentioned, so the usual account applies. */
  account: Account | null;
  toAccount: Account | null;
  /** "Budi pinjam 200rb". `type` and `title` describe it as an ordinary entry, in case nobody owes that person. */
  debt?: DebtNote;
  /** Names that share this bill with the user. */
  split?: string[];
}
export type QuickResult = { items: QuickItem[]; error: null } | { items: null; error: string };

const UNIT: Record<string, number> = { rb: 1e3, ribu: 1e3, rebu: 1e3, k: 1e3, jt: 1e6, juta: 1e6 };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'mei', 'jun', 'jul', 'agu', 'sep', 'okt', 'nov', 'des'];
const INCOME = /^(?:gaji(?:an)?|dapat|dapet|terima|diterima|bonus|thr|refund|jual|dibayar|uang masuk|pemasukan|cashback|komisi|honor)\b/i;

function toRupiah(num: string, unit: string): number {
  if (unit) {
    // With a unit "1,5" is a decimal, while "1.500" is still thousands.
    const thousands = /^\d{1,3}(?:[.,]\d{3})+$/.test(num);
    if (!thousands && (num.match(/[.,]/g) ?? []).length > 1) return 0;
    return Math.round(parseFloat(thousands ? num.replace(/[.,]/g, '') : num.replace(',', '.')) * UNIT[unit.toLowerCase()]);
  }
  return parseInt(num.replace(/[.,]\d{1,2}$/, '').replace(/[.,]/g, ''), 10);
}

interface Found { start: number; end: number; value: number }

/** "1jt 250rb" is one amount; a small bare number ("2 roti") is a quantity, not money. */
export function findAmounts(text: string): Found[] {
  const re = /(^|[^\w.,/-])((?:rp\.?\s*)?(\d+(?:[.,]\d+)*)\s*(ribu|rebu|rb|k|juta|jt)?)(?![\w/-])(?!\s*(?:%|x\b|pcs\b|kg\b|gr\b|liter\b|ltr\b|buah\b|bungkus\b|orang\b))/gi;
  const out: Found[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const start = m.index + m[1].length;
    const end = start + m[2].trimEnd().length;
    re.lastIndex = end; // the space after this amount may introduce the next one
    const value = toRupiah(m[3], m[4] ?? '');
    if (!(value >= 100) || (!m[4] && /^0\d/.test(m[3]))) continue;
    const prev = out[out.length - 1];
    if (prev && m[4] && !text.slice(prev.end, start).trim() && value < prev.value && prev.value % 1e6 === 0) { prev.end = end; prev.value += value; }
    else out.push({ start, end, value });
  }
  return out;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** "bca" finds "BCA" or "BCA Tabungan"; "tunai" finds the only cash account. Null when none or several fit. */
export function matchAccount(name: string, accounts: Account[]): Account | null {
  const n = norm(name);
  if (n.length < 2) return null;
  const only = (l: Account[]) => (l.length === 1 ? l[0] : null);
  const exact = accounts.filter((a) => norm(a.name) === n);
  if (exact.length) return only(exact);
  const words = accounts.filter((a) => a.name.toLowerCase().split(/[^a-z0-9]+/).includes(n));
  if (words.length) return only(words);
  return /^(tunai|cash|dompet)$/.test(n) ? only(accounts.filter((a) => a.type === 'cash')) : null;
}

/** Longest run of words at the start (or end) of `words` that names an account. */
function accountAt(words: string[], accounts: Account[], end: boolean): { account: Account; used: number } | null {
  for (let k = Math.min(4, words.length); k >= 1; k--) {
    const account = matchAccount((end ? words.slice(-k) : words.slice(0, k)).join(' '), accounts);
    if (account) return { account, used: k };
  }
  return null;
}

/** Finds "<keyword> <account>" anywhere and removes it from the words. */
function takeAfter(words: string[], keyword: RegExp, accounts: Account[]): Account | null {
  for (let i = 0; i < words.length - 1; i++) {
    if (!keyword.test(words[i])) continue;
    const hit = accountAt(words.slice(i + 1), accounts, false);
    if (hit) { words.splice(i, 1 + hit.used); return hit.account; }
  }
  return null;
}

function takeDate(text: string, today: string): { date: string | null; text: string; said?: boolean } {
  const drop = (m: RegExpExecArray) => `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`;
  let m = /\b(kemarin lusa|lusa kemarin|kemarin|kemaren|hari ini|tadi(?: pagi| siang| sore| malam)?|barusan)\b/i.exec(text);
  if (m) return { date: addDays(today, /lusa/i.test(m[1]) ? -2 : /^kemar/i.test(m[1]) ? -1 : 0), text: drop(m), said: true };
  m = /\b(?:tgl|tanggal)\s+(\d{1,2})(?:\s+(jan|feb|mar|apr|mei|jun|jul|agu|sep|okt|nov|des)[a-z]*)?\b/i.exec(text);
  if (!m) return { date: today, text };
  const { y, m: month } = parseYMD(today);
  const named = m[2] ? MONTHS.indexOf(m[2].toLowerCase()) + 1 : 0;
  let date = toYMD(y, named || month, Number(m[1]));
  if (!isValidDate(date) && !named) return { date: null, text };
  if (date > today) { // "tgl 28" early in the month means last month
    if (named) date = toYMD(y - 1, named, Number(m[1]));
    else { const p = parseYMD(addDays(startOfMonth(today), -1)); date = toYMD(p.y, p.m, Math.min(Number(m[1]), daysInMonth(p.y, p.m))); }
  }
  return { date: isValidDate(date) ? date : null, text: drop(m), said: true };
}

function parseItem(raw: string, accounts: Account[], today: string, carried: string | null = null): (QuickItem & { said?: boolean }) | string {
  const label = `“${raw.trim()}”`;
  const d = takeDate(raw.replace(/\s+/g, ' ').trim(), today);
  if (!d.date) return `Tanggal di ${label} tidak valid.`;
  const found = findAmounts(d.text);
  if (!found.length) return `Nominal di ${label} belum terbaca. Contoh: kopi 25rb`;
  if (found.length > 1) return `Ada lebih dari satu nominal di ${label}. Pisahkan dengan koma.`;
  const [{ start, end, value }] = found;
  if (value > 999_999_999_999) return `Nominal di ${label} terlalu besar.`;
  const left = /^\s*(?:terus|trus|lalu|kemudian|habis itu|abis itu)\s+(\S.*)$/i.exec(d.text.slice(end));
  if (left) return `Nominal untuk “${left[1].trim()}” belum disebut.`;
  const rest = `${d.text.slice(0, start)} ${d.text.slice(end)}`.replace(/\s+/g, ' ').replace(/^[\s\-:=]+|[\s\-:=]+$/g, '');
  let words = rest.split(' ').filter(Boolean);
  const item = { amount: value, date: d.said ? d.date : carried ?? d.date, said: d.said };

  const topup = /^(?:top\s?-?up|isi saldo)\b/i.exec(rest);
  if (topup) {
    words = rest.slice(topup[0].length).split(' ').filter((w) => w && !/^ke$/i.test(w));
    const account = takeAfter(words, /^(dari|pakai|pake|via|lewat)$/i, accounts);
    const to = matchAccount(words.join(' '), accounts);
    if (!to) return `Akun tujuan top up di ${label} belum ada di FinTrack.`;
    return { ...item, type: 'transfer', title: `Top up ${to.name}`, account, toAccount: to };
  }
  const withdraw = /^(?:tarik|ambil) tunai\b/i.exec(rest);
  if (withdraw) {
    const cash = matchAccount('tunai', accounts);
    if (!cash) return 'Tarik tunai perlu tepat satu akun jenis Uang tunai.';
    words = rest.slice(withdraw[0].length).split(' ').filter((w) => w && !/^(dari|di|atm)$/i.test(w));
    const account = words.length ? matchAccount(words.join(' '), accounts) : null;
    if (!account) return `Sebut akun asalnya, contoh: tarik tunai 300rb ${accounts.find((a) => a.type === 'bank')?.name.toLowerCase() ?? 'bca'}`;
    return { ...item, type: 'transfer', title: 'Tarik tunai', account, toAccount: cash };
  }

  let account = takeAfter(words, /^(pakai|pake|via|dari|lewat)$/i, accounts);
  if (!account && words.length > 1) {
    const hit = accountAt(words.slice(1), accounts, true); // never the whole text: "dompet 150rb" is a purchase
    if (hit) { account = hit.account; words = words.slice(0, -hit.used); if (words.length > 1 && /^(ke|masuk)$/i.test(words[words.length - 1])) words.pop(); }
  }
  const debt = readDebt(words.join(' '));
  const split = debt ? null : readSplit(words.join(' '));
  if (split && 'error' in split) return split.error;
  if (split) words = (split.title || 'Patungan').split(' ');
  const spoken = cleanSpokenTitle(words.join(' '));
  const type: TxType = INCOME.test(spoken) || debt?.kind === 'repaid' || debt?.kind === 'borrow' ? 'income' : 'expense';
  const title = spoken.replace(/^[\s.,\-:=]+|[\s.,\-:=]+$/g, '');
  if (!/[a-z]{2}/i.test(title)) return `Tambahkan keterangan untuk ${label}. Contoh: kopi 25rb`;
  return { ...item, type, title: (title[0].toUpperCase() + title.slice(1)).slice(0, 80), account, toAccount: null, ...(debt ? { debt } : {}), ...(split ? { split: split.people } : {}) };
}

/** How much of the text after an amount still describes that purchase: "pakai BCA", "BCA", "di warteg". */
function ownedLength(gap: string, accounts: Account[]): number {
  const words = gap.trim().split(/\s+/).filter(Boolean);
  const first = /^(pakai|pake|via|dari|lewat)$/i.test(words[0] ?? '') ? 1 : 0;
  const hit = accountAt(words.slice(first), accounts, false);
  let used = hit ? first + hit.used : /^di$/i.test(words[0] ?? '') ? 2 : 0;
  if (used >= words.length) used = 0; // nothing would be left to name the next purchase
  if (!used) return 0;
  const m = new RegExp(`^\\s*(?:\\S+\\s+){${used}}`).exec(gap);
  return m ? m[0].length : 0;
}

/** "semua pakai gopay" said once for the whole list. */
function takeForAll(text: string, accounts: Account[]): { text: string; account: Account | null } {
  const m = /[\s,.]*\b(?:itu\s+)?semua(?:nya)?\s+(?:pakai|pake|via|dari|lewat)\s+([^,.;\n]+?)[\s.]*$/i.exec(text);
  const account = m ? matchAccount(m[1], accounts) : null;
  return m && account ? { text: text.slice(0, m.index), account } : { text, account: null };
}

export function parseQuick(text: string, accounts: Account[], today: string): QuickResult {
  const all = takeForAll(wordsToNumbers(text).replace(/\brp\.\s*/gi, 'rp '), accounts);
  const items: QuickItem[] = [];
  for (const line of all.text.split(/\n+/)) {
    // A comma followed by a digit belongs to the number ("1,5jt"); a full stop followed by a space ends a dictated sentence.
    const parts: string[] = [];
    for (const p of line.split(/;|,(?!\d)|[.!]\s+|\s\+\s/)) {
      if (!/[a-z0-9]/i.test(p)) continue;
      const prev = parts[parts.length - 1];
      // "patungan sama Budi, Ani": the comma belongs to the list of names.
      if (prev && SPLIT_WORD.test(prev) && !findAmounts(p).length) parts[parts.length - 1] = `${prev} dan ${p.trim()}`;
      else parts.push(p);
    }
    let carried: string | null = null; // "kemarin kopi 25rb, parkir 2rb": both were yesterday
    for (const part of parts) {
      for (const piece of splitByAmounts(part, findAmounts(part), (gap) => ownedLength(gap, accounts))) {
        const r = parseItem(piece, accounts, today, carried);
        if (typeof r === 'string') return { items: null, error: r };
        const { said, ...item } = r;
        if (said) carried = item.date;
        if (/^(?:jadi\s+)?(?:total(?:nya)?|semua(?:nya)?|jumlah(?:nya)?)(?:\s+jadi)?$/i.test(item.title)) {
          // A spoken total is a check, not a purchase.
          const sum = items.reduce((s, x) => s + (x.type === 'expense' ? x.amount : 0), 0);
          if (items.length && sum === item.amount) continue;
          if (items.length) return { items: null, error: `Totalnya tidak cocok: yang disebut ${item.amount.toLocaleString('id-ID')}, jumlahnya ${sum.toLocaleString('id-ID')}.` };
        }
        items.push(all.account && !item.account && item.type !== 'transfer' ? { ...item, account: all.account } : item);
      }
    }
  }
  return { items, error: null };
}
