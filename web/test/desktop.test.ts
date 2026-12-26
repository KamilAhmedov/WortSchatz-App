// @vitest-environment node
/** The desktop app's storage and its first connection, against the real SQL. */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { begin, Brake, compare, DesktopStore, peek, run, type Changes, type Data, type Io, type Tools } from "../../src/lib/sync-link";
import { Local, uuid } from "../../src/web/local";
import { State, syncAll, type Row, type Rpc } from "../../src/web/sync-core";
import { MemoryStore, rpcFor, server, user } from "./server";

let db: PGlite, n = 0;
vi.setConfig({ testTimeout: 40_000 });
beforeAll(async () => { db = await server(); }, 60_000);

/** Behaves like src-tauri/src/sync.rs: a file others write to as well, a counter, all or nothing. */
class Disk implements Io {
  s = new State();
  buried: [string, string][] = [];
  rev = 1;
  safety: number[] = [];
  /** something the user does between reading and writing */
  between: (() => void) | null = null;
  fail = 0;
  user<T>(fn: (l: Local) => T): T { this.rev++; return fn(new Local(this.s)); }
  delete(id: string) { this.rev++; this.buried.push([id, JSON.stringify(this.s.words.get(id))]); this.s.words.delete(id); }
  async load(known: string | null) {
    if (known === String(this.rev)) return { rev: known, data: null };
    const p = (m: Map<string, unknown>, skip = "") => [...m].filter(([k]) => k !== skip).map(([k, v]) => [k, JSON.stringify(v)] as [string, string]);
    const data: Data = JSON.parse(JSON.stringify({
      words: [...this.s.words.values()], stats: [...this.s.stats.values()], scores: [...this.s.scores.values()],
      base: p(this.s.base), baseStats: p(this.s.baseStats), baseScores: p(this.s.baseScores), kv: p(this.s.kv, "srs"), buried: this.buried, srs: this.s.kv.get("srs") ?? null,
    }));
    return { rev: String(this.rev), data };
  }
  async save(known: string, raw: Changes, safety: boolean) {
    const f = this.between; this.between = null; f?.();
    if (known !== String(this.rev)) throw "CHANGED";
    if (this.fail && !--this.fail) throw "disk full";
    const c: Changes = JSON.parse(JSON.stringify(raw));
    if (safety) this.safety.push(this.s.words.size);
    for (const k of c.words.del) this.s.words.delete(k);
    for (const w of c.words.set) this.s.words.set(w.id, w);
    for (const d of c.stats.set) this.s.stats.set(d.date, d);
    for (const d of c.stats.del) this.s.stats.delete(d);
    for (const d of c.scores.set) this.s.scores.set(d.mode, d);
    for (const d of c.scores.del) this.s.scores.delete(d);
    for (const t of ["base", "baseStats", "baseScores", "kv"] as const) {
      for (const k of c[t].del) this.s[t].delete(k);
      for (const [k, v] of c[t].set) (this.s[t] as Map<string, unknown>).set(k, JSON.parse(v));
    }
    if (c.srs) this.s.kv.set("srs", c.srs);
    this.buried = [];
    return String(++this.rev);
  }
}
class App {
  disk = new Disk();
  store = new DesktopStore(this.disk);
  constructor(public rpc: Rpc, public uid: string) {}
  t = (rpc = this.rpc): Tools => ({ rpc, newId: uuid, now: () => new Date().toISOString() });
  begin(way: "up" | "down" | "merge", rpc = this.rpc) { return begin(this.store, way, this.uid, this.t(rpc)); }
  sync(rpc = this.rpc) { return run(this.store, this.t(rpc)); }
  restart() { this.store = new DesktopStore(this.disk); }
}
class Web extends MemoryStore {
  constructor(public rpc: Rpc) { super(); }
  user<T>(fn: (l: Local) => T): T { return fn(new Local(this.s)); }
  sync() { return syncAll(this, this.rpc, { newId: uuid, now: () => new Date().toISOString() }); }
}
const view = (s: State) => ({
  words: [...s.words.values()].map(({ updatedAt: _u, ...w }: Row) => w).sort((a, b) => (a.id < b.id ? -1 : 1)),
  stats: [...s.stats.values()].filter((d) => d.reviewCount || d.practiceCount || d.newWords).sort((a, b) => (a.date < b.date ? -1 : 1)),
  scores: [...s.scores.values()].filter((d) => d.bestScore || d.bestCombo).sort((a, b) => (a.mode < b.mode ? -1 : 1)),
});
async function pair() {
  const uid = await user(db, `d${++n}@test`), rpc = rpcFor(db, uid);
  return { app: new App(rpc, uid), web: new Web(rpc) };
}
const even = async (app: App, web: Web) => { await app.sync(); await web.sync(); await app.sync(); expect(view(app.disk.s)).toEqual(view(web.s)); };
const fill = (who: { user<T>(fn: (l: Local) => T): T }, words: string[], x = {}) => who.user((l) => words.map((w) => l.add({ word: w, translation: "t-" + w, easeFactor: 2.36, ...x }, true)));
const many = (p: string, k: number) => Array.from({ length: k }, (_, i) => `${p}${i}`);
/** the k-th call reaches the server, but its answer is lost */
const losing = (rpc: Rpc, k: number): Rpc => { let i = 0; return async (f, a) => { const r = await rpc(f, a); if (++i === k) throw new Error("OFFLINE"); return r as never; }; };

describe("the first connection", () => {
  it("app to web: the web becomes exactly the app, whatever was there", async () => {
    const { app, web } = await pair();
    fill(web, ["alt", "Haus"]); web.user((l) => { l.saveScore("quiz", 900, 9); l.bumpDay(7, 7, 0); });
    await web.sync();
    const [h] = fill(app.disk, ["Haus", ...many("W", 430)]);
    app.disk.user((l) => { l.review(h.id, { interval: 3 }, false); l.saveScore("quiz", 10, 1); });
    const before = view(app.disk.s);
    await app.begin("up");
    await web.sync();
    expect(view(app.disk.s)).toEqual(before);
    expect(view(web.s)).toEqual(before);
    expect(app.disk.safety.length).toBe(1);
    web.user((l) => l.review(h.id, { interval: 6 }, false));
    app.disk.user((l) => l.review(h.id, { interval: 5 }, true));
    await even(app, web);
    await even(app, web);
    expect(web.s.words.get(h.id)).toMatchObject({ reviews: 3, lapses: 1 });
  });

  it("app to web survives a lost answer at every single step, also with a restart and new answers in between", async () => {
    for (let k = 1; k <= 6; k++) {
      const { app, web } = await pair();
      fill(web, ["alt"]); await web.sync();
      const [a, b] = fill(app.disk, many("W", 410));
      await app.begin("up", losing(app.rpc, k)).catch((e) => expect(String(e)).toContain("OFFLINE"));
      app.disk.user((l) => { l.review(a.id, { interval: 9 }, false); l.add({ word: "neu" }, true); });
      app.disk.delete(b.id);
      app.restart();
      await even(app, web);
      expect(web.s.words.size, `step ${k}`).toBe(410);
      expect(web.s.words.get(a.id)!.reviews, `step ${k}`).toBe(1);
      expect(view(web.s).stats[0], `step ${k}`).toMatchObject({ reviewCount: 1 });
    }
  });

  it("web to app: a backup first, all or nothing, stories are not touched", async () => {
    const { app, web } = await pair();
    fill(web, many("N", 520)); web.s.kv.set("srs", { steps: [1, 2, 3], max: 30 });
    await web.sync();
    fill(app.disk, many("O", 40));
    const before = view(app.disk.s);
    await expect(app.begin("down", losing(app.rpc, 2))).rejects.toThrow("OFFLINE");
    expect(view(app.disk.s)).toEqual(before);
    await app.begin("down");
    expect(app.disk.safety).toEqual([40]);
    expect(view(app.disk.s)).toEqual(view(web.s));
    expect(app.disk.s.kv.get("srs")).toEqual({ steps: [1, 2, 3], max: 30 });
    await even(app, web);
  });

  it("merge: the same word becomes one, nothing is lost or doubled, even when many are the same", async () => {
    const { app, web } = await pair();
    const w = fill(web, many("W", 300)); web.user((l) => { l.review(w[0].id, {}, false); });
    await web.sync();
    const a = fill(app.disk, [...many("W", 280), "nur-app"]); app.disk.user((l) => { l.review(a[0].id, {}, false); });
    const c = compare(app.disk.s, await peek(app.t()));
    expect(c).toMatchObject({ both: 280, app: { words: 281, only: 1 }, web: { words: 300, only: 20 } });
    await app.begin("merge", losing(app.rpc, 2)).catch(() => {});
    app.restart();
    await even(app, web);
    expect(app.disk.s.words.size).toBe(301);
  });

  it("a look at the web changes nothing there", async () => {
    const { app, web } = await pair();
    fill(web, ["Haus"]); await web.sync();
    const all = async () => JSON.stringify((await db.query("select * from public.words where user_id = $1", [app.uid])).rows);
    const before = await all();
    await peek(app.t());
    expect(await all()).toBe(before);
  });
});

describe("the desktop storage", () => {
  it("what the user does while an answer is being taken in is kept", async () => {
    const { app, web } = await pair();
    const [h] = fill(app.disk, ["Haus"]);
    await app.begin("up"); await web.sync();
    web.user((l) => { l.review(h.id, {}, false); l.update(h.id, { sentence: "Das Haus." }); }); await web.sync();
    for (let i = 0; i < 6; i++) {
      app.disk.between = () => app.disk.user((l) => l.review(h.id, {}, true));
      app.disk.user((l) => l.bumpMistakes(h.id, 1));
      await app.sync();
    }
    await even(app, web);
    expect(app.disk.s.words.get(h.id)).toMatchObject({ reviews: 7, lapses: 6, sentence: "Das Haus." });
    expect(view(web.s).stats[0].reviewCount).toBe(7);
  });

  it("a full disk loses nothing", async () => {
    const { app, web } = await pair();
    const [h] = fill(app.disk, ["Haus"]);
    await app.begin("up");
    for (let k = 1; k <= 3; k++) {
      app.disk.user((l) => l.review(h.id, {}, false));
      app.disk.fail = k;
      await app.sync().catch((e) => expect(String(e)).toContain("disk full"));
      app.disk.fail = 0;
    }
    await even(app, web);
    expect(web.s.words.get(h.id)!.reviews).toBe(3);
  });

  it("the last answers of a word deleted in the app come back with it", async () => {
    const { app, web } = await pair();
    const [h] = fill(app.disk, ["Haus"]);
    await app.begin("up"); await web.sync();
    app.disk.user((l) => l.review(h.id, {}, false));
    app.disk.delete(h.id);
    await new Promise((r) => setTimeout(r, 5));
    web.user((l) => l.update(h.id, { translation: "ev" }));
    await web.sync(); await app.sync();
    await even(app, web);
    expect(app.disk.s.words.get(h.id)).toMatchObject({ translation: "ev", reviews: 1 });
  });

  it("a big deletion from elsewhere waits for the user, and can be turned round", async () => {
    const { app, web } = await pair();
    const w = fill(app.disk, many("W", 60));
    await app.begin("up"); await web.sync();
    web.user((l) => l.remove(w.slice(0, 40).map((x) => x.id)));
    await web.sync();
    const stop = await app.sync().catch((e) => e);
    expect(stop).toBeInstanceOf(Brake);
    expect(stop.n).toBe(40);
    expect(app.disk.s.words.size).toBe(60);
    // "keep my words"
    await app.begin("up"); await web.sync();
    expect(web.s.words.size).toBe(60);
    expect(view(app.disk.s)).toEqual(view(web.s));
    // "delete them here too"
    web.user((l) => l.remove(w.slice(0, 40).map((x) => x.id))); await web.sync();
    await expect(app.sync()).rejects.toBeInstanceOf(Brake);
    app.store.allow = true;
    app.disk.safety = [];
    await even(app, web);
    expect(app.disk.s.words.size).toBe(20);
    expect(app.disk.safety).toEqual([60]);
  });

  it("random days on the app and the web end up equal", async () => {
    let seed = 7;
    const rnd = (k: number) => (seed = (seed * 48271) % 2147483647) % k;
    for (let r = 0; r < 6; r++) {
      const { app, web } = await pair();
      fill(app.disk, many("W", 8));
      await app.begin("up"); await web.sync();
      let answers = 0;
      for (let i = 0; i < 60; i++) {
        const d = rnd(2) ? app.disk : web, ids = [...(d === web ? web.s : app.disk.s).words.keys()], id = ids[rnd(ids.length || 1)];
        const k = rnd(9);
        if (k < 3 && id) { d.user((l) => l.review(id, { interval: rnd(20) }, !rnd(3))); answers++; }
        else if (k === 3) d.user((l) => l.add({ word: "N" + rnd(12) }, true));
        else if (k === 4 && id) d.user((l) => l.update(id, { translation: "x" + i }));
        else if (k === 5 && id) { if (d === web) web.user((l) => l.remove([id])); else app.disk.delete(id); }
        else if (k === 6) { if (!rnd(2)) app.restart(); if (!rnd(2)) app.disk.between = () => { const x = [...app.disk.s.words.keys()][0]; if (x) { app.disk.user((l) => l.review(x, {}, false)); answers++; } }; await app.sync(rnd(3) ? undefined : losing(app.rpc, 1 + rnd(2))).catch(() => {}); app.disk.between = null; }
        else if (k === 7) await web.sync();
      }
      app.store.allow = true;
      await even(app, web); await even(app, web);
      expect(view(web.s).stats.reduce((x, d) => x + d.reviewCount, 0), `run ${r}`).toBe(answers);
    }
  });
});
