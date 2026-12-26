/**
 * The client side of the synchronisation, without any storage or network of its own.
 *
 * Every client keeps two copies of a word: the one the user works with, and `base`, the state the
 * server had the last time both agreed. What has to be sent is simply the difference between them,
 * so no change can be forgotten, whatever part of the app made it.
 *
 * The server decides conflicts (web/supabase/migrations/0002_sync.sql). Here only two things matter:
 *   - a batch is stored before it is sent and sent again with the same id until an answer arrives
 *   - an answer never overwrites something the user changed while it was on its way
 */
import type { DailyStat, Highscore, Story, Word } from "../lib/types";

export interface Row extends Word {
  /** when the text (not the schedule) was last changed */
  editedAt: string;
  /** added by hand: counts in the "new words" of its day */
  counted: boolean;
}

export type TextField = "word" | "article" | "translation" | "sentence" | "grammarInfo" | "category";
export const TEXT: TextField[] = ["word", "article", "translation", "sentence", "grammarInfo", "category"];
const SRS = ["repetition", "interval", "easeFactor", "nextReview", "lastReview"] as const;
const COUNT = ["reviews", "lapses", "mistakes"] as const;

export interface WordChange {
  row: Row;
  base: boolean;
  text?: Partial<Record<TextField, [unknown, unknown]>>;
  srs?: [Record<string, unknown>, Record<string, unknown>];
  d?: Partial<Record<(typeof COUNT)[number], number>>;
  dup?: boolean;
}
/** `l`: the whole day of a device that is being connected (the better number counts, they are never added) */
export interface StatChange { date: string; r: number; p: number; n: number; l?: boolean }
export interface Request {
  batch: string | null;
  cursor: number;
  limit: number;
  link?: boolean;
  words: WordChange[];
  deletes: { id: string; editedAt: string }[];
  stats: StatChange[];
  scores: { mode: string; score: number; combo: number }[];
  settings: { old: unknown; new: unknown; at: string } | null;
}
export interface Answer {
  uid: string;
  now: string;
  words: Row[];
  gone: string[];
  moved: { from: string; to: string }[];
  rejected: { id: string; error: string }[];
  stats: DailyStat[];
  scores: Highscore[];
  settings: { srs: unknown } | null;
  cursor: number;
  more: boolean;
}
export type Rpc = <T>(fn: string, args: Record<string, unknown>) => Promise<T>;

/* ------------------------------------------------------------------ state */

/** A Map that remembers which keys were touched, so only those are written to storage. */
export class Table<V> extends Map<string, V> {
  touched = new Set<string>();
  override set(k: string, v: V) {
    this.touched?.add(k);
    return super.set(k, v);
  }
  override delete(k: string) {
    if (super.has(k)) this.touched.add(k);
    return super.delete(k);
  }
  override clear() {
    for (const k of this.keys()) this.touched.add(k);
    super.clear();
  }
}

export const TABLES = ["words", "base", "stats", "baseStats", "scores", "baseScores", "stories", "kv"] as const;
export type TableName = (typeof TABLES)[number];

export class State {
  words = new Table<Row>();
  base = new Table<Row>();
  stats = new Table<DailyStat>();
  baseStats = new Table<DailyStat>();
  scores = new Table<Highscore>();
  baseScores = new Table<Highscore>();
  stories = new Table<Story>();
  /** uid, cursor, pending (the batch on its way), linking, rejected, met, aliases, graves, srs, baseSrs, srsAt */
  kv = new Table<unknown>();
}

export interface Store {
  /** Runs `fn` on the current data; everything it changed is stored together or not at all. */
  update<T>(fn: (s: State) => T): Promise<T>;
}

/* ------------------------------------------------------------------ helpers */

export const same = (a: unknown, b: unknown): boolean =>
  a === b || (typeof a === "object" && typeof b === "object" && a !== null && b !== null && canon(a) === canon(b));
const canon = (v: unknown): string =>
  JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x));

/** Characters Postgres refuses in JSON (NUL, half of an emoji) would block the whole batch. */
export function cleanText(s: string): string {
  return s.replace(/\u0000/g, "").replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "\uFFFD");
}
export const cleanRow = (w: Row): Row => ({
  ...w,
  word: cleanText(w.word), translation: cleanText(w.translation), sentence: cleanText(w.sentence),
  grammarInfo: cleanText(w.grammarInfo), category: w.category.map(cleanText),
});

export const wordKey = (w: { article: string; word: string }) => w.article + "|" + w.word.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

const pick = (w: Row) => Object.fromEntries(SRS.map((k) => [k, w[k] ?? null]));

export function diffWord(l: Row, b: Row | undefined): WordChange | null {
  if (!b) return { row: l, base: false };
  const c: WordChange = { row: l, base: true };
  let any = false;
  for (const f of TEXT) if (!same(l[f], b[f])) { (c.text ??= {})[f] = [b[f], l[f]]; any = true; }
  if (SRS.some((k) => (l[k] ?? null) !== (b[k] ?? null))) { c.srs = [pick(b), pick(l)]; any = true; }
  for (const k of COUNT) if (l[k] !== b[k]) { (c.d ??= {})[k] = l[k] - b[k]; any = true; }
  return any ? c : null;
}

/** The server's word, plus whatever the user changed here since `b`. */
export function mergeRow(l: Row, b: Row, s: Row): Row {
  const o: Row = { ...s, updatedAt: l.updatedAt };
  for (const f of TEXT) {
    if (same(l[f], b[f])) continue;
    if (!same(s[f], b[f]) && l.editedAt <= s.editedAt) continue; // both changed it, the other one later
    (o as unknown as Record<string, unknown>)[f] = l[f];
    if (l.editedAt > o.editedAt) o.editedAt = l.editedAt;
  }
  const moved = (x: Row, y: Row) => SRS.some((k) => (x[k] ?? null) !== (y[k] ?? null));
  if (moved(l, b) && (!moved(s, b) || (l.lastReview ?? "") > (s.lastReview ?? ""))) {
    for (const k of SRS) (o as unknown as Record<string, unknown>)[k] = l[k];
    o.difficultyLevel = l.difficultyLevel;
  }
  for (const k of COUNT) o[k] = Math.max(0, s[k] + l[k] - b[k]);
  o.lapses = Math.min(o.lapses, o.reviews);
  return o;
}

/* Words deleted here whose last answers have not been sent yet. They go out together with the delete:
   when an edit on another device brings the word back, it comes back with them. */
type Graves = Record<string, Row>;
const graves = (s: State): Graves => ({ ...((s.kv.get("graves") ?? {}) as Graves) });
function setGraves(s: State, g: Graves) {
  if (Object.keys(g).length) s.kv.set("graves", g);
  else if (s.kv.has("graves")) s.kv.delete("graves");
}
/** only the answers of a deleted word matter, a changed text does not */
const answersOf = (l: Row, b: Row): Row => ({ ...l, ...Object.fromEntries(TEXT.map((f) => [f, b[f]])), editedAt: b.editedAt }) as Row;

/** Deletes a word on this device. */
export function bury(s: State, id: string) {
  const l = s.words.get(id), b = s.base.get(id);
  // without a base it may be on its way to the server for the first time right now
  const sent = !b && (s.kv.get("pending") as Request | undefined)?.words.some((c) => c.row.id === id);
  if (l && (b ? diffWord(answersOf(l, b), b) : sent)) setGraves(s, { ...graves(s), [id]: l });
  s.words.delete(id);
}

/* ------------------------------------------------------------------ sending */

export interface Limits { words: number; page: number }
const LIMITS: Limits = { words: 200, page: 500 };

/** The next thing to send: the batch that is still without an answer, or what changed since. */
export function prepare(s: State, newId: () => string, now: string, lim: Limits = LIMITS): Request {
  const pending = s.kv.get("pending") as Request | undefined;
  if (pending) return pending;

  const req: Request = { batch: null, cursor: Number(s.kv.get("cursor") ?? 0), limit: lim.page, words: [], deletes: [], stats: [], scores: [], settings: null };
  const link = !!s.kv.get("linking");
  if (link) req.link = true;
  const refused = (s.kv.get("rejected") ?? {}) as Record<string, string>;
  const met = (s.kv.get("met") ?? []) as string[];
  let keys: Map<string, number> | null = null;
  const dead = graves(s), held = new Set<string>();
  for (const id of Object.keys(dead)) {
    const b = s.base.get(id);
    const c = b && !s.words.has(id) ? diffWord(cleanRow(answersOf(dead[id], b)), b) : null;
    if (!c) delete dead[id];
    else if (req.words.length < lim.words) req.words.push(c);
    else held.add(id); // its delete waits for the next batch too
  }
  if (s.kv.has("graves")) setGraves(s, dead);
  for (const l of s.words.values()) {
    if (req.words.length >= lim.words) break;
    if (refused[l.id] === l.updatedAt) continue;
    const c = diffWord(cleanRow(l), s.base.get(l.id));
    if (!c) continue;
    if (!c.base) {
      if (!keys) { keys = new Map(); for (const w of s.words.values()) keys.set(wordKey(w), (keys.get(wordKey(w)) ?? 0) + 1); }
      if ((keys.get(wordKey(l)) ?? 0) > 1 && !met.includes(l.id)) c.dup = true;
    }
    req.words.push(c);
  }
  for (const b of s.base.values()) if (!s.words.has(b.id) && !held.has(b.id)) req.deletes.push({ id: b.id, editedAt: b.editedAt });
  for (const l of s.stats.values()) {
    const b = s.baseStats.get(l.date);
    const c: StatChange = { date: l.date, r: l.reviewCount - (b?.reviewCount ?? 0), p: l.practiceCount - (b?.practiceCount ?? 0), n: l.newWords - (b?.newWords ?? 0) };
    if (link && !b) c.l = true;
    if (c.r || c.p || c.n) req.stats.push(c);
  }
  for (const h of s.scores.values()) {
    const b = s.baseScores.get(h.mode);
    if (!b || h.bestScore > b.bestScore || h.bestCombo > b.bestCombo) req.scores.push({ mode: h.mode, score: h.bestScore, combo: h.bestCombo });
  }
  if (s.kv.has("srs") && !same(s.kv.get("srs"), s.kv.get("baseSrs"))) {
    req.settings = { old: s.kv.get("baseSrs") ?? null, new: s.kv.get("srs"), at: String(s.kv.get("srsAt") ?? now) };
  }
  if (req.words.length || req.deletes.length || req.stats.length || req.scores.length || req.settings) {
    req.batch = newId();
    s.kv.set("pending", req);
  }
  return req;
}

export class AccountChanged extends Error {}

/** Takes in an answer. Returns true when something the user sees changed. */
export function settle(s: State, req: Request, a: Answer): boolean {
  const uid = s.kv.get("uid");
  if (uid && uid !== a.uid) throw new AccountChanged("other account");
  if (!uid) s.kv.set("uid", a.uid);
  let changed = false;
  const dead = graves(s);

  if (req.batch) {
    const waiting = s.kv.get("pending") as Request | undefined;
    if (waiting?.batch !== req.batch) return false; // another tab already took this answer in
    s.kv.delete("pending");
    const refused = { ...((s.kv.get("rejected") ?? {}) as Record<string, string>) };
    const bad = new Set(a.rejected.map((r) => r.id));
    for (const c of req.words) {
      if (bad.has(c.row.id)) refused[c.row.id] = c.row.updatedAt;
      else { delete refused[c.row.id]; s.base.set(c.row.id, { ...c.row }); }
    }
    for (const id of Object.keys(refused)) if (!s.words.has(id)) delete refused[id];
    s.kv.set("rejected", refused);
    for (const d of req.deletes) { s.base.delete(d.id); delete dead[d.id]; }
    for (const d of req.stats) {
      const b = s.baseStats.get(d.date) ?? { date: d.date, reviewCount: 0, practiceCount: 0, newWords: 0 };
      s.baseStats.set(d.date, { date: d.date, reviewCount: b.reviewCount + d.r, practiceCount: b.practiceCount + d.p, newWords: b.newWords + d.n });
    }
    for (const h of req.scores) s.baseScores.set(h.mode, { mode: h.mode, bestScore: h.score, bestCombo: h.combo });
    if (req.settings) s.kv.set("baseSrs", req.settings.new);
  }

  // the word lives on under another id (the same word was added on two devices)
  for (const { from, to } of a.moved) {
    const l = s.words.get(from), b = s.base.get(from);
    if (l && b) {
      if (!s.words.has(to)) { s.words.set(to, { ...l, id: to }); s.base.set(to, { ...b, id: to }); }
      else {
        // both were here: what was answered on the disappearing one since then moves over
        const t = s.words.get(to)!;
        s.words.set(to, { ...t, reviews: t.reviews + l.reviews - b.reviews, lapses: t.lapses + l.lapses - b.lapses, mistakes: Math.max(0, t.mistakes + l.mistakes - b.mistakes) });
      }
    }
    if (l) { s.words.delete(from); changed = true; }
    s.base.delete(from);
    const alias = { ...((s.kv.get("aliases") ?? {}) as Record<string, string>) };
    alias[from] = to;
    s.kv.set("aliases", Object.fromEntries(Object.entries(alias).slice(-300)));
  }

  // A word added here that has not been sent yet, and now the same one arrives from elsewhere: the user
  // did not add it twice on purpose, so the server may join the two.
  const fresh = new Map<string, string[]>();
  for (const l of s.words.values()) if (!s.base.has(l.id)) fresh.set(wordKey(l), [...(fresh.get(wordKey(l)) ?? []), l.id]);
  const met = new Set(((s.kv.get("met") ?? []) as string[]).filter((id) => s.words.has(id) && !s.base.has(id)));
  for (const n of a.words) if (!s.words.has(n.id) && !s.base.has(n.id)) for (const id of fresh.get(wordKey(n)) ?? []) met.add(id);
  if (met.size || s.kv.has("met")) s.kv.set("met", [...met]);

  for (const n of a.words) {
    const l = s.words.get(n.id), b = s.base.get(n.id);
    const g = !l && b && dead[n.id] ? answersOf(dead[n.id], b) : undefined;
    if (!l && b && n.editedAt <= b.editedAt) { // deleted here meanwhile: that goes out next
      if (g) dead[n.id] = mergeRow(g, b, n);
      s.base.set(n.id, n);
      continue;
    }
    delete dead[n.id];
    const mine = l ?? g;
    const next = mine && b ? mergeRow(mine, b, n) : n;
    s.base.set(n.id, n);
    if (!l || diffWord(next, l) || l.difficultyLevel !== next.difficultyLevel || l.createdAt !== next.createdAt || l.editedAt !== next.editedAt) {
      s.words.set(n.id, { ...next, updatedAt: a.now });
      changed = true;
    }
  }
  for (const id of a.gone) {
    const l = s.words.get(id), b = s.base.get(id);
    if (!b) continue; // never shared: nothing to do with the server's word
    if (l && TEXT.some((f) => !same(l[f], b[f]))) continue; // edited here meanwhile: that brings it back
    const last = l ?? dead[id];
    if (last && diffWord(answersOf(last, b), b)) dead[id] = last; // answered here meanwhile: that is still told
    else { s.base.delete(id); delete dead[id]; }
    if (!l) continue;
    s.words.delete(id);
    changed = true;
  }
  if (Object.keys(dead).length || s.kv.has("graves")) setGraves(s, dead);
  for (const n of a.stats) {
    const l = s.stats.get(n.date), b = s.baseStats.get(n.date);
    const add = (k: "reviewCount" | "practiceCount" | "newWords") => Math.max(0, n[k] + (l?.[k] ?? 0) - (b?.[k] ?? 0));
    const next = { date: n.date, reviewCount: add("reviewCount"), practiceCount: add("practiceCount"), newWords: add("newWords") };
    s.baseStats.set(n.date, { ...n });
    if (!same(l, next)) { s.stats.set(n.date, next); changed = true; }
  }
  for (const n of a.scores) {
    const l = s.scores.get(n.mode), b = s.baseScores.get(n.mode);
    // only a record made here since then competes; otherwise the server's counts, also a lower one after a restore
    const mine = (k: "bestScore" | "bestCombo") => (l && l[k] > (b?.[k] ?? 0) ? l[k] : 0);
    const next = { mode: n.mode, bestScore: Math.max(n.bestScore, mine("bestScore")), bestCombo: Math.max(n.bestCombo, mine("bestCombo")) };
    s.baseScores.set(n.mode, { ...n });
    if (!same(l, next)) { s.scores.set(n.mode, next); changed = true; }
  }
  if (a.settings) {
    const mine = s.kv.get("srs"), was = s.kv.get("baseSrs");
    s.kv.set("baseSrs", a.settings.srs ?? undefined);
    if (a.settings.srs && (mine === undefined || same(mine, was)) && !same(mine, a.settings.srs)) { s.kv.set("srs", a.settings.srs); changed = true; }
  }
  s.kv.set("cursor", a.cursor);
  s.kv.set("syncedAt", a.now);
  return changed;
}

/** How many changes still wait to be sent. */
export function waiting(s: State): number {
  let n = 0;
  for (const l of s.words.values()) if (diffWord(l, s.base.get(l.id))) n++;
  for (const id of s.base.keys()) if (!s.words.has(id)) n++;
  for (const l of s.stats.values()) if (!same(l, s.baseStats.get(l.date)) && (l.reviewCount || l.practiceCount || l.newWords)) n++;
  return n;
}

/** Sends and receives until both sides agree. */
export async function syncAll(store: Store, rpc: Rpc, o: { newId: () => string; now: () => string; limits?: Limits; onChange?: () => void }): Promise<boolean> {
  let changed = false;
  for (let round = 0; round < 500; round++) {
    const req = await store.update((s) => prepare(s, o.newId, o.now(), o.limits));
    const a = await rpc<Answer>("ws_sync", { p: req });
    const now = await store.update((s) => settle(s, req, a));
    if (now) { changed = true; o.onChange?.(); }
    if (!req.batch && !a.more) {
      if (await store.update((s) => s.kv.has("graves"))) continue;
      await store.update((s) => { if (s.kv.has("linking")) s.kv.delete("linking"); });
      return changed;
    }
  }
  return changed;
}
