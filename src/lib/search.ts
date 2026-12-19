/**
 * Typo-tolerant search (the web app's engine): umlauts and Turkish/Azerbaijani
 * letters are folded ("pencere" finds "pəncərə", "grunden" finds "gründen"),
 * small typos are forgiven ("Fentser" → "Fenster") and results are ranked.
 */
import type { Word } from "./types";

export function normalize(text: string | null | undefined): string {
  if (!text) return "";
  return String(text)
    .toLocaleLowerCase("tr")
    .replace(/ß/g, "ss")
    .replace(/ə/g, "e")
    .replace(/[ıİ]/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function editDistance(a: string, b: string, limit = 3): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev2: number[] | null = null;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array<number>(b.length + 1);
    cur[0] = i;
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        cur[j] = Math.min(cur[j], prev2[j - 2] + 1);
      }
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > limit) return limit + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
}

const tolerance = (len: number) => (len <= 3 ? 0 : len <= 5 ? 1 : 2);

function fieldScore(raw: string, q: string): number {
  const f = normalize(raw);
  if (!f) return 0;
  if (f === q) return 100;
  if (f.startsWith(q)) return 88;
  if (f.includes(q)) return 74;
  const parts = f.split(/[\s,;/()-]+/).filter(Boolean);
  for (const s of parts) {
    if (s === q) return 82;
    if (s.startsWith(q)) return 70;
  }
  const tol = tolerance(q.length);
  if (tol > 0) {
    if (editDistance(f, q, tol) <= tol) return 60;
    for (const s of parts) {
      if (Math.abs(s.length - q.length) <= tol && editDistance(s, q, tol) <= tol) return 52;
      if (s.length > q.length && editDistance(s.slice(0, q.length), q, tol) <= tol) return 44;
    }
  }
  return 0;
}

/** Filters and ranks words for a query (all words when the query is empty). */
export function searchWords(words: Word[], query: string): Word[] {
  const q = normalize(query);
  if (!q) return words;
  const parts = q.split(" ").filter(Boolean);
  const hits: { w: Word; s: number }[] = [];
  for (const w of words) {
    const fields: [string, number][] = [
      [w.word, 1],
      [w.translation, 0.95],
      [w.article !== "none" ? `${w.article} ${w.word}` : "", 0.9],
      [w.grammarInfo, 0.5],
      [w.sentence, 0.45],
      [w.category.join(" "), 0.4],
    ];
    let total = 0;
    let all = true;
    for (const p of parts) {
      let best = 0;
      for (const [v, weight] of fields) {
        if (!v) continue;
        const s = fieldScore(v, p) * weight;
        if (s > best) best = s;
      }
      if (!best) { all = false; break; }
      total += best;
    }
    if (all) hits.push({ w, s: total / parts.length });
  }
  hits.sort((a, b) => b.s - a.s);
  return hits.map((h) => h.w);
}

/** Did the query match a word or meaning directly (not only through typo tolerance)? */
export function hasExactMatch(words: Word[], query: string) {
  const q = normalize(query);
  if (!q) return true;
  return words.some((w) => normalize(w.word).includes(q) || normalize(w.translation).includes(q));
}
