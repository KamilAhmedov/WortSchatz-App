import { describe, expect, it } from "vitest";
import { pairPractice, type PracticeItem } from "./prompts";
import { sameMeaning } from "../views/practice/types";
import type { Word } from "./types";

const w = (word: string, translation = "x", article = "none") => ({ id: word + translation, word, translation, article }) as unknown as Word;
const item = (sentenceDe: string, target = ""): PracticeItem => ({ target, sentenceDe, sentenceL1: "…", hints: [], words: [] });

describe("AI practice: each sentence belongs to its own word", () => {
  const words = [w("Haus"), w("gehen"), w("Tisch")];
  const pairs = (items: PracticeItem[]) => pairPractice(items, words).map((x) => x.word.word);

  it("follows the word the model names, in any order", () => {
    expect(pairs([item("Der Tisch ist neu.", "der Tisch"), item("Das Haus ist alt.", "haus"), item("Wir gehen.", "gehen")])).toEqual(["Tisch", "Haus", "gehen"]);
  });
  it("a skipped word does not move the next one into its place", () => {
    expect(pairs([item("Das Haus ist alt."), item("Der Tisch ist neu.")])).toEqual(["Haus", "Tisch"]);
  });
  it("uses the place only when every word has a sentence", () => {
    expect(pairs([item("Das Haus ist alt."), item("Er ging heim."), item("Der Tisch ist neu.")])).toEqual(["Haus", "gehen", "Tisch"]);
    expect(pairs([item("Er ging heim.")])).toEqual([]);
  });
});

describe("words with the same meaning", () => {
  it("either one is right, words without a meaning are not alike", () => {
    expect(sameMeaning(w("Haus", "Ev"), w("Heim", " ev "))).toBe(true);
    expect(sameMeaning(w("Haus", "ev"), w("Tisch", "masa"))).toBe(false);
    expect(sameMeaning(w("a", ""), w("b", ""))).toBe(false);
  });
});
