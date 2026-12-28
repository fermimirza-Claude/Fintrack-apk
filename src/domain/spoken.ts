/** Understands dictated Indonesian: number words, and several purchases said in one breath. Pure logic. */

const DIGIT: Record<string, number> = { satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, delapan: 8, lapan: 8, sembilan: 9 };
const SLANG: Record<string, number> = { gopek: 500, seceng: 1000, goceng: 5000, ceban: 10000, goban: 50000, noban: 20000 };
const MULT: Record<string, number> = { ribu: 1e3, rebu: 1e3, juta: 1e6 };

/** 1..999 from position i: "dua ratus lima puluh". `hundreds` tells whether "ratus" was said. */
function small(w: string[], i: number): { value: number; next: number; big: boolean } | null {
  let value = 0;
  let k = i;
  if (w[k] === 'seratus') { value = 100; k++; } else if (DIGIT[w[k]] && w[k + 1] === 'ratus') { value = DIGIT[w[k]] * 100; k += 2; }
  if (w[k] === 'sepuluh') { value += 10; k++; } else if (w[k] === 'sebelas') { value += 11; k++; }
  else if (DIGIT[w[k]] && w[k + 1] === 'belas') { value += DIGIT[w[k]] + 10; k += 2; }
  else if (DIGIT[w[k]] && w[k + 1] === 'puluh') {
    value += DIGIT[w[k]] * 10; k += 2;
    // "dua puluh dua puluh ribu" is two numbers, "dua puluh dua" is one.
    if (DIGIT[w[k]] && !/^(puluh|belas|ratus)$/.test(w[k + 1] ?? '')) { value += DIGIT[w[k]]; k++; }
  } else if (DIGIT[w[k]] && !/^(puluh|belas|ratus)$/.test(w[k + 1] ?? '')) { value += DIGIT[w[k]]; k++; }
  return k > i ? { value, next: k, big: value >= 100 } : null;
}

/** One spoken amount from position i, or null when the words there are not one ("dua kopi"). */
function amountAt(w: string[], i: number): { value: number; next: number } | null {
  if (SLANG[w[i]]) return { value: SLANG[w[i]], next: i + 1 };
  let total = 0;
  let k = i;
  let limit = Infinity; // juta, then ribu, then the rest: never the same size twice
  for (;;) {
    if ((w[k] === 'seribu' && limit > 1e3) || (w[k] === 'sejuta' && limit > 1e6)) { limit = w[k] === 'seribu' ? 1e3 : 1e6; total += limit; k++; continue; }
    if (w[k] === 'setengah' && MULT[w[k + 1]] && MULT[w[k + 1]] < limit) { limit = MULT[w[k + 1]]; total += limit / 2; k += 2; continue; }
    const s = small(w, k);
    if (!s) break;
    const half = w[s.next] === 'setengah';
    const mult = MULT[w[s.next + (half ? 1 : 0)]];
    if (mult && mult < limit) { total += (s.value + (half ? 0.5 : 0)) * mult; limit = mult; k = s.next + (half ? 2 : 1); continue; }
    // A rest without unit counts only from "ratus" up, so "dua puluh ribu dua roti" stays 20.000.
    if (total > 0 && s.big && !mult) { total += limit === 1e6 ? s.value * 1e3 : s.value; k = s.next; } else if (total === 0 && s.big && !mult) { total = s.value; k = s.next; }
    break;
  }
  return total > 0 ? { value: Math.round(total), next: k } : null;
}

/** "kopi dua puluh lima ribu" -> "kopi 25000". Counting words such as "dua roti" stay as they are. */
export function wordsToNumbers(text: string): string {
  const t = text
    .replace(/\b(\d+)\s+setengah\s+(ribu|juta)\b/gi, '$1,5 $2')
    .replace(/\b(\d+)\s*(ribu|rebu|rb)\s+(\d{3})\b(?!\s*(?:rb|ribu|rebu|k|jt|juta)\b)(?![.,]\d)/gi, (_m, a: string, _u, b: string) => String(Number(a) * 1000 + Number(b)));
  const parts = t.split(/([^A-Za-z]+)/); // words at even positions, separators between them
  const words = parts.filter((_, i) => i % 2 === 0).map((x) => x.toLowerCase());
  let out = '';
  for (let i = 0; i < words.length;) {
    // Only plain spaces may join the words of one number.
    let end = i + 1;
    while (end < words.length && /^\s+$/.test(parts[end * 2 - 1])) end++;
    const hit = amountAt(words.slice(i, end), 0);
    const next = hit ? i + hit.next : i + 1;
    out += (hit ? String(hit.value) : parts[i * 2]) + (parts[next * 2 - 1] ?? '');
    i = next;
  }
  return out;
}

const CONNECT = 'terus|trus|lalu|kemudian|habis itu|abis itu|setelah itu|sama|dan|plus|tambah|juga';
const LEADING = new RegExp(`^(?:\\s|,|(?:${CONNECT})\\b)+`, 'i');
const STRONG = /(?:^|\s)(?:terus|trus|lalu|kemudian|habis itu|abis itu|setelah itu)\s/i;
const SHARED = /^\s*(?:patungan|urunan|dibagi|bagi\s+\d|split)/i;
const FIRST_CONNECT = new RegExp(`(?:^|\\s)(?:${CONNECT})\\s`, 'i');

/**
 * Cuts one sentence with several amounts into one piece per amount.
 * `ownedLength`: how much of the start of a gap still belongs to the amount before it ("pakai BCA").
 */
export function splitByAmounts(text: string, found: { start: number; end: number }[], ownedLength: (gap: string) => number): string[] {
  if (found.length < 2) return [text];
  const amountFirst = !/[a-z]{2}/i.test(text.slice(0, found[0].start).replace(/\b(?:rp|tadi|kemarin|kemaren|barusan)\b/gi, ''));
  const pieces: string[] = [];
  let from = 0;
  for (let i = 0; i < found.length - 1; i++) {
    const gapStart = found[i].end;
    const gap = text.slice(gapStart, found[i + 1].start);
    // In "300rb patungan sama Budi dan Ani terus …" only "terus" starts the next purchase.
    const word = (SHARED.test(gap) ? STRONG : FIRST_CONNECT).exec(gap);
    let cut: number;
    if (word) cut = gapStart + word.index;
    else if (amountFirst) cut = found[i + 1].start;
    else cut = gapStart + ownedLength(gap);
    pieces.push(text.slice(from, cut));
    from = cut;
  }
  pieces.push(text.slice(from));
  return pieces.map((p) => p.replace(LEADING, '').trim());
}

const BEFORE = /^(?:(?:pagi(?:nya)?|siang(?:nya)?|sore(?:nya)?|malam(?:nya)?|tolong|catat(?:kan)?|dong|aku|saya|gue|gua|gw|kita|barusan|tadi|udah|sudah|abis|habis|terus|trus|lalu|kemudian|sama|plus|juga|dan|ada|untuk|buat|beli|bayar|keluar|pengeluaran)\s+)+(?=\S)/i;
const AFTER = /(?:\s+(?:seharga|harganya|harga|sebesar|senilai|habis|abis|kena|cuma|sekitar|itu|ya|dong|deh|sih|nih|tolong|catat))+$/i;
/** Drops filler around the name: "aku beli kopi seharga" -> "kopi". */
export function cleanSpokenTitle(title: string): string {
  return title.replace(AFTER, '').replace(BEFORE, '').replace(AFTER, '').trim();
}
