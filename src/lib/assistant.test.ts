import { describe, expect, it } from "vitest";
import { FULL_LIST_MAX, listContext, readReply, readTools, runTools } from "./assistant";
import type { Word } from "./types";

let n = 0;
const w = (word: string, article: Word["article"], translation: string, extra: Partial<Word> = {}): Word => ({
  id: `w${++n}`, word, article, translation, sentence: "", grammarInfo: "", category: ["Genel"],
  repetition: 0, interval: 0, easeFactor: 2.5, nextReview: "2099-01-01T00:00:00Z", difficultyLevel: 0,
  mistakes: 0, reviews: 0, lapses: 0, lastReview: null, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", ...extra,
});
const words = [
  w("Haus", "das", "ev", { mistakes: 3, category: ["Ev/Eşyalar"] }),
  w("Tisch", "der", "masa", { category: ["Ev/Eşyalar"] }),
  w("gehen", "none", "gitmek", { category: ["Fiiller"], mistakes: 1 }),
];

describe("assistant tools", () => {
  it("a small list goes into the prompt whole, a big one does not", () => {
    expect(listContext(words, "")).toContain("das Haus=ev");
    const big = Array.from({ length: FULL_LIST_MAX + 1 }, (_, i) => w(`Wort${i}`, "das", `kelime${i}`));
    const ctx = listContext(big, "");
    expect(ctx).not.toContain("Wort5=");
    expect(ctx).toContain("FIND");
  });

  it("reads look-up blocks and answers them from the list", () => {
    const tools = readTools("Bakayım. <<<FIND: Hause>>> <<<LIST: status=hard; category=Ev/Eşyalar>>> <<<STATS>>>");
    expect(tools.map((t) => t.kind)).toEqual(["find", "list", "stats"]);
    const out = runTools(tools, words, []);
    expect(out).toContain("das Haus = ev");
    expect(out).toMatch(/LIST \(status=hard; category=Ev\/Eşyalar\): 1 words/);
    expect(out).toContain("STATS: 3 words");
  });

  it("turns edit and open blocks into actions and hides the blocks", () => {
    const raw = `İki değişiklik öneriyorum.
<<<EDIT_WORD
word: das Haus
translation: ev, bina
grammar: Plural: die Häuser
>>>
<<<EDIT_WORD
word: Nichtda
translation: yok
>>>
<<<OPEN
target: practice
mode: quiz
words: Haus, gehen
>>>`;
    const { text, actions } = readReply(raw, words);
    expect(text).toBe("İki değişiklik öneriyorum.");
    expect(actions.edits).toHaveLength(1); // the unknown word is dropped
    expect(actions.edits[0].patch).toEqual({ translation: "ev, bina", grammarInfo: "Plural: die Häuser" });
    expect(actions.open).toEqual({ target: "practice", mode: "quiz", ids: [words[0].id, words[2].id] });
  });

  it("several words can be offered at once, duplicates once", () => {
    const block = (x: string) => `<<<ADD_WORD\nword: ${x}\narticle: der\ntranslation: t\ncategory: Genel\n>>>`;
    const { actions } = readReply(`Hazır. ${block("Stuhl")} ${block("Schrank")} ${block("Stuhl")}`, words);
    expect(actions.adds.map((a) => a.word)).toEqual(["Stuhl", "Schrank"]);
  });

  it("an unchanged field is not offered as a change", () => {
    const { actions } = readReply("<<<EDIT_WORD\nword: der Tisch\ntranslation: masa\n>>>", words);
    expect(actions.edits).toHaveLength(0);
  });
});
