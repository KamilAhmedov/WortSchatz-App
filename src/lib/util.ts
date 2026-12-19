import type { DailyStat, Word } from "./types";

/** Local calendar day as YYYY-MM-DD (not UTC: a review at 01:00 belongs to today). */
export function localDay(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Days in a row with any review or practice; today without activity does not break it. */
export function streak(stats: DailyStat[]) {
  const active = new Set(stats.filter((s) => s.reviewCount + s.practiceCount > 0).map((s) => s.date));
  let n = 0;
  for (let i = 0; i < 1000; i++) {
    if (active.has(localDay(addDays(new Date(), -i)))) n++;
    else if (i > 0) break;
  }
  return n;
}

export function bestStreak(stats: DailyStat[]) {
  const days = stats.filter((s) => s.reviewCount + s.practiceCount > 0).map((s) => s.date).sort();
  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const d of days) {
    run = prev && localDay(addDays(new Date(prev + "T12:00:00"), 1)) === d ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return best;
}

export function todayStat(stats: DailyStat[]) {
  const t = localDay();
  return stats.find((s) => s.date === t) ?? { date: t, reviewCount: 0, practiceCount: 0, newWords: 0 };
}

/** When a word was last seen: last review, else nextReview − interval, else when it was added. */
export function lastSeen(w: Word) {
  if (w.lastReview) return new Date(w.lastReview).getTime();
  if (w.repetition && w.nextReview) return new Date(w.nextReview).getTime() - (w.interval || 0) * 86_400_000;
  return new Date(w.createdAt).getTime();
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function fullWord(w: Pick<Word, "article" | "word">) {
  return w.article && w.article !== "none" ? `${w.article} ${w.word}` : w.word;
}

/** "Mehrfache Worte" → "mehrfache-worte" for file names. */
export function slug(s: string) {
  const map: Record<string, string> = { ə: "e", Ə: "E", ı: "i", İ: "I", ğ: "g", Ğ: "G", ü: "u", Ü: "U", ş: "s", Ş: "S", ö: "o", Ö: "O", ç: "c", Ç: "C", ß: "ss", ä: "a", Ä: "A" };
  return (
    String(s || "")
      .replace(/[əƏıİğĞüÜşŞöÖçÇßäÄ]/g, (h) => map[h] || h)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "liste"
  );
}

export function debounce<A extends unknown[]>(fn: (...a: A) => void, ms: number) {
  let t: ReturnType<typeof setTimeout> | undefined;
  return (...a: A) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

export const CATEGORIES = [
  "Genel", "Seyahat", "Yiyecek/İçecek", "Fiiller", "Sıfatlar",
  "Zaman/Mekan", "Meslekler", "Aile/İnsanlar", "Vücut/Sağlık", "Ev/Eşyalar",
] as const;
