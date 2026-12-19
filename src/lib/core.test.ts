import { describe, expect, it } from "vitest";
import { nextReview, isLearned, isDue } from "./srs";
import { editDistance, normalize, searchWords } from "./search";
import { wordDiff } from "./prompts";
import { foldGerman } from "../views/practice/types";
import type { Word } from "./types";

const fresh = { repetition: 0, interval: 0, easeFactor: 2.5 };

describe("srs", () => {
  it("first steps are 1, 3, 6 days", () => {
    const a = nextReview(3, fresh);
    const b = nextReview(3, a);
    const c = nextReview(3, b);
    expect([a.interval, b.interval, c.interval]).toEqual([1, 3, 6]);
  });
  it("again resets", () => {
    const r = nextReview(1, { repetition: 5, interval: 20, easeFactor: 2.5 });
    expect(r).toMatchObject({ repetition: 0, interval: 1 });
  });
  it("cap opens slowly and never passes 60", () => {
    let s = { ...fresh };
    for (let i = 0; i < 30; i++) s = nextReview(4, s);
    expect(s.interval).toBe(60);
    expect(nextReview(4, { repetition: 3, interval: 6, easeFactor: 2.5 }).interval).toBe(16);
  });
  it("hard stays small, ease has a floor", () => {
    const r = nextReview(2, { repetition: 6, interval: 30, easeFactor: 1.3 });
    expect(r.interval).toBe(10);
    expect(r.easeFactor).toBeGreaterThanOrEqual(1.3);
    expect(isLearned({ interval: 10 })).toBe(true);
  });
});

describe("search", () => {
  const w = (word: string, translation: string): Word => ({ id: word, word, translation, article: "der", sentence: "", grammarInfo: "", category: [] } as unknown as Word);
  const list = [w("Bahnhof", "istasyon"), w("Tisch", "masa"), w("Straße", "sokak")];
  it("normalizes umlauts and ß", () => {
    expect(normalize("Straße")).toBe(normalize("strasse"));
  });
  it("finds with typos and by meaning", () => {
    expect(searchWords(list, "banhof")[0]?.word).toBe("Bahnhof");
    expect(searchWords(list, "masa")[0]?.word).toBe("Tisch");
    expect(editDistance("tisch", "tish")).toBe(1);
  });
});

describe("practice", () => {
  it("accepts ae/oe/ue for umlauts", () => {
    expect(foldGerman("die Tür")).toBe(foldGerman("die tuer"));
  });
  it("diffs a sentence", () => {
    const d = wordDiff("ich habe hunger", "Ich habe Hunger.");
    expect(d.every((p) => p.kind === "ok" || p.kind === "case")).toBe(true);
    expect(wordDiff("ich habe", "Ich habe Hunger").some((p) => p.kind === "missing")).toBe(true);
  });
});

describe("due words", () => {
  it("are due from the start of their day, not only after the clock time", () => {
    const now = new Date(2026, 11, 19, 8, 0).getTime();
    const tonight = new Date(2026, 11, 19, 21, 0).toISOString();
    const tomorrow = new Date(2026, 11, 20, 0, 30).toISOString();
    expect(isDue({ nextReview: tonight }, now)).toBe(true);
    expect(isDue({ nextReview: tomorrow }, now)).toBe(false);
  });

  it("a new word answered Good every time comes back after 1, 3, 6, 9, 14, 21 … days", () => {
    let s = { repetition: 0, interval: 1, easeFactor: 2.5 };
    const steps: number[] = [];
    for (let i = 0; i < 10; i++) {
      s = nextReview(3, s);
      steps.push(s.interval);
    }
    expect(steps).toEqual([1, 3, 6, 9, 14, 21, 28, 34, 39, 42]);
  });
});
