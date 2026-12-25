import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  (globalThis as any).document ??= { documentElement: {} };
});

import { i18n, t } from "./index.svelte";
import tr from "./tr";
import en from "./en";
import de from "./de";
import az from "./az";
import ru from "./ru";
import { addWordPrompt, sentencePrompt, sentenceLevel } from "../prompts";

describe("languages", () => {
  it("every language has every text, and every {placeholder} of it", () => {
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
    for (const [name, d] of Object.entries({ en, de, az, ru })) {
      for (const k of Object.keys(tr)) {
        const v = (d as Record<string, string>)[k];
        expect(v, `${name}: ${k}`).toBeTypeOf("string");
        // a plural form "{n|a|b|c}" also counts as using {n}
        const used = new Set([...v.matchAll(/\{(\w+)(?:\|[^{}]*)?\}/g)].map((m) => m[1]));
        for (const p of vars((tr as Record<string, string>)[k]).split(",").filter(Boolean)) expect(used.has(p), `${name}: ${k} needs {${p}}`).toBe(true);
      }
    }
  });

  it("Russian picks the noun form that goes with the number", () => {
    i18n.lang = "ru";
    expect(t("w.count", { n: 1 })).toBe("1 слово");
    expect(t("w.count", { n: 3 })).toBe("3 слова");
    expect(t("w.count", { n: 5 })).toBe("5 слов");
    expect(t("w.count", { n: 11 })).toBe("11 слов");
    expect(t("w.count", { n: 21 })).toBe("21 слово");
    expect(t("w.count", { n: 24 })).toBe("24 слова");
    expect(t("today.days", { n: 2 })).toBe("2 дня");
    i18n.lang = "en";
    expect(t("w.count", { n: 1 })).toBe("1 word");
    expect(t("w.count", { n: 2 })).toBe("2 words");
    expect(t("today.due.title", { n: 1 })).toBe("1 word is due");
    i18n.lang = "de";
    expect(t("w.catDone", { n: 1 })).toBe("Kategorie von 1 Wort geändert");
    expect(t("w.catDone", { n: 3 })).toBe("Kategorie von 3 Wörtern geändert");
  });
});

describe("example sentences", () => {
  it("the level reaches the prompt, and an unknown level falls back to A2", () => {
    expect(addWordPrompt("Fenster", "ru", "C1")).toContain("Level C1");
    expect(addWordPrompt("Fenster", "ru", "C1")).toContain("in Russian");
    expect(addWordPrompt("Fenster", "tr")).toContain("Level A2");
    expect(sentenceLevel("B2")).toBe("B2");
    expect(sentenceLevel("X9")).toBe("A2");
    const p = sentencePrompt({ word: "Fenster", article: "das", translation: "окно" }, "B1", "Das Fenster ist offen.");
    expect(p).toContain('"das Fenster"');
    expect(p).toContain("Das Fenster ist offen.");
    expect(p).toContain("Level B1");
  });
});
