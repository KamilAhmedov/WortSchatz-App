/**
 * The desktop side of the synchronisation. The rules are those of the web version (src/web/sync-core.ts);
 * here is only what differs: the data lives in the app's SQLite file and is changed by the Rust side too,
 * and the words of this computer and those on the web have to be brought together once at the start.
 */
import { bury, cleanRow, settle, State, syncAll, wordKey, type Answer, type Request, type Row, type Rpc, type Store, type Table } from "../web/sync-core";
import { srsConfig } from "./srs";
import type { DailyStat, Highscore } from "./types";

/* ------------------------------------------------------------------ storage */

type Pair = [string, string];
export interface Data {
  words: Row[]; stats: DailyStat[]; scores: Highscore[];
  base: Pair[]; baseStats: Pair[]; baseScores: Pair[]; kv: Pair[];
  /** words deleted since the last look, as they were */
  buried: Pair[];
  srs: unknown;
}
export interface Part<T> { set: T[]; del: string[] }
export interface Changes {
  words: Part<Row>; stats: Part<DailyStat>; scores: Part<Highscore>;
  base: Part<Pair>; baseStats: Part<Pair>; baseScores: Part<Pair>; kv: Part<Pair>;
  srs: unknown;
}
/** What the Rust side does (src-tauri/src/sync.rs). */
export interface Io {
  /** no data when `known` is still the current state */
  load(known: string | null): Promise<{ rev: string; data: Data | null }>;
  /** all or nothing; fails with CHANGED when something else was written since `known` */
  save(known: string, changes: Changes, safety: boolean): Promise<string>;
}

/** Another device deleted so much that the user is asked first. */
export class Brake extends Error {
  constructor(public n: number) { super("BRAKE"); }
}
const MANY = 20;
const code = (e: unknown) => (e instanceof Error ? e.message : String(e));

function build(d: Data): State {
  const s = new State();
  for (const w of d.words) s.words.set(w.id, w);
  for (const x of d.stats) s.stats.set(x.date, x);
  for (const x of d.scores) s.scores.set(x.mode, x);
  const put = (t: Table<never>, list: Pair[]) => { for (const [k, v] of list) t.set(k, JSON.parse(v) as never); };
  put(s.base as Table<never>, d.base);
  put(s.baseStats as Table<never>, d.baseStats);
  put(s.baseScores as Table<never>, d.baseScores);
  put(s.kv as Table<never>, d.kv);
  if (d.srs) s.kv.set("srs", d.srs);
  forgetTouched(s);
  return s;
}
const tables = (s: State) => [s.words, s.base, s.stats, s.baseStats, s.scores, s.baseScores, s.kv] as Table<unknown>[];
function forgetTouched(s: State) { for (const t of tables(s)) t.touched.clear(); }

function part<V, T>(t: Table<V>, as: (v: V, k: string) => T): Part<T> {
  const p: Part<T> = { set: [], del: [] };
  for (const k of t.touched) {
    const v = t.get(k);
    if (v === undefined) p.del.push(k); else p.set.push(as(v, k));
  }
  return p;
}
const pair = (v: unknown, k: string): Pair => [k, JSON.stringify(v)];

export class DesktopStore implements Store {
  private state: State | null = null;
  private rev = "";
  private queue: Promise<unknown> = Promise.resolve();
  /** the user has agreed to a big deletion that comes from another device */
  allow = false;
  constructor(private io: Io) {}

  update<T>(fn: (s: State) => T, safety = false): Promise<T> {
    const run = this.queue.then(() => this.turn(fn, safety));
    this.queue = run.catch(() => {});
    return run;
  }

  private async turn<T>(fn: (s: State) => T, safety: boolean): Promise<T> {
    for (let i = 0; i < 100; i++) {
      const r = await this.io.load(this.state ? this.rev : null);
      let had: Set<string>;
      let out: T;
      const s = (this.state = r.data ? build(r.data) : this.state!);
      this.rev = r.rev;
      // nothing of a failed attempt may stay in memory
      try {
        had = new Set(s.words.keys());
        for (const [id, v] of r.data?.buried ?? []) if (!s.words.has(id)) { s.words.set(id, JSON.parse(v)); bury(s, id); }
        out = fn(s);
        if (!tables(s).some((t) => t.touched.size)) return out;
        const alias = (s.kv.get("aliases") ?? {}) as Record<string, string>;
        const gone = [...s.words.touched].filter((id) => had.has(id) && !s.words.has(id) && !alias[id]).length;
        if (!this.allow && !safety && gone >= MANY && gone * 10 >= had.size) throw new Brake(gone);
        const srs = s.kv.touched.has("srs") ? s.kv.get("srs") : null;
        s.kv.touched.delete("srs");
        const row = <V>(v: V) => v;
        this.rev = await this.io.save(this.rev, {
          words: part(s.words, row), stats: part(s.stats, row), scores: part(s.scores, row),
          base: part(s.base, pair), baseStats: part(s.baseStats, pair), baseScores: part(s.baseScores, pair), kv: part(s.kv, pair), srs: srs ?? null,
        }, safety || gone >= MANY);
      } catch (e) {
        this.state = null;
        if (code(e) === "CHANGED") continue; // the user did something meanwhile: once more, on top of that
        throw e;
      }
      forgetTouched(s);
      return out;
    }
    throw new Error("busy");
  }
}

/* ------------------------------------------------------------------ the first time */

export interface Tools { rpc: Rpc; newId: () => string; now: () => string; onChange?: () => void }

/** Everything that is on the web, without changing anything there or here. */
export async function peek(t: Tools): Promise<State> {
  const s = new State();
  await syncAll({ update: async (fn) => fn(s) }, t.rpc, { newId: t.newId, now: t.now });
  return s;
}

export interface Side { words: number; reviews: number; days: number; only: number }
export interface Compared { app: Side; web: Side; both: number }
export function compare(app: State, web: State): Compared {
  const keys = (s: State) => new Set([...s.words.values()].map(wordKey));
  const a = keys(app), w = keys(web);
  const side = (s: State, mine: Set<string>, other: Set<string>): Side => ({
    words: s.words.size,
    reviews: [...s.words.values()].reduce((n, x) => n + x.reviews, 0),
    days: [...s.stats.values()].filter((d) => d.reviewCount || d.practiceCount || d.newWords).length,
    only: [...mine].filter((k) => !other.has(k)).length,
  });
  return { app: side(app, a, w), web: side(web, w, a), both: [...a].filter((k) => w.has(k)).length };
}

/** Forgets what was agreed with the server; the words themselves stay. */
function unlink(s: State) {
  s.base.clear(); s.baseStats.clear(); s.baseScores.clear();
  for (const k of [...s.kv.keys()]) if (k !== "srs") s.kv.delete(k);
}

export type Way = "up" | "down" | "merge";
export async function begin(store: DesktopStore, way: Way, uid: string, t: Tools): Promise<void> {
  if (way === "down") {
    // all of it is fetched first: a lost connection leaves everything here as it was
    const web = await peek(t);
    await store.update((s) => {
      unlink(s);
      s.words.clear(); s.stats.clear(); s.scores.clear();
      web.words.forEach((v, k) => s.words.set(k, v));
      web.stats.forEach((v, k) => s.stats.set(k, v));
      web.scores.forEach((v, k) => s.scores.set(k, v));
      web.base.forEach((v, k) => s.base.set(k, v));
      web.baseStats.forEach((v, k) => s.baseStats.set(k, v));
      web.baseScores.forEach((v, k) => s.baseScores.set(k, v));
      for (const k of ["cursor", "syncedAt", "baseSrs", "srs"]) if (web.kv.get(k) != null) s.kv.set(k, web.kv.get(k));
      s.kv.set("uid", uid);
      s.kv.set("linked", true);
    }, true);
  } else {
    await store.update((s) => {
      unlink(s);
      if (way === "merge") s.kv.set("linking", true);
      else {
        // what goes up now is also what both sides have agreed on afterwards. It is stored before it is
        // sent: after a lost connection or a crash exactly the same is sent again under the same number.
        for (const w of s.words.values()) s.base.set(w.id, cleanRow(w));
        s.stats.forEach((v, k) => s.baseStats.set(k, v));
        s.scores.forEach((v, k) => s.baseScores.set(k, v));
        const srs = srsConfig(s.kv.get("srs"));
        s.kv.set("srs", srs);
        s.kv.set("baseSrs", srs);
        s.kv.set("first", t.newId());
      }
      s.kv.set("uid", uid);
      s.kv.set("linked", true);
    }, true);
  }
  await run(store, t);
}

const PART = 200;
/** Sends the whole copy; the server puts it in place all at once. */
async function upload(store: DesktopStore, t: Tools) {
  const x = await store.update((s) => ({
    id: s.kv.get("first") as string | undefined, uid: String(s.kv.get("uid")),
    words: [...s.base.values()], stats: [...s.baseStats.values()], scores: [...s.baseScores.values()], srs: s.kv.get("baseSrs") ?? null,
  }));
  if (!x.id) return;
  const parts = Math.max(1, Math.ceil(x.words.length / PART));
  for (let i = 0; i < parts; i++) {
    await t.rpc("ws_upload", {
      p_upload: x.id, p_part: i,
      p_data: { words: x.words.slice(i * PART, (i + 1) * PART), ...(i ? {} : { stats: x.stats, scores: x.scores, srs: x.srs }) },
    });
  }
  const res = await t.rpc<{ moved: { from: string; to: string }[] }>("ws_replace", { p_upload: x.id, p_parts: parts });
  await store.update((s) => {
    if (s.kv.get("first") !== x.id) return;
    const a: Answer = { uid: x.uid, now: t.now(), words: [], gone: [], moved: res.moved ?? [], rejected: [], stats: [], scores: [], settings: null, cursor: 0, more: false };
    settle(s, { batch: null } as Request, a);
    s.kv.delete("first");
  });
}

/** One synchronisation. */
export async function run(store: DesktopStore, t: Tools): Promise<boolean> {
  await upload(store, t);
  return syncAll(store, t.rpc, { newId: t.newId, now: t.now, onChange: t.onChange });
}
