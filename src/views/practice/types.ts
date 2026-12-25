import type { Word } from "../../lib/types";

export type Mode = "classic" | "time_attack" | "quiz" | "match" | "ai_practice";

export interface Session {
  score: number;
  correct: number;
  wrong: number;
  combo: number;
  maxCombo: number;
  mistakes: Word[];
  record: boolean;
}

const meaning = (w: Word) => w.translation.trim().toLowerCase();
/** Two words with the same meaning text ("Haus" and "Heim", both "ev"): either one is a right answer. */
export const sameMeaning = (a: Word, b: Word) => a.id === b.id || (!!meaning(a) && meaning(a) === meaning(b));

/** German letters for people without a German keyboard: "ae" counts as "ä". */
export function foldGerman(s: string) {
  return s
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss");
}
