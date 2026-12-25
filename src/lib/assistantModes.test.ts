import { describe, expect, it } from "vitest";
import { alternate, readHarvest, inList, candKey, readFillBatch, fillBatchPrompt, readFix, readRoleplay, matchCommands, parseCommand, roleplaySystem, wordAskMessage, type CommandId } from "./assistantModes";
import type { Word } from "./types";

const W = (word: string, article: Word["article"] = "none", extra: Partial<Word> = {}): Word =>
  ({ id: word, word, article, translation: "x", sentence: "", grammarInfo: "", category: "", mistakes: 0, ...extra }) as Word;

describe("words from a text", () => {
  it("reads candidates: article split off, duplicates dropped, bad level cleared", () => {
    const c = readHarvest({
      words: [
        { word: "die Wohnung", article: "", meaning: "ev", level: "a2", sentence: "„Die Wohnung ist hell.“" },
        { word: "Wohnung", article: "die", meaning: "daire" },
        { word: "anfangen", article: "x", meaning: "başlamak", level: "Z9" },
        { word: "", meaning: "boş" },
      ],
    });
    expect(c.map((x) => [x.word, x.article, x.level])).toEqual([["Wohnung", "die", "A2"], ["anfangen", "none", ""]]);
    expect(c[0].sentence).toBe("Die Wohnung ist hell.");
  });

  it("knows what is in the list, keeping umlauts apart", () => {
    const words = [W("Straße", "die"), W("schön")];
    expect(inList(words, { word: "strasse" })?.word).toBe("Straße");
    expect(inList(words, { word: "Schön" })?.word).toBe("schön");
    expect(inList(words, { word: "schon" })).toBeNull();
  });

  it("fills a batch by spelling, falls back to the position, skips empty ones", () => {
    const items = [{ word: "Wohnung", article: "die" as const }, { word: "anfangen", article: "none" as const }, { word: "hell", article: "none" as const }];
    const got = readFillBatch(
      { words: [
        { word: "anfangen", article: "none", translation: "başlamak", sentence: "Der Kurs fängt um acht an.", grammarInfo: "trennbar", category: "Fiiller" },
        { word: "die Wohnung", article: "die", translation: "daire", sentence: "Unsere Wohnung hat drei Zimmer.", grammarInfo: "Plural: die Wohnungen" },
        { word: "hel", translation: "" },
      ] },
      items,
    );
    expect(got[candKey("Wohnung", "die")].translation).toBe("daire");
    expect(got[candKey("anfangen", "none")].grammarInfo).toBe("trennbar");
    expect(got[candKey("hell", "none")]).toBeUndefined();
  });

  it("asks to keep the text's sentence only when wanted", () => {
    const items = [{ word: "hell", article: "none" as const, sentence: "Das Zimmer ist hell." }];
    expect(fillBatchPrompt(items, "tr", "A2", true)).toContain('text sentence: "Das Zimmer ist hell."');
    expect(fillBatchPrompt(items, "tr", "A2", false)).not.toContain("text sentence:");
  });
});

describe("text correction", () => {
  it("marks the changed words and keeps the notes", () => {
    const r = readFix({ corrected: "Ich bin nach Hause gegangen.", notes: [{ wrong: "habe", right: "bin", why: "gehen → sein" }] }, "Ich habe nach Hause gegangen.");
    expect(r.ok).toBe(false);
    expect(r.diff.some((d) => d.kind === "extra" && d.word === "habe")).toBe(true);
    expect(r.diff.some((d) => d.kind === "missing" && d.word === "bin")).toBe(true);
    expect(r.notes).toHaveLength(1);
  });
  it("an unchanged text is correct, whatever the notes say", () => {
    const r = readFix({ corrected: "Alles gut.", notes: [{ wrong: "a", right: "b", why: "?" }] }, "Alles gut.");
    expect(r.ok).toBe(true);
    expect(r.notes).toEqual([]);
  });
});

describe("role play", () => {
  it("splits the line, the translation and the correction", () => {
    const r = readRoleplay("Guten Tag! Was darf es sein?\n<<<TR\nİyi günler! Ne istersiniz?\n>>>\n<<<FIX\ncorrected: Ich möchte ein Brot.\nwhy: möchten + Akkusativ\n>>>");
    expect(r.text).toBe("Guten Tag! Was darf es sein?");
    expect(r.tr).toBe("İyi günler! Ne istersiniz?");
    expect(r.fix).toEqual({ corrected: "Ich möchte ein Brot.", why: "möchten + Akkusativ" });
  });
  it("no correction block means no correction; a cut block is hidden", () => {
    expect(readRoleplay("Bitte schön.\n<<<TR\nBuyurun.\n>>>").fix).toBeNull();
    expect(readRoleplay("Bitte schön.\n<<<TR\nBuy").text).toBe("Bitte schön.");
  });
  it("puts the user's words and the level into the scene", () => {
    const s = roleplaySystem("doctor", "B1", [W("Rezept", "das")], "tr");
    expect(s).toContain("das Rezept");
    expect(s).toContain("level B1");
    expect(s).toContain("Turkish");
  });
});

describe("ask about a word", () => {
  it("carries the word's details", () => {
    const m = wordAskMessage("examples", W("Rechnung", "die", { translation: "fatura", sentence: "Die Rechnung kommt." }), "", "tr");
    expect(m).toContain("die Rechnung = fatura");
    expect(m).toContain("Turkish");
  });
});

describe("slash commands", () => {
  const names: Record<CommandId, string> = { text: "metin", fix: "düzelt", roleplay: "canlandır", explain: "açıkla", example: "örnek", add: "ekle", grammar: "gramer", quiz: "test", weak: "zorlar" };
  const n = (id: CommandId) => names[id];
  it("lists the matches while the name is typed", () => {
    expect(matchCommands("/", n)).toHaveLength(9);
    expect(matchCommands("/dü", n)).toEqual(["fix"]);
    expect(matchCommands("/du", n)).toEqual(["fix"]);
    expect(matchCommands("/ek", n)).toEqual(["add"]);
    expect(matchCommands("/ex", n)).toEqual(["explain", "example"]);
    expect(matchCommands("/düzelt bla", n)).toEqual([]);
    expect(matchCommands("hallo", n)).toEqual([]);
  });
  it("reads a full command with its text, in the local name or the English id", () => {
    expect(parseCommand("/düzelt Ich habe gegangen", n)).toEqual({ id: "fix", rest: "Ich habe gegangen" });
    expect(parseCommand("/fix", n)).toEqual({ id: "fix", rest: "" });
    expect(parseCommand("/unbekannt x", n)).toBeNull();
  });
});

describe("review fixes", () => {
  it("does not pair a left-out word with the next one's facts", () => {
    const items = [{ word: "A", article: "none" as const }, { word: "B", article: "none" as const }, { word: "C", article: "none" as const }];
    const got = readFillBatch({ words: [{ word: "A", translation: "a" }, { word: "C", translation: "c" }] }, items);
    expect(got[candKey("B", "none")]).toBeUndefined();
    expect(got[candKey("C", "none")].translation).toBe("c");
  });
  it("tells nouns with another article apart", () => {
    const words = [W("See", "der")];
    expect(inList(words, { word: "See", article: "die" })).toBeNull();
    expect(inList(words, { word: "See", article: "der" })).not.toBeNull();
    expect(inList(words, { word: "see" })).not.toBeNull();
  });
  it("lists commands in the user's language first", () => {
    const n = (id: CommandId) => ({ text: "metin", fix: "düzelt", roleplay: "canlandır", explain: "açıkla", example: "örnek", add: "ekle", grammar: "gramer", quiz: "test", weak: "zorlar" })[id];
    expect(matchCommands("/e", n)[0]).toBe("add");
  });
  it("joins two messages of the same side", () => {
    expect(alternate([{ role: "user", text: "a" }, { role: "user", text: "b" }, { role: "assistant", text: "c" }])).toEqual([{ role: "user", text: "a\n\nb" }, { role: "assistant", text: "c" }]);
  });
  it("keeps the lines of a corrected text", () => {
    const r = readFix({ corrected: "Ich bin hier.\nDu bist da." }, "Ich bin hier.\nDu bist da");
    expect(r.diff.some((d) => d.word === "\n")).toBe(true);
  });
});
