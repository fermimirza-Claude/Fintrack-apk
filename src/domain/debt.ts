/** Reads debts and shared bills out of a short note. Pure logic. */

/** Hidden account that holds what others owe (positive) and what the user owes (negative). */
export const DEBT_ACCOUNT_ID = 'acc_debts';
export const DEBT_ACCOUNT_NAME = 'Utang & piutang';

/** lend: they get my money. borrow: I get theirs. repaid: they pay me back. repay: I pay them back. */
export type DebtKind = 'lend' | 'borrow' | 'repaid' | 'repay';
export interface DebtNote { kind: DebtKind; person: string }

export const DEBT_TITLE: Record<DebtKind, (p: string) => string> = {
  lend: (p) => `Pinjaman ke ${p}`,
  borrow: (p) => `Pinjam dari ${p}`,
  repaid: (p) => `${p} bayar utang`,
  repay: (p) => `Bayar utang ke ${p}`,
};

const FILLER = /^(?:(?:tadi|barusan|tolong|catat(?:kan)?|terus|trus|lalu|kemudian|dan|si|kemarin|kemaren|hari ini)\s+)+/i;
const TAIL = /(?:\s+(?:sebesar|senilai|sebanyak|ya|dong|deh|sih|uang|duit|itu))+$/i;
const ME = '(?:aku|saya|gue|gua|gw)';
const MONEY = '(?:\\s+(?:uang|duit))?';
const OWE = '(?:utang|hutang|pinjaman)(?:nya)?';
const NAME = "([a-z][a-z.'-]*(?:\\s+[a-z][a-z.'-]*){0,2})";
const TO = '(?:ke|kepada|sama|dari|dengan|ama)';
const NOT_A_NAME = /^(?:aku|saya|gue|gua|gw|kita|uang|duit|utang|hutang|buku|bayar|beli|cicilan|orang|teman|kopi|makan)$/i;

export const personName = (s: string) => s.trim().replace(/\s+/g, ' ').replace(/^si\s+/i, '').split(' ')
  .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(' ').slice(0, 40);

const RULES: [DebtKind, RegExp][] = [
  // "pinjamin Budi", "kasih pinjam ke Budi"
  ['lend', new RegExp(`^(?:${ME}\\s+)?(?:pinjamin|pinjemin|pinjami|minjemin|minjamin|meminjamkan|pinjamkan|talangin|nalangin|(?:kasih|ngasih|beri)\\s+pinjam(?:an)?)${MONEY}(?:\\s+(?:ke|kepada|buat|untuk))?\\s+${NAME}$`, 'i')],
  // "aku pinjam ke Budi", "ngutang sama Budi"
  ['borrow', new RegExp(`^(?:${ME}\\s+)?(?:pinjam|pinjem|minjam|minjem|meminjam|ngutang|berutang|utang|hutang)${MONEY}\\s+${TO}\\s+${NAME}$`, 'i')],
  // "bayar utang ke Budi", "balikin uang Budi"
  ['repay', new RegExp(`^(?:${ME}\\s+)?(?:(?:bayar|lunasin|lunasi|cicil|nyicil|melunasi)\\s+${OWE}|(?:balikin|kembaliin|kembalikan|ngembaliin)(?:\\s+(?:uang|duit|utang|hutang|pinjaman)))(?:\\s+${TO})?\\s+${NAME}$`, 'i')],
  // "Budi bayar utang", "Budi balikin uang"
  ['repaid', new RegExp(`^${NAME}\\s+(?:(?:bayar|lunasin|cicil|nyicil|melunasi)\\s+${OWE}|(?:balikin|kembaliin|kembalikan|ngembaliin|mengembalikan)(?:\\s+(?:uang|duit|utang|hutang|pinjaman))?)$`, 'i')],
  // "Budi pinjam", "Budi ngutang"
  ['lend', new RegExp(`^${NAME}\\s+(?:pinjam|pinjem|minjam|minjem|meminjam|ngutang|berutang|utang|hutang)${MONEY}$`, 'i')],
];

/** `text`: the note without its amount, e.g. "Budi pinjam". Null when it is not about a debt. */
export function readDebt(text: string): DebtNote | null {
  const t = text.replace(/\b(?:udah|sudah|udh|barusan|baru|mau)\s+/gi, '').replace(/\s+/g, ' ').trim().replace(FILLER, '').replace(TAIL, '').trim();
  for (const [kind, re] of RULES) {
    const m = re.exec(t);
    if (!m) continue;
    const name = m[1].replace(TAIL, '').replace(/^si\s+/i, '');
    if (name.split(' ').some((w) => NOT_A_NAME.test(w))) continue;
    return { kind, person: personName(name) };
  }
  return null;
}

/** Marks a shared bill. Used to keep "…, Ani" with the names before it. */
export const SPLIT_WORD = /\b(?:patungan|dibagi|bagi\s+\d+|split\s*bill|urunan)\b/i;
const CALLED = /^(?:mbak|mba|mas|pak|bapak|bu|ibu|kak|bang|abang|om|tante|dek|adik|ko|koh|ci|cici|teh|kang|bro|sis)$/i;
const SPLIT = /^(.*?)\s*\b(?:patungan|urunan|split\s*bill|dibagi(?:\s+rata)?|bagi(?=\s+\d))\b(?:\s+(\d{1,2})(?:\s+orang)?)?(?:\s+(?:sama|dengan|bareng|ama|dgn|bertiga|berempat|berdua))*\s*(.*)$/i;

export type SplitNote = { title: string; people: string[] } | { error: string };

/** "makan patungan sama Budi dan Ani" -> title and names (without the user). Null when nothing is shared. */
export function readSplit(text: string): SplitNote | null {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!SPLIT_WORD.test(t)) return null;
  const m = SPLIT.exec(t);
  if (!m) return null;
  // "patungan makan sama Budi": the purchase comes after the word instead of before it.
  const after = !m[1].trim() ? /^(.+?)\s+(?:sama|dengan|bareng|ama)\s+(.+)$/i.exec(m[3]) : null;
  const list = (parts: string[]) => {
    const out: string[] = [];
    for (const raw of parts) {
      const name = personName(raw.replace(TAIL, ''));
      if (name && !/^(?:aku|saya|gue|gua|gw)$/i.test(name) && !out.some((p) => p.toLowerCase() === name.toLowerCase())) out.push(name);
    }
    return out;
  };
  const groups = (after ? after[2] : m[3]).split(/\s*(?:,|&|\bdan\b|\bsama\b|\bdengan\b)\s*/i);
  let people = list(groups);
  // Speech has no commas: "Budi Rina dan Dewi" may be two or three people. "Mbak Sari" is one.
  const split = people.flatMap((p) => p.split(' ').reduce<string[]>((o, w) => { if (o.length && CALLED.test(o[o.length - 1])) o[o.length - 1] += ` ${w}`; else o.push(w); return o; }, []));
  if (split.length > people.length) {
    if (m[2] && Number(m[2]) === split.length + 1) people = split;
    else if (!m[2]) return { error: `“${people.find((p) => !split.includes(p))}” itu satu orang atau lebih? Pisahkan nama dengan “dan”, atau sebut jumlahnya, contoh: dibagi ${split.length + 1}` };
  }
  if (!people.length) return { error: 'Sebut nama yang ikut patungan. Contoh: makan 300rb patungan sama Budi dan Ani' };
  if (m[2] && Number(m[2]) !== people.length + 1) return { error: `Dibagi ${m[2]} berarti Anda dan ${Number(m[2]) - 1} orang lain, tapi yang disebut ${people.length} nama.` };
  return { title: (after ? after[1] : m[1]).trim(), people };
}

/** Equal shares in whole rupiah. The user takes the remainder, so the parts always add up. */
export function splitShares(total: number, friends: number): { mine: number; each: number } {
  const each = Math.floor(total / (friends + 1));
  return { each, mine: total - each * friends };
}
