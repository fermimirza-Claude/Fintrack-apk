/** Finds total, shop and date in the text of a photographed receipt. Pure logic; unclear values stay empty. */
import { addDays, isValidDate, toYMD } from './dates';

/** One line as the text recognizer returns it, with its place in the photo. */
export interface OcrLine { text: string; left: number; top: number; right: number; bottom: number }
export interface ReceiptInfo { total: number | null; store: string | null; date: string | null }

/** Name and price of one receipt row often come back as separate lines: join what stands at the same height. */
export function receiptRows(lines: OcrLine[]): string[] {
  const rows: { mid: number; h: number; items: OcrLine[] }[] = [];
  for (const l of [...lines].sort((a, b) => a.top + a.bottom - b.top - b.bottom)) {
    if (!l.text.trim()) continue;
    const mid = (l.top + l.bottom) / 2;
    const h = Math.max(1, l.bottom - l.top);
    const row = rows[rows.length - 1];
    if (row && Math.abs(row.mid - mid) < Math.min(row.h, h) * 0.55) {
      row.items.push(l);
      row.mid = row.items.reduce((s, x) => s + (x.top + x.bottom) / 2, 0) / row.items.length;
    } else rows.push({ mid, h, items: [l] });
  }
  return rows.map((r) => r.items.sort((a, b) => a.left - b.left).map((x) => x.text.trim()).join(' '));
}

/** Money at the end of a row. "O" and "l" inside a number are misread digits. */
export function lastAmount(row: string): number | null {
  const fixed = row.replace(/(?<=[\d.,])[oO](?=[\d.,oO]|\b)/g, '0').replace(/(?<=\d[.,]?)[lI](?=\d)/g, '1').replace(/(\d)\s*([.,])\s+(\d{3})\b/g, '$1$2$3');
  const all = [...fixed.matchAll(/(?<![\d.,/:-])(\d{1,3}(?:[.,]\d{3})+|\d{3,9}|\d{1,3}(?: \d{3})+)(?:[.,]\d{2})?(?![\d/:-]|[.,]\d)/g)];
  if (!all.length) return null;
  const n = parseInt(all[all.length - 1][1].replace(/[^\d]/g, ''), 10);
  return n >= 100 && n <= 999_999_999 ? n : null;
}

const NOT_TOTAL = /sub\s*-?\s*total|total\s*(?:item|qty|quantity|barang|disc|diskon|hemat|poin|point|ppn|pajak|dpp|tax|harga\s*normal)|(?:item|qty|hemat|diskon|ppn|dpp)\s*[:=]/i;
const STRONG = /grand\s*total|total\s*(?:bayar|belanja|tagihan|pembayaran|transaksi|akhir|due|amount)|(?:harus|yang)\s*dibayar|amount\s*due|net\s*total/i;
const WEAK = /\bt[o0]tal\b|\bjumlah\b|\btagihan\b/i;
const PAID = /\b(?:tunai|cash|bayar|dibayar|uang)\b/i;
const CHANGE = /\b(?:kembali(?:an)?|change|kembalian)\b/i;

function findTotal(rows: string[]): number | null {
  const at = (i: number) => lastAmount(rows[i]) ?? (i + 1 < rows.length && !/[a-z]{3}/i.test(rows[i + 1]) ? lastAmount(rows[i + 1]) : null);
  const pick = (re: RegExp) => {
    for (let i = rows.length - 1; i >= 0; i--) if (re.test(rows[i]) && !NOT_TOTAL.test(rows[i]) && !CHANGE.test(rows[i])) { const n = at(i); if (n) return n; }
    return null;
  };
  const total = pick(STRONG) ?? pick(WEAK);
  if (total) return total;
  // Without a readable total: cash given minus change is the same number.
  const change = rows.findIndex((r) => CHANGE.test(r));
  const paid = rows.findIndex((r) => PAID.test(r) && !CHANGE.test(r));
  const [c, p] = [change >= 0 ? at(change) : null, paid >= 0 ? at(paid) : null];
  return c !== null && p !== null && p > c ? p - c : null;
}

const NOT_STORE = /\b(?:jl|jln|jalan|telp|tlp|phone|npwp|no|kec|kel|kota|kab|rt|rw|blok|ruko|lantai|struk|nota|receipt|invoice|selamat|welcome|terima|kasir|tanggal|www|pt|cv)\b|\.com|\.id\b|\d{4,}|\d{1,2}[/:.-]\d{2}/i;

function findStore(rows: string[]): string | null {
  for (const r of rows.slice(0, 6)) {
    const t = r.replace(/[^\p{L}\p{N}&'. -]/gu, ' ').replace(/\s+/g, ' ').trim();
    if ((t.match(/\p{L}/gu) ?? []).length < 3 || NOT_STORE.test(t) || lastAmount(t)) continue;
    const name = t === t.toUpperCase() ? t.toLowerCase().replace(/(^|[\s&.-])\p{L}/gu, (x) => x.toUpperCase()) : t;
    return name.slice(0, 40).trim();
  }
  return null;
}

const MON = ['jan', 'feb', 'mar', 'apr', 'mei', 'jun', 'jul', 'agu', 'sep', 'okt', 'nov', 'des'];
const MON_EN: Record<string, number> = { may: 5, aug: 8, ags: 8, oct: 10, dec: 12 };

function findDate(rows: string[], today: string): string | null {
  const year = (s: string) => (s.length === 2 ? 2000 + Number(s) : Number(s));
  for (const r of rows) {
    let m = /(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(r);
    let d = m ? toYMD(Number(m[1]), Number(m[2]), Number(m[3])) : null;
    if (!d && (m = /(?<!\d)(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)/.exec(r))) d = toYMD(year(m[3]), Number(m[2]), Number(m[1]));
    if (!d && (m = /(?<!\d)(\d{1,2})[\s-]([a-z]{3})[a-z]*[\s-](\d{4}|\d{2})(?!\d)/i.exec(r))) {
      const k = m[2].toLowerCase();
      const month = MON.indexOf(k) + 1 || MON_EN[k];
      if (month) d = toYMD(year(m[3]), month, Number(m[1]));
    }
    // A misread digit gives a date in the future or years ago; then today is the better guess.
    if (d && isValidDate(d) && d <= today && d >= addDays(today, -400)) return d;
  }
  return null;
}

export function readReceipt(lines: OcrLine[], today: string): ReceiptInfo {
  const rows = receiptRows(lines);
  return { total: findTotal(rows), store: findStore(rows), date: findDate(rows, today) };
}
