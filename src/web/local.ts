/**
 * What the user does, applied to the local data. The same rules as the desktop app's db.rs
 * (validation, counters, difficulty), so a word behaves the same in both.
 */
import type { Article, ImportRow, StatDay, StoryData, Story, Word, WordInput } from "../lib/types";
import { cleanText, State, TEXT, wordKey, type Row } from "./sync-core";
import { localDay } from "../lib/util";

export const uuid = (): string =>
  crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (+c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (+c / 4)))).toString(16));

const txt = (s: string | null | undefined) => cleanText(s ?? "").trim();
const clamp = (n: unknown, lo: number, hi: number, def: number) => {
  const v = Number(n ?? def);
  return Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : def));
};
const int = (n: unknown, lo: number, hi: number, def: number) => Math.round(clamp(n, lo, hi, def));
const isoDate = (s: unknown): string | null => {
  if (typeof s !== "string" || !s.trim()) return null;
  const d = new Date(s.trim());
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
export const cleanArticle = (a: unknown): Article => {
  const x = String(a ?? "").trim().toLowerCase();
  return x === "der" || x === "die" || x === "das" ? x : "none";
};
export function cleanCategories(c: readonly unknown[] | undefined): string[] {
  const out: string[] = [];
  for (const x of c ?? []) {
    const v = [...txt(String(x ?? ""))].slice(0, 40).join("");
    if (v && !out.some((o) => o.toLowerCase() === v.toLowerCase())) out.push(v);
  }
  return out.length ? out : ["Genel"];
}

export class Local {
  constructor(private s: State, private clock: () => Date = () => new Date()) {}
  private now = () => this.clock().toISOString();
  private day = () => localDay(this.clock());

  /** follows a word that got another id while a page still showed the old one */
  id(id: string): string {
    const a = (this.s.kv.get("aliases") ?? {}) as Record<string, string>;
    for (let i = 0; i < 5 && !this.s.words.has(id) && a[id]; i++) id = a[id];
    return id;
  }
  get(id: string): Row {
    const w = this.s.words.get(this.id(id));
    if (!w) throw new Error("Kelime bulunamadı.");
    return w;
  }
  all(): Word[] {
    return [...this.s.words.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? -1 : 1));
  }

  add(i: WordInput, count: boolean): Row {
    const word = txt(i.word);
    if (!word) throw new Error("Kelime boş olamaz.");
    const now = this.now();
    const reviews = int(i.reviews, 0, 1e9, 0);
    const w: Row = {
      id: uuid(), word, article: cleanArticle(i.article), translation: txt(i.translation), sentence: txt(i.sentence),
      grammarInfo: txt(i.grammarInfo), category: cleanCategories(i.category), repetition: int(i.repetition, 0, 1e6, 0),
      interval: int(i.interval, 0, 3650, 1), easeFactor: clamp(i.easeFactor, 1.3, 5, 2.5), nextReview: isoDate(i.nextReview) ?? now,
      difficultyLevel: int(i.difficultyLevel, 0, 100, 0), mistakes: int(i.mistakes, 0, 1e9, 0), reviews, lapses: int(i.lapses, 0, reviews, 0),
      lastReview: isoDate(i.lastReview), createdAt: isoDate(i.createdAt) ?? now, updatedAt: now, editedAt: now, counted: count,
    };
    this.s.words.set(w.id, w);
    if (count) this.bumpDay(0, 0, 1);
    return w;
  }

  update(id: string, p: WordInput): Row {
    const cur = this.get(id);
    const w: Row = { ...cur, updatedAt: this.now() };
    if (p.word != null) {
      w.word = txt(p.word);
      if (!w.word) throw new Error("Kelime boş olamaz.");
    }
    if (p.article != null) w.article = cleanArticle(p.article);
    if (p.translation != null) w.translation = txt(p.translation);
    if (p.sentence != null) w.sentence = txt(p.sentence);
    if (p.grammarInfo != null) w.grammarInfo = txt(p.grammarInfo);
    if (p.category != null) w.category = cleanCategories(p.category);
    if (p.repetition != null) w.repetition = int(p.repetition, 0, 1e6, 0);
    if (p.interval != null) w.interval = int(p.interval, 0, 3650, 1);
    if (p.easeFactor != null) w.easeFactor = clamp(p.easeFactor, 1.3, 5, 2.5);
    if (p.nextReview != null) {
      const d = isoDate(p.nextReview);
      if (!d) throw new Error("Tarih anlaşılamadı.");
      w.nextReview = d;
    }
    if (p.difficultyLevel != null) w.difficultyLevel = int(p.difficultyLevel, 0, 100, 0);
    if (p.mistakes != null) w.mistakes = int(p.mistakes, 0, 1e9, 0);
    if (p.reviews != null) w.reviews = int(p.reviews, 0, 1e9, 0);
    if (p.lapses != null) w.lapses = int(p.lapses, 0, 1e9, 0);
    if (p.lastReview != null) w.lastReview = isoDate(p.lastReview);
    if (TEXT.some((f) => JSON.stringify(w[f]) !== JSON.stringify(cur[f]))) w.editedAt = w.updatedAt;
    this.s.words.set(w.id, w);
    return w;
  }

  remove(ids: string[]): number {
    let n = 0, today = 0;
    const day = this.day();
    for (const raw of ids) {
      const w = this.s.words.get(this.id(raw));
      if (!w) continue;
      // a word added by hand today and deleted again should not stay in today's "new words"
      if (w.counted && localDay(new Date(w.createdAt)) === day) today++;
      this.s.words.delete(w.id);
      n++;
    }
    if (today) this.bumpDay(0, 0, -today);
    return n;
  }

  review(id: string, p: WordInput, failed: boolean): Row {
    const cur = this.get(id);
    const reviews = cur.reviews + 1;
    const lapses = Math.min(cur.lapses, cur.reviews) + (failed ? 1 : 0);
    const w = this.update(cur.id, {
      ...p, reviews, lapses, lastReview: this.now(), mistakes: failed ? cur.mistakes + 1 : p.mistakes,
      difficultyLevel: Math.round((lapses / reviews) * 100),
    });
    this.bumpDay(1, 0, 0);
    return w;
  }

  undoReview(id: string, before: WordInput, day: string): Row {
    const w = { ...this.update(id, { ...before, lastReview: undefined }), lastReview: isoDate(before.lastReview) };
    this.s.words.set(w.id, w);
    const st = this.s.stats.get(day);
    if (st) this.s.stats.set(day, { ...st, reviewCount: Math.max(0, st.reviewCount - 1) });
    return w;
  }

  bumpMistakes(id: string, delta: number): number {
    const cur = this.get(id);
    const w = { ...cur, mistakes: Math.max(0, cur.mistakes + delta), updatedAt: this.now() };
    this.s.words.set(w.id, w);
    return w.mistakes;
  }

  bumpDay(r: number, p: number, n: number) {
    const date = this.day();
    const st = this.s.stats.get(date) ?? { date, reviewCount: 0, practiceCount: 0, newWords: 0 };
    this.s.stats.set(date, {
      date, reviewCount: Math.max(0, st.reviewCount + r), practiceCount: Math.max(0, st.practiceCount + p), newWords: Math.max(0, st.newWords + n),
    });
  }

  saveScore(mode: string, score: number, combo: number): boolean {
    const o = this.s.scores.get(mode) ?? { mode, bestScore: 0, bestCombo: 0 };
    score = Math.round(score || 0); combo = Math.round(combo || 0);
    if (score <= o.bestScore && combo <= o.bestCombo) return false;
    this.s.scores.set(mode, { mode, bestScore: Math.max(score, o.bestScore), bestCombo: Math.max(combo, o.bestCombo) });
    return score > o.bestScore;
  }

  /** keeps the 50 newest, like the desktop app */
  saveStory(data: StoryData): Story {
    const ids = [...this.s.stories.values()].map((x) => x.id);
    const st: Story = { id: Math.max(0, ...ids) + 1, createdAt: this.now(), data };
    this.s.stories.set(String(st.id), st);
    for (const old of [...this.s.stories.values()].sort((a, b) => b.id - a.id).slice(50)) this.s.stories.delete(String(old.id));
    return st;
  }

  importRows(rows: ImportRow[], onExisting: "skip" | "update" | "add", progress: boolean) {
    const res = { added: 0, updated: 0, skipped: 0 };
    const byKey = new Map([...this.s.words.values()].map((w) => [wordKey(w), w.id]));
    for (const r of rows) {
      if (!r.word.trim()) { res.skipped++; continue; }
      const prog: WordInput = progress
        ? { repetition: r.repetition ?? undefined, interval: r.interval ?? undefined, easeFactor: r.easeFactor ?? undefined, nextReview: r.nextReview ?? undefined, difficultyLevel: r.difficultyLevel ?? undefined, mistakes: r.mistakes ?? undefined,
            reviews: r.reviews ?? undefined, lapses: r.lapses ?? undefined, lastReview: r.lastReview ?? undefined }
        : {};
      const old = byKey.get(wordKey(r));
      if (old && onExisting === "skip") { res.skipped++; continue; }
      if (old && onExisting === "update") {
        // an empty cell in the file never empties a field
        this.update(old, {
          translation: r.translation.trim() || undefined, sentence: r.sentence.trim() || undefined, grammarInfo: r.grammarInfo.trim() || undefined,
          category: r.category.length ? r.category : undefined, ...prog,
        });
        res.updated++;
        continue;
      }
      const w = this.add({ ...r, ...prog, createdAt: r.createdAt ?? undefined, ...(progress ? {} : { repetition: 0, interval: 1, easeFactor: 2.5, nextReview: undefined, difficultyLevel: 0, mistakes: 0, reviews: 0, lapses: 0, lastReview: undefined }) } as WordInput, false);
      // the same word further down the file is then "existing" too
      if (onExisting !== "add") byKey.set(wordKey(w), w.id);
      res.added++;
    }
    return res;
  }

  importStats(days: StatDay[]) {
    const res = { added: 0, updated: 0, skipped: 0 };
    for (const d of days) {
      const o = this.s.stats.get(d.date);
      if (!o) { this.s.stats.set(d.date, { date: d.date, reviewCount: d.reviewCount, practiceCount: d.practiceCount, newWords: 0 }); res.added++; continue; }
      const n = { ...o, reviewCount: Math.max(o.reviewCount, d.reviewCount), practiceCount: Math.max(o.practiceCount, d.practiceCount) };
      if (n.reviewCount === o.reviewCount && n.practiceCount === o.practiceCount) { res.skipped++; continue; }
      this.s.stats.set(d.date, n);
      res.updated++;
    }
    return res;
  }
}
