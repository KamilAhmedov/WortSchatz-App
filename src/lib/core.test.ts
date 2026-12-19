import { describe, expect, it, vi } from "vitest";
import { nextReview, isLearned, isDue } from "./srs";
import { editDistance, normalize, searchWords } from "./search";
import { wordDiff } from "./prompts";
import { foldGerman } from "../views/practice/types";
import type { Word } from "./types";
import { addDays, bestStreak, localDay, streak, todayStat } from "./util";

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

describe("days and streaks", () => {
  const day = (offset: number) => localDay(addDays(new Date(), offset));
  const stat = (offset: number, r = 1, p = 0) => ({ date: day(offset), reviewCount: r, practiceCount: p, newWords: 0 });
  it("a streak counts days in a row; today without activity does not break it", () => {
    expect(streak([stat(0), stat(-1), stat(-2)])).toBe(3);
    expect(streak([stat(-1), stat(-2)])).toBe(2);
    expect(streak([stat(0), stat(-2)])).toBe(1);
    expect(streak([stat(0, 0, 0), stat(-1)])).toBe(1);
    expect(streak([stat(-2)])).toBe(0);
    expect(streak([stat(0, 0, 3)])).toBe(1);
  });
  it("the best streak is found anywhere in the history", () => {
    expect(bestStreak([stat(-10), stat(-9), stat(-8), stat(-7), stat(-3), stat(-2)])).toBe(4);
    expect(bestStreak([])).toBe(0);
  });
  it("a streak survives the clock change (days, not 24-hour steps)", () => {
    // 29 March 2026, 23 hours in Europe: the days around it are still counted one by one
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 2, 30, 0, 30));
    const mk = (d: string) => ({ date: d, reviewCount: 1, practiceCount: 0, newWords: 0 });
    expect(streak([mk("2026-03-30"), mk("2026-03-29"), mk("2026-03-28")])).toBe(3);
    vi.useRealTimers();
  });
  it("today's numbers are those of the local day", () => {
    expect(todayStat([stat(-1, 5), stat(0, 2)]).reviewCount).toBe(2);
    expect(todayStat([stat(-1, 5)])).toEqual({ date: day(0), reviewCount: 0, practiceCount: 0, newWords: 0 });
  });
  it("the next review lands on a calendar day, also across a clock change", () => {
    const before = new Date(2026, 2, 28, 21, 0); // evening before the spring change
    const r = nextReview(3, { repetition: 1, interval: 1, easeFactor: 2.5 }, before);
    const next = new Date(r.nextReview);
    expect([next.getFullYear(), next.getMonth(), next.getDate(), next.getHours()]).toEqual([2026, 2, 31, 21]);
    expect(r.interval).toBe(3);
  });
  it("a failed review sends the word back to tomorrow and lowers its ease, never below 1.3", () => {
    let s = { repetition: 6, interval: 40, easeFactor: 1.35 };
    const r = nextReview(1, s);
    expect([r.repetition, r.interval, r.easeFactor]).toEqual([0, 1, 1.3]);
    s = { repetition: r.repetition, interval: r.interval, easeFactor: r.easeFactor };
    expect(nextReview(3, s).interval).toBe(1);
  });
});

describe("review frequency setting", async () => {
  const { nextReview, srsConfig, goodPath, SRS_PRESETS, DEFAULT_SRS } = await import("./srs");
  it("the default is the web app's schedule: 1 → 3 → 6 days, then up to 60", () => {
    expect(goodPath(DEFAULT_SRS, 3)).toEqual([1, 3, 6]);
    expect(goodPath(srsConfig(undefined), 3)).toEqual([1, 3, 6]);
    // "Good" climbs to 70% of the maximum (42 days), "Easy" up to the maximum itself
    expect(Math.max(...goodPath(DEFAULT_SRS, 40))).toBe(42);
    let e = { repetition: 0, interval: 1, easeFactor: 2.5 };
    for (let i = 0; i < 30; i++) e = nextReview(4, e, new Date(), DEFAULT_SRS);
    expect(e.interval).toBe(60);
  });
  it("a new word always comes back tomorrow after its first answer", () => {
    for (const c of Object.values(SRS_PRESETS)) {
      const cfg = srsConfig(c);
      for (const g of [1, 2, 3, 4] as const) expect(nextReview(g, { repetition: 0, interval: 1, easeFactor: 2.5 }, new Date(), cfg).interval).toBe(1);
    }
  });
  it("own steps and the longest interval are kept, and bad values are made safe", () => {
    const cfg = srsConfig({ steps: [2, 5, 9], max: 90 });
    expect(goodPath(cfg, 3)).toEqual([2, 5, 9]);
    expect(Math.max(...goodPath(cfg, 60))).toBe(63);
    expect(srsConfig({ steps: [5, 2, 0], max: 7 })).toEqual({ steps: [5, 5, 5], max: 60 });
    expect(srsConfig({ steps: [1, 3, 400], max: 30 }).steps).toEqual([1, 3, 30]);
    expect(srsConfig({ steps: ["x", 3, 6], max: 60 }).steps).toEqual([1, 3, 6]);
    // a long interval never grows past the maximum, even with "Easy"
    let s = { repetition: 9, interval: 300, easeFactor: 2.5 };
    s = { ...s, ...nextReview(4, s, new Date(), srsConfig({ steps: [1, 3, 6], max: 30 })) };
    expect(s.interval).toBe(30);
  });
});

describe("review frequency presets", async () => {
  const { srsConfig, SRS_PRESETS } = await import("./srs");
  it("every preset survives the safety check unchanged", () => {
    for (const c of Object.values(SRS_PRESETS)) expect(srsConfig(c)).toEqual({ steps: [...c.steps], max: c.max });
  });
});
