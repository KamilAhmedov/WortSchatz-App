// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { decodeText, parseCategories, parseCsv, preview, writeCsv, writeXlsx } from "../../src/web/files";
import type { Word } from "../../src/lib/types";

const word = (o: Partial<Word>): Word => ({
  id: "1", word: "Haus", article: "das", translation: "ev", sentence: "", grammarInfo: "", category: ["Genel"], repetition: 2, interval: 6, easeFactor: 2.36,
  nextReview: "2026-12-30T10:00:00.000Z", difficultyLevel: 1, mistakes: 1, reviews: 5, lapses: 1, lastReview: "2026-12-24T10:00:00.000Z", createdAt: "2026-01-01T10:00:00.000Z", updatedAt: "2026-12-24T10:00:00.000Z", ...o,
});
const file = (d: BlobPart, n: string) => {
  const f = new File([d], n);
  // jsdom's File has no arrayBuffer()
  f.arrayBuffer ??= () => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result as ArrayBuffer); r.readAsArrayBuffer(f); });
  return f;
};
const COLS = [["article", "Artikel"], ["word", "Almanca Kelime"], ["translation", "Anlamı"], ["sentence", "Örnek Cümle"], ["category", "Kategori"], ["interval", "interval"], ["next_review", "next review"]].map(([key, header]) => ({ key, header }));
const list = [word({ sentence: 'Er sagte: "Ja, <gut> & so"\nZeile 2; ende', category: ["Ev/Eşyalar", "Genel"] }), word({ id: "2", word: "gehen", article: "none", translation: "gitmek, yürümek" }), word({ id: "3", word: "=SUM(A1)", article: "der", translation: "ğüşöçıİ — ß" })];

describe("files in the browser", () => {
  it("reads its own Excel file back unchanged", async () => {
    const p = await preview(file(writeXlsx(list, COLS, "Kelimeler [1]") as BlobPart, "a.xlsx"), null, [list[0]], new Set());
    expect(p.rows.map((r) => [r.word, r.article, r.translation, r.sentence, r.category, r.interval, r.nextReview])).toEqual(list.map((w) => [w.word, w.article, w.translation, w.sentence, w.category, w.interval, w.nextReview]));
    expect([p.format, p.existing]).toEqual(["excel", 1]);
  });
  it("reads its own backup (CSV) back with the learning progress", async () => {
    const p = await preview(file(writeCsv(list), "a.csv"), null, [], new Set());
    expect(p.rows.map((r) => [r.word, r.sentence, r.category, r.easeFactor, r.reviews, r.lapses, r.lastReview])).toEqual(list.map((w) => [w.word, w.sentence, w.category, w.easeFactor, w.reviews, w.lapses, w.lastReview]));
  });
  it("understands other programs' CSV files", () => {
    expect(parseCsv("a;b\r\n\"x;\"\"y\"\"\";2\r\n\r\n3;4")).toEqual([["a", "b"], ['x;"y"', "2"], ["3", "4"]]);
    expect(decodeText(new Uint8Array([0x4b, 0x61, 0x70, 0xfd]), "tr")).toBe("Kapı");
    expect(decodeText(new Uint8Array([0x54, 0xfc, 0x72]), "de")).toBe("Tür");
    expect(parseCategories('{Genel,"Yiyecek/İçecek"}')).toEqual(["Genel", "Yiyecek/İçecek"]);
  });
  it("keeps the accounts of a database file apart", async () => {
    const p = await preview(file("word,article,translation,user_id\nA,der,1,u1\nB,die,2,u2\nC,das,3,u1\n", "w.csv"), null, [], new Set());
    expect([p.owner, p.rows.map((r) => r.word)]).toEqual(["u1", ["A", "C"]]);
  });
  it("says why a file cannot be read", async () => {
    const why = (d: string, n: string) => preview(file(d, n), null, [], new Set()).then(() => "ok", (e: Error) => e.message);
    expect(await Promise.all([why("x,y\n1,2", "a.csv"), why("zz", "a.pdf"), why("PK broken", "a.xlsx")])).toEqual(["NO_HEADER", "UNSUPPORTED", "UNSUPPORTED"]);
  });
});
