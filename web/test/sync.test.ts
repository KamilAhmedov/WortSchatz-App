// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { Local, uuid } from "../../src/web/local";
import { syncAll, waiting, wordKey, type Answer, type Row, type Rpc } from "../../src/web/sync-core";
import { SQL_INIT, SQL_SYNC, MemoryStore, as, bare, rpcFor, server, user } from "./server";
import { DEFAULT_SRS, nextReview, type Grade } from "../../src/lib/srs";
import type { WordInput } from "../../src/lib/types";
import { localDay } from "../../src/lib/util";

let db: PGlite;
let n = 0;
beforeAll(async () => { db = await server(); }, 60_000);

/** a phone or a computer: its own data, its own clock, a connection that can fail */
class Device {
  store = new MemoryStore();
  skew = 0;
  constructor(public rpc: Rpc) {}
  get s() { return this.store.s; }
  clock = () => new Date(Date.now() + this.skew);
  do<T>(fn: (l: Local) => T) { return fn(new Local(this.s, this.clock)); }
  sync(rpc = this.rpc, limits?: { words: number; page: number }) { return syncAll(this.store, rpc, { newId: uuid, now: () => this.clock().toISOString(), limits }); }
  add(word: string, translation: string, x: WordInput = {}) { return this.do((l) => l.add({ word, translation, ...x }, true)); }
  review(id: string, grade: Grade) {
    return this.do((l) => { const w = l.get(id); return l.review(id, nextReview(grade, w, this.clock(), DEFAULT_SRS), grade === 1); });
  }
  find(word: string) { return [...this.s.words.values()].filter((w) => w.word === word); }
  view() {
    const strip = ({ updatedAt: _u, ...w }: Row) => w;
    return {
      words: [...this.s.words.values()].map(strip).sort((a, b) => (a.id < b.id ? -1 : 1)),
      stats: [...this.s.stats.values()].filter((d) => d.reviewCount || d.practiceCount || d.newWords).sort((a, b) => (a.date < b.date ? -1 : 1)),
      scores: [...this.s.scores.values()].sort((a, b) => (a.mode < b.mode ? -1 : 1)),
      srs: this.s.kv.get("srs") ?? null,
    };
  }
}
async function pair() {
  const uid = await user(db, `u${++n}@test`);
  return { uid, a: new Device(rpcFor(db, uid)), b: new Device(rpcFor(db, uid)) };
}
const settleBoth = async (a: Device, b: Device) => { await a.sync(); await b.sync(); await a.sync(); expect(a.view()).toEqual(b.view()); };
const wait = (ms = 3) => new Promise((r) => setTimeout(r, ms));
const lostAnswer = (rpc: Rpc): Rpc => async (f, x) => { await rpc(f, x); throw new Error("connection lost"); };

describe("two devices", () => {
  it("shares words, reviews, statistics, records and the review frequency", async () => {
    const { a, b } = await pair();
    const w = a.add("Haus", "ev", { article: "das", category: ["Ev"], sentence: "Das Haus ist alt. 🏠" });
    a.review(w.id, 3);
    a.do((l) => { l.saveScore("quiz", 300, 12); l.bumpDay(0, 4, 0); });
    a.s.kv.set("srs", { steps: [1, 2, 4], max: 90 });
    await settleBoth(a, b);
    const r = b.find("Haus")[0];
    expect(r).toMatchObject({ id: w.id, reviews: 1, repetition: 1, interval: 1, sentence: "Das Haus ist alt. 🏠" });
    expect(b.view().stats).toEqual([{ date: expect.any(String), reviewCount: 1, practiceCount: 4, newWords: 1 }]);
    expect(b.view().srs).toEqual({ steps: [1, 2, 4], max: 90 });
    expect(waiting(a.s)).toBe(0);
  });

  it("a word that was never reviewed has no review date anywhere", async () => {
    const { a, b } = await pair();
    a.add("Haus", "ev");
    await settleBoth(a, b);
    expect(b.find("Haus")[0].lastReview).toBeNull();
    expect(a.find("Haus")[0].lastReview).toBeNull();
  });

  it("adds up reviews made on both while offline and keeps the later schedule", async () => {
    const { a, b } = await pair();
    const w = a.add("gehen", "gitmek");
    await settleBoth(a, b);
    a.review(w.id, 3); await wait(); a.review(w.id, 1); await wait();
    b.review(w.id, 4);
    await settleBoth(a, b);
    expect(a.find("gehen")[0]).toMatchObject({ reviews: 3, lapses: 1, mistakes: 1, repetition: 1, difficultyLevel: 33, lastReview: b.find("gehen")[0].lastReview });
    expect(a.view().stats[0].reviewCount).toBe(3);
  });

  it("merges edits of different fields, and takes the later one for the same field", async () => {
    const { a, b } = await pair();
    const w = a.add("Tisch", "masa", { article: "der" });
    await settleBoth(a, b);
    a.do((l) => l.update(w.id, { translation: "masa (A)", sentence: "Der Tisch." }));
    await wait();
    b.do((l) => l.update(w.id, { translation: "masa (B)", category: ["Ev"] }));
    // the device with the LATER edit speaks first: the earlier edit must not win because it arrives last
    await b.sync(); await a.sync(); await b.sync();
    expect(a.view()).toEqual(b.view());
    expect(a.find("Tisch")[0]).toMatchObject({ translation: "masa (B)", sentence: "Der Tisch.", category: ["Ev"] });
  });

  it("a lost answer is not counted twice", async () => {
    const { a, b } = await pair();
    const w = a.add("Brot", "ekmek", { article: "das" });
    await a.sync();
    a.review(w.id, 3);
    for (let i = 0; i < 4; i++) await expect(a.sync(lostAnswer(a.rpc))).rejects.toThrow("lost");
    a.review(w.id, 3); // the user goes on meanwhile
    await settleBoth(a, b);
    expect(b.find("Brot")[0].reviews).toBe(2);
    expect(b.view().stats[0]).toMatchObject({ reviewCount: 2, newWords: 1 });
  });

  it("the same word added on both becomes one, with both meanings", async () => {
    const { a, b } = await pair();
    a.add("Bank", "banka", { article: "die", category: ["Genel"] });
    const y = b.add(" bank ", "Banka; bank (oturma)", { article: "die", category: ["Ev"], sentence: "Die Bank ist zu." });
    b.review(y.id, 3);
    await settleBoth(a, b);
    expect(a.s.words.size).toBe(1);
    expect(a.view().words[0]).toMatchObject({ translation: "banka, bank (oturma)", category: ["Ev"], sentence: "Die Bank ist zu.", reviews: 1 });
    // a page that still shows the old id keeps working
    b.review(y.id, 3);
    await settleBoth(a, b);
    expect(a.view().words[0].reviews).toBe(2);
  });

  it("a word that is twice on one device on purpose stays twice", async () => {
    const { a, b } = await pair();
    a.add("Schloss", "kale", { article: "das" });
    a.add("Schloss", "kilit", { article: "das" });
    await settleBoth(a, b);
    a.add("Schloss", "asma kilit", { article: "das" });
    await settleBoth(a, b);
    expect(b.find("Schloss").map((w) => w.translation).sort()).toEqual(["asma kilit", "kale", "kilit"]);
  });

  it("the merged word survives a lost answer", async () => {
    const { a, b } = await pair();
    a.add("Hund", "köpek", { article: "der" });
    await a.sync();
    b.add("Hund", "it", { article: "der" });
    await expect(b.sync(lostAnswer(b.rpc))).rejects.toThrow();
    await settleBoth(a, b);
    expect(b.s.words.size).toBe(1);
    expect(b.view().words[0].translation).toBe("köpek, it");
  });

  it("deletes travel; an edit elsewhere beats a delete, a review alone does not", async () => {
    const { a, b } = await pair();
    const [x, y, z] = ["eins", "zwei", "drei"].map((w) => a.add(w, w));
    await settleBoth(a, b);
    a.do((l) => l.remove([x.id, y.id, z.id]));
    await wait();
    b.do((l) => l.update(y.id, { translation: "iki" }));
    b.review(z.id, 3);
    await settleBoth(a, b);
    expect(a.view().words.map((w) => w.word)).toEqual(["zwei"]);
    expect(a.view().words[0].translation).toBe("iki");
    // the other order
    const p = a.add("vier", "dört"), q = a.add("fünf", "beş");
    await settleBoth(a, b);
    b.do((l) => l.remove([p.id, q.id]));
    await wait();
    a.do((l) => l.update(p.id, { translation: "dört!" })); a.review(q.id, 3);
    await a.sync(); await settleBoth(b, a);
    expect(a.view().words.map((w) => w.word).sort()).toEqual(["vier", "zwei"]);
  });

  it("a word that comes back brings the answers given just before it was deleted", async () => {
    const { a, b } = await pair();
    a.add("Haus", "ev"); await settleBoth(a, b);
    const id = a.find("Haus")[0].id;
    await wait();
    b.do((l) => l.update(id, { translation: "ev, yuva" }));
    a.review(id, 3); await wait(); a.review(id, 1); a.do((l) => l.remove([id]));
    await settleBoth(a, b);
    await a.sync(lostAnswer(a.rpc)).catch(() => {}); await settleBoth(a, b);
    expect(b.find("Haus")[0]).toMatchObject({ translation: "ev, yuva", reviews: 2, lapses: 1 });
    // the other way round: reviewed on one, already deleted on the server, then edited on a third
    const c = new Device(a.rpc); await c.sync();
    b.do((l) => l.remove([id])); await b.sync();
    a.review(id, 3); await a.sync(); expect(a.find("Haus")).toHaveLength(0);
    await wait(); c.do((l) => l.update(id, { sentence: "Das Haus ist alt." })); await c.sync();
    await settleBoth(a, b); await c.sync();
    expect(a.find("Haus")[0]).toMatchObject({ sentence: "Das Haus ist alt.", reviews: 3 });
    for (const d of [a, b, c]) expect(d.s.kv.has("graves")).toBe(false);
  });

  it("undo of a review travels too", async () => {
    const { a, b } = await pair();
    const w = a.add("rot", "kırmızı");
    a.review(w.id, 3);
    await settleBoth(a, b);
    const before = a.find("rot")[0];
    a.review(w.id, 1);
    await settleBoth(a, b);
    expect(b.find("rot")[0].reviews).toBe(2);
    a.do((l) => l.undoReview(w.id, before, a.view().stats[0].date));
    await settleBoth(a, b);
    expect(b.find("rot")[0]).toMatchObject({ reviews: 1, lapses: 0, mistakes: 0, interval: before.interval, lastReview: before.lastReview });
    expect(b.view().stats[0].reviewCount).toBe(1);
  });

  it("nothing typed while an answer is on its way is lost", async () => {
    const { a, b } = await pair();
    const w = a.add("Auto", "araba", { article: "das" });
    await settleBoth(a, b);
    b.do((l) => l.update(w.id, { sentence: "Das Auto fährt." }));
    b.review(w.id, 3);
    await b.sync();
    a.review(w.id, 3);
    const busy: Rpc = async (f, x) => {
      const r = await a.rpc(f, x);
      if (a.find("Auto")[0].translation === "araba") { a.do((l) => l.update(w.id, { translation: "otomobil" })); a.review(w.id, 4); a.add("neu", "yeni"); }
      return r as never;
    };
    await a.sync(busy);
    await settleBoth(a, b);
    expect(b.find("Auto")[0]).toMatchObject({ translation: "otomobil", sentence: "Das Auto fährt.", reviews: 3 });
    expect(b.s.words.size).toBe(2);
  });

  it("wrong clocks do not lose anything", async () => {
    const { a, b } = await pair();
    a.skew = 5 * 3600_000; b.skew = -3 * 86400_000;
    const w = a.add("Uhr", "saat", { article: "die" });
    await settleBoth(a, b);
    b.do((l) => l.update(w.id, { translation: "saat, kol saati" }));
    b.review(w.id, 3);
    await settleBoth(a, b);
    expect(a.find("Uhr")[0]).toMatchObject({ translation: "saat, kol saati", reviews: 1 });
  });

  it("text the database cannot store does not stop the rest", async () => {
    const { a, b } = await pair();
    a.add("gut", "iyi\u0000", { sentence: "halb \ud83d" });
    a.add("schlecht", "kötü");
    const bad = a.add("kaputt", "bozuk");
    a.s.words.set(bad.id, { ...a.s.words.get(bad.id)!, nextReview: "no date" });
    await a.sync(); await b.sync();
    expect(b.view().words.map((w) => w.word).sort()).toEqual(["gut", "schlecht"]);
    expect(Object.keys(a.s.kv.get("rejected") as object)).toEqual([bad.id]);
    a.do((l) => l.update(bad.id, { nextReview: new Date().toISOString() })); // repaired: goes out
    await settleBoth(a, b);
    expect(b.s.words.size).toBe(3);
  });

  it("large lists arrive complete in small pages, with words deleted in between", async () => {
    const { a, b } = await pair();
    const ids = Array.from({ length: 330 }, (_, i) => a.add("Wort" + i, "kelime " + i).id);
    await a.sync(a.rpc, { words: 40, page: 25 });
    a.do((l) => l.remove(ids.slice(0, 60)));
    await a.sync(a.rpc, { words: 40, page: 25 });
    await b.sync(b.rpc, { words: 40, page: 25 });
    expect(b.s.words.size).toBe(270);
    expect(a.view()).toEqual(b.view());
  });

  it("refuses the data of another account", async () => {
    const { a } = await pair(); const other = await pair();
    a.add("geheim", "gizli"); await a.sync();
    a.add("neu", "yeni");
    await expect(a.sync(other.a.rpc)).rejects.toThrow("other account");
  });
});

/* ------------------------------------------------------------------ connecting a device that already has data */

const replace = async (d: Device) => {
  const id = uuid();
  const words = [...d.s.words.values()], half = Math.ceil(words.length / 2);
  const parts = [{ words: words.slice(0, half), stats: [...d.s.stats.values()], scores: [...d.s.scores.values()], srs: d.s.kv.get("srs") ?? null }, { words: words.slice(half) }];
  for (const [i, p] of parts.entries()) await d.rpc("ws_upload", { p_upload: id, p_part: i, p_data: p });
  return { id, send: () => d.rpc<{ moved: { from: string; to: string }[]; words: number }>("ws_replace", { p_upload: id, p_parts: parts.length }), words };
};

describe("first connection", () => {
  const csvTwin = (from: Device, to: Device) => {
    // the desktop app imported a file of the web's data: same words, same history, other ids
    for (const w of from.s.words.values()) { const id = uuid(); to.s.words.set(id, { ...w, id, reviews: 0, lapses: 0, lastReview: null }); }
    for (const d of from.s.stats.values()) to.s.stats.set(d.date, { ...d, newWords: 0 });
  };
  it("app to web: the web becomes an exact copy, and the old data stays restorable", async () => {
    const { uid, a: web, b: app } = await pair();
    const old = ["Haus", "Baum", "Weg"].map((w) => web.add(w, w + "?"));
    old.forEach((w) => web.review(w.id, 3));
    await web.sync();
    csvTwin(web, app);
    app.review(app.find("Haus")[0].id, 3);
    app.do((l) => l.remove([app.find("Weg")[0].id]));
    app.add("Neu", "yeni");
    const up = await replace(app);
    const r1 = await up.send(), r2 = await up.send(); // the answer was lost, the button is pressed again
    expect(r2).toEqual(r1);
    app.do(() => { for (const w of up.words) app.s.base.set(w.id, w); for (const d of app.s.stats.values()) app.s.baseStats.set(d.date, d); });
    await app.sync();
    expect(waiting(app.s)).toBe(0);
    await web.sync();
    expect(web.view()).toEqual(app.view());
    expect(web.view().words.map((w) => w.word).sort()).toEqual(["Baum", "Haus", "Neu"]);
    const snaps = await web.rpc<{ id: string; kind: string; words: number }[]>("ws_snapshots", {});
    expect(snaps[0]).toMatchObject({ kind: "safety", words: 3 });
    await web.rpc("ws_snapshot_restore", { p_id: snaps[0].id });
    await web.sync(); await app.sync();
    expect(web.view()).toEqual(app.view());
    expect(web.view().words.map((w) => w.word).sort()).toEqual(["Baum", "Haus", "Weg"]);
    expect(uid).toBeTruthy();
  });

  it("merge: nothing twice, nothing lost, no history counted double", async () => {
    const { a: web, b: app } = await pair();
    for (const w of ["Haus", "Baum", "Weg"]) { const x = web.add(w, w); web.review(x.id, 3); }
    csvTwin(web, app);
    await web.sync();
    await wait();
    app.do((l) => l.update(app.find("Haus")[0].id, { translation: "ev (app)" }));
    app.add("Neu", "yeni"); web.add("Handy", "cep telefonu"); await web.sync();
    app.s.kv.set("linking", true);
    await expect(app.sync(lostAnswer(app.rpc), { words: 2, page: 2 })).rejects.toThrow();
    await app.sync(app.rpc, { words: 2, page: 2 });
    await web.sync();
    expect(web.view()).toEqual(app.view());
    expect(web.view().words.map((w) => w.word).sort()).toEqual(["Baum", "Handy", "Haus", "Neu", "Weg"]);
    expect(web.find("Haus")[0]).toMatchObject({ translation: "ev (app)", reviews: 1 });
    expect(web.view().stats[0]).toMatchObject({ reviewCount: 3, newWords: 4 });
    expect(app.s.kv.has("linking")).toBe(false);
  });

  it("the same app data connected to a second account works there as well", async () => {
    const { a } = await pair(); const second = await pair();
    a.add("Haus", "ev"); a.add("Baum", "ağaç"); await a.sync();
    const copy = new Device(second.a.rpc);
    for (const w of a.s.words.values()) copy.s.words.set(w.id, w);
    await copy.sync(); await second.b.sync();
    expect(second.b.view()).toEqual(copy.view());
    expect(second.b.s.words.size).toBe(2);
    await a.sync(); expect(a.s.words.size).toBe(2);
  });

  it("an upload that was cut off changes nothing", async () => {
    const { a, b } = await pair();
    a.add("Haus", "ev"); await a.sync();
    b.add("Neu", "yeni");
    const id = uuid();
    await b.rpc("ws_upload", { p_upload: id, p_part: 0, p_data: { words: [] } });
    await expect(b.rpc("ws_replace", { p_upload: id, p_parts: 2 })).rejects.toThrow("not complete");
    await a.sync(); expect(a.s.words.size).toBe(1);
  });
});

/* ------------------------------------------------------------------ security and the old version */

describe("the database", () => {
  it("shows nobody the data of somebody else", async () => {
    const me = await pair(), other = await pair();
    const w = me.a.add("privat", "özel"); await me.a.sync();
    await me.a.rpc("ws_snapshot_now", {});
    const snap = (await me.a.rpc<{ id: string }[]>("ws_snapshots", {}))[0].id;
    for (const t of ["words", "daily_stats", "highscores", "word_tombstones", "user_settings", "sync_batches", "sync_uploads", "sync_snapshots"]) {
      const rows = await as(db, other.uid, (tx) => tx.query(`select * from public.${t} where user_id = $1`, [me.uid]));
      expect(rows.rows, t).toEqual([]);
      await expect(as(db, null, (tx) => tx.query(`select * from public.${t}`)), t).rejects.toThrow(/permission denied/);
    }
    await expect(as(db, other.uid, (tx) => tx.query("insert into public.words (user_id, word, translation) values ($1, 'x', 'x')", [me.uid]))).rejects.toThrow(/row-level security/);
    await expect(as(db, other.uid, (tx) => tx.query("insert into public.word_tombstones (user_id, id) values ($1, $2)", [me.uid, w.id]))).rejects.toThrow(/row-level security/);
    await expect(other.a.rpc("ws_snapshot_restore", { p_id: snap })).rejects.toThrow("not found");
    await other.a.rpc("ws_snapshot_delete", { p_id: snap });
    // deleting or changing a word by its id
    const hit = await other.a.rpc<Answer>("ws_sync", { p: { batch: uuid(), cursor: 0, words: [{ base: true, row: { ...w, word: "gestohlen" }, text: { word: ["privat", "gestohlen"] } }], deletes: [{ id: w.id }] } });
    expect(hit.words.every((x) => x.id !== w.id)).toBe(true);
    await me.a.sync(); await me.b.sync();
    expect(me.b.find("privat")).toHaveLength(1);
    expect((await me.a.rpc<unknown[]>("ws_snapshots", {})).length).toBe(1);
  });

  it("answers nobody without an account, and hides its inner parts", async () => {
    for (const f of ["ws_info()", "ws_sync('{}')", "ws_snapshots()", "ws_snapshot_now()", "bump_daily_stat('2026-01-01', 1, 1)"])
      await expect(as(db, null, (tx) => tx.query(`select public.${f}`)), f).rejects.toThrow(/permission denied/);
    const { uid } = await pair();
    await expect(as(db, uid, (tx) => tx.query("select * from ws_private.words_before_sync"))).rejects.toThrow(/permission denied/);
    const open = await db.query("select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity");
    expect(open.rows).toEqual([]);
    const loose = await db.query("select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','ws_private') and p.prosecdef and p.proconfig is null");
    expect(loose.rows).toEqual([]);
  });

  it("the previous web version keeps working next to the new one", async () => {
    const { uid, a } = await pair();
    a.add("Haus", "ev"); await a.sync();
    const id = a.find("Haus")[0].id;
    await as(db, uid, async (tx) => {
      await tx.query("update public.words set repetition = 1, interval = 1, ease_factor = 2.5, next_review = now() + interval '1 day' where id = $1", [id]);
      await tx.query("select public.bump_word_mistakes($1, 1)", [id]);
      await tx.query("select public.bump_daily_stat(current_date, 1, 0)");
      await tx.query("select public.save_highscore('quiz', 50, 5)");
      await tx.query("insert into public.words (word, translation) values ('alt', 'eski')");
    });
    await a.sync();
    expect(a.find("Haus")[0]).toMatchObject({ reviews: 1, repetition: 1, mistakes: 1 });
    expect(a.find("Haus")[0].lastReview).toBeTruthy();
    expect(a.find("alt")).toHaveLength(1);
    expect(a.view().scores).toEqual([{ mode: "quiz", bestScore: 50, bestCombo: 5 }]);
    await as(db, uid, (tx) => tx.query("delete from public.words where id = $1", [id]));
    await a.sync(); expect(a.find("Haus")).toHaveLength(0);
  });

  it("an account can be deleted completely", async () => {
    const { uid, a } = await pair();
    a.add("Haus", "ev"); await a.sync(); await a.rpc("ws_snapshot_now", {});
    await db.query("delete from auth.users where id = $1", [uid]);
    const left = await db.query<{ n: number }>("select (select count(*) from public.words where user_id = $1) + (select count(*) from public.word_tombstones where user_id = $1) + (select count(*) from public.sync_snapshots where user_id = $1) as n", [uid]);
    expect(Number(left.rows[0].n)).toBe(0);
  });

  it("the update keeps existing data and can run twice", async () => {
    const d = await bare(); await d.exec(SQL_INIT);
    const u = await user(d, "alt@test");
    await d.query("insert into public.words (user_id, word, translation, article, mistakes, ease_factor, created_at) select $1, 'w' || g, 't' || g, 'die', g % 3, 2.36, now() - interval '9 days' from generate_series(1, 700) g", [u]);
    await d.query("insert into public.daily_stats (user_id, date, review_count, practice_count) values ($1, current_date, 7, 3)", [u]);
    const old = await d.query("select id, word, translation, article, mistakes, ease_factor, next_review, created_at from public.words order by id");
    await d.exec(SQL_SYNC); await d.exec(SQL_INIT + "\n" + SQL_SYNC); // setup.sql for new owners is both files in one
    const now = await d.query("select id, word, translation, article, mistakes, ease_factor, next_review, created_at from public.words order by id");
    expect(now.rows).toEqual(old.rows);
    expect((await d.query("select * from ws_private.words_before_sync")).rows).toHaveLength(700);
    const dev = new Device(rpcFor(d, u)); await dev.sync();
    expect(dev.s.words.size).toBe(700);
    expect(dev.view().words[0].editedAt).toBe(dev.view().words[0].createdAt);
    expect(dev.view().stats[0]).toMatchObject({ reviewCount: 7, practiceCount: 3 });
    expect(waiting(dev.s)).toBe(0);
  }, 60_000);

  it("works when it is installed by a role with the rights of Supabase's SQL editor (not a superuser)", async () => {
    const d = await bare();
    await d.exec(`
      create role editor nologin nosuperuser bypassrls createrole;
      grant create, usage on schema public to editor with grant option;
      grant usage on schema auth to editor; grant select, references on auth.users to editor;
      do $$ begin execute format('grant create on database %I to editor', current_database()); end $$;
      alter publication supabase_realtime owner to editor;
      alter default privileges for role editor in schema public grant all on tables to anon, authenticated;
      alter default privileges for role editor in schema public grant execute on functions to anon, authenticated;
      create role auth_admin nologin; grant usage on schema auth to auth_admin; alter table auth.users owner to auth_admin;
      grant select, references on auth.users to editor;`);
    const u = await user(d, "a@test"), other = await user(d, "b@test");
    await d.exec("set role editor"); await d.exec(SQL_INIT);
    await d.query("insert into public.words (user_id, word, translation) values ($1, 'alt', 'eski')", [u]);
    await d.exec(SQL_SYNC); await d.exec(SQL_SYNC); await d.exec("reset role");
    const owner = await d.query("select distinct pg_get_userbyid(relowner) as o from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'");
    expect(owner.rows).toEqual([{ o: "editor" }]);
    const x = new Device(rpcFor(d, u)), y = new Device(rpcFor(d, u)), z = new Device(rpcFor(d, other));
    await x.sync(); x.add("Haus", "ev"); await x.sync(); await y.sync();
    y.review(y.find("alt")[0].id, 3); await y.sync(); await x.sync(); await z.sync();
    expect([x.find("alt")[0].reviews, y.find("Haus").length, z.s.words.size]).toEqual([1, 1, 0]);
    const day = await x.rpc<string>("ws_snapshot_now", {});
    await as(d, u, (tx) => tx.query("delete from public.words where word = 'Haus'")); await x.sync(); expect(x.find("Haus")).toHaveLength(0);
    await x.rpc("ws_snapshot_restore", { p_id: day }); await y.sync(); expect(y.find("Haus")).toHaveLength(1);
    await expect(as(d, null, (tx) => tx.query("select public.ws_info()"))).rejects.toThrow(/permission denied/);
    await expect(as(d, u, (tx) => tx.query("select * from ws_private.words_before_sync"))).rejects.toThrow(/permission denied/);
    // the account is deleted by Supabase's own login service
    await d.exec("set role auth_admin"); await d.query("delete from auth.users where id = $1", [u]); await d.exec("reset role");
    expect((await d.query("select 1 from public.words union all select 1 from public.word_tombstones")).rows).toEqual([]);
  }, 60_000);

  it("keeps a limited number of restore points and no old batches", async () => {
    const { uid, a } = await pair();
    a.add("Haus", "ev"); await a.sync();
    for (let i = 0; i < 8; i++) await a.rpc("ws_snapshot_now", {});
    expect((await a.rpc<{ kind: string }[]>("ws_snapshots", {})).filter((x) => x.kind === "manual")).toHaveLength(5);
    await db.query("update public.sync_batches set created_at = now() - interval '200 days' where user_id = $1", [uid]);
    a.add("Baum", "ağaç"); await a.sync();
    expect((await db.query("select * from public.sync_batches where user_id = $1", [uid])).rows).toHaveLength(1);
  });
});

/* ------------------------------------------------------------------ chance */

function rng(seed: number) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

describe("thousands of random situations", () => {
  const seeds = Array.from({ length: Number(process.env.WS_RUNS ?? 40) }, (_, i) => i + 1 + Number(process.env.WS_FROM ?? 0));
  it.each(seeds)("three devices with a bad connection, run %i", async (seed) => {
    const uid = await user(db, `r${seed}@test`);
    const r = rng(seed * 7919), pickOne = <T>(x: T[]) => x[Math.floor(r() * x.length)];
    const bad: Rpc = async (f, x) => {
      const p = r();
      if (p < 0.12) throw new Error("offline"); // never left
      const sent = JSON.parse(JSON.stringify(x)) as Record<string, unknown>;
      const ans = await rpcFor(db, uid)(f, sent);
      if (p < 0.24) throw new Error("lost"); // arrived, the answer did not
      if (p < 0.3) return (await rpcFor(db, uid)(f, sent)) as never; // delivered twice
      return JSON.parse(JSON.stringify(ans)) as never;
    };
    const devs = [0, 1, 2].map(() => new Device(bad));
    devs[1].skew = (r() - 0.5) * 7200_000;
    // every other run happens around midnight: the devices then count on different days
    if (seed % 2) { const m = new Date(); m.setHours(24, 0, 0, 0); for (const d of devs) d.skew += m.getTime() - Date.now(); }
    let reviews = 0, practice = 0;
    const count = new Map<string, number>();
    let serial = 0;
    for (let step = 0; step < 90; step++) {
      const d = pickOne(devs), ws = [...d.s.words.values()], p = r();
      if (p < 0.3) await d.sync(undefined, { words: 1 + Math.floor(r() * 6), page: 1 + Math.floor(r() * 9) }).catch((e) => { if (!/offline|lost/.test(String(e))) throw e; });
      else if (p < 0.5 || !ws.length) { const w = r() < 0.25 ? "gleich" + Math.floor(r() * 3) : `w${seed}-${serial++}`; if (!d.find(w).length) d.add(w, w + " t"); }
      else if (p < 0.78) { const w = pickOne(ws); d.review(w.id, pickOne<Grade>([1, 2, 3, 4])); reviews++; count.set(w.word, (count.get(w.word) ?? 0) + 1); }
      else if (p < 0.86) { d.do((l) => { l.bumpMistakes(pickOne(ws).id, r() < 0.5 ? 1 : -1); l.bumpDay(0, 1, 0); }); practice++; }
      else if (p < 0.94) d.do((l) => l.update(pickOne(ws).id, pickOne<WordInput>([{ sentence: "s" + step }, { translation: "t" + step }, { category: ["c" + (step % 4)] }])));
      else if (p < 0.98) { const w = pickOne(ws); d.do((l) => l.remove([w.id])); }
      else { const w = pickOne(ws); const g = { ...w }; const day = localDay(d.clock()); d.review(w.id, 3); d.do((l) => l.undoReview(w.id, g, day)); }
    }
    for (const d of devs) d.rpc = rpcFor(db, uid);
    for (let i = 0; i < 2; i++) for (const d of devs) await d.sync();
    const [x, y, z] = devs.map((d) => d.view());
    expect(y).toEqual(x); expect(z).toEqual(x);
    for (const d of devs) { expect(waiting(d.s)).toBe(0); expect(d.s.base.size).toBe(d.s.words.size); }
    // no answer was lost or counted twice
    const sum = (k: "reviewCount" | "practiceCount") => x.stats.reduce((q, s) => q + s[k], 0);
    expect(sum("reviewCount")).toBe(reviews); expect(sum("practiceCount")).toBe(practice);
    const seen = new Set(x.words.map(wordKey)); expect(seen.size).toBe(x.words.length); // nothing twice
    for (const w of x.words) {
      if (w.word.startsWith("gleich")) continue;
      const c = count.get(w.word) ?? 0;
      expect(w.reviews, w.word).toBe(c); // also when it was deleted here, edited there and came back
    }
  });
});
