/**
 * Every prompt in one place. The rules are the web app's (proven with small
 * models), written in English so any model follows them, with the language of
 * meanings / translations / explanations as a parameter instead of fixed
 * Azerbaijani. German parts always stay German.
 */
import { CATEGORIES, fullWord } from "./util";
import { isDue, isLearned, isNew } from "./srs";
import type { Article, Word } from "./types";

export const MEANING_LANGS = [
  { id: "tr", name: "Türkçe", en: "Turkish" },
  { id: "az", name: "Azərbaycanca", en: "Azerbaijani" },
  { id: "en", name: "English", en: "English" },
  { id: "ru", name: "Русский", en: "Russian" },
] as const;
export type MeaningLang = (typeof MEANING_LANGS)[number]["id"];

export function langEn(id: string | undefined) {
  if (id === "de") return "German";
  return MEANING_LANGS.find((l) => l.id === id)?.en ?? "English";
}

/** The meaning language: the saved choice, else the UI language, else English (German UI → English). */
export function meaningLang(pref: string | undefined, ui: string): MeaningLang {
  if (MEANING_LANGS.some((l) => l.id === pref)) return pref as MeaningLang;
  return MEANING_LANGS.some((l) => l.id === ui) ? (ui as MeaningLang) : "en";
}

/* ---------------------------------------------------------------- add word */

/** How hard the example sentence of a new word may be. */
export const SENTENCE_LEVELS = ["A1", "A2", "B1", "B2", "C1"] as const;
export type SentenceLevel = (typeof SENTENCE_LEVELS)[number];
const SENTENCE_RULES: Record<SentenceLevel, string> = {
  A1: "Level A1: Präsens only, one short main clause of 4-8 words, only the most basic everyday words around the target word.",
  A2: "Level A2: Präsens or Perfekt, 6-10 words, at most one simple clause with und/aber/weil, everyday vocabulary.",
  B1: "Level B1: 8-14 words, a subordinate clause (weil, dass, wenn, obwohl) is welcome, common vocabulary.",
  B2: "Level B2: 10-18 words, richer structures (Relativsatz, Passiv, Konjunktiv II) where they fit naturally.",
  C1: "Level C1: 12-22 words, idiomatic, precise and stylistically mature, as in a good newspaper or novel.",
};
export function sentenceLevel(v: unknown): SentenceLevel {
  return (SENTENCE_LEVELS as readonly string[]).includes(String(v)) ? (v as SentenceLevel) : "A2";
}

export function addWordPrompt(word: string, lang: string, level: SentenceLevel = "A2") {
  const L = langEn(lang);
  return `You are a native German vocabulary expert. Give the facts for this German word as one JSON object.

Word: "${word}"

JSON format:
{
  "word": "the word in its dictionary form, nouns capitalised, WITHOUT the article",
  "article": "der" | "die" | "das" | "none",
  "translation": "meaning(s) in ${L}, by the rules below",
  "sentence": "ONE German example sentence, by the sentence rules below",
  "grammarInfo": "a SHORT, complete grammar note, by the rules below",
  "category": "the best fitting one of: ${CATEGORIES.join(", ")}"
}

${translationRules(L)}

${sentenceRules(level)}

${grammarRules()}`;
}

export function translationRules(L: string) {
  return `translation rules:
- Write the meanings ONLY in ${L}.
- The main, most common meaning comes FIRST.
- If the word has other genuinely different, common meanings, add them separated by commas (at most 4). One meaning only? Write only that.
- Do not repeat near-synonyms; only truly different meanings.`;
}

export function grammarRules() {
  return `grammarInfo rules (one line, short, no filler):
- Noun: the plural. Example: "Plural: die Häuser" (no plural: "Plural: -")
- Verb: Partizip II with its auxiliary; if irregular, Präteritum too. Example: "Partizip II: gegangen (sein) · Präteritum: ging"
- Adjective/adverb: irregular comparison if any. Example: "gut → besser → am besten"
- IN ADDITION, if there is one rule a learner really must know about this word, add it very briefly after " · ":
  separable verb ("trennbar"), the preposition it takes ("warten auf + Akk."), the case it requires ("helfen + Dativ"), plural only ("nur Plural").
- If there is no such special rule, write nothing extra.
- "article" is "none" for everything that is not a noun.`;
}

export function sentenceRules(level: SentenceLevel) {
  return `sentence rules (the sentence must TEACH the word):
- One complete sentence that a native speaker would really say or write in daily life. It must make logical sense in the real world: no absurd, surreal or contradictory combinations.
- Use the word in its MAIN meaning (the first meaning in "translation"), correctly inflected for this sentence.
- The context must make the meaning clear: someone who does not know the word could guess it from the rest of the sentence. A sentence that would work with almost any other word (e.g. "Das ist ein Fenster.", "Ich mag das Fenster.", "Ich sehe den Hund.") is FORBIDDEN.
- Every other word in the sentence is simpler and more common than the target word.
- Flawless grammar: correct article, case, word order and verb ending.
- No names of real people, no lists, no quotation marks, no translation, no explanation.
- ${SENTENCE_RULES[level]}
- Check before answering: is the sentence natural, true to life and clearly about the meaning of the word? If not, write a better one.`;
}

/** Only a new example sentence, for a word whose other fields are already there. */
export function sentencePrompt(w: { word: string; article: Article; translation: string }, level: SentenceLevel, avoid: string) {
  return `You are a native German teacher. Write one new example sentence for this German word as JSON: {"sentence": "..."}

Word: "${fullWord(w as Word)}" (meaning: ${w.translation || "?"})
${avoid ? `Do NOT repeat or paraphrase this earlier sentence: "${avoid}"\n` : ""}
${sentenceRules(level)}`;
}

export interface AddWordResult {
  word?: string;
  article: Article;
  translation: string;
  sentence: string;
  grammarInfo: string;
  category: string[];
}

export function readAddWord(raw: any): AddWordResult {
  const art = String(raw?.article || "").toLowerCase();
  const cat = String(raw?.category || "").trim();
  const cats = cat ? cat.split(/\s*,\s*/).filter((c) => (CATEGORIES as readonly string[]).includes(c)) : [];
  return {
    word: typeof raw?.word === "string" ? raw.word.trim() : undefined,
    article: (["der", "die", "das"].includes(art) ? art : "none") as Article,
    translation: String(raw?.translation || "").trim(),
    sentence: String(raw?.sentence || "").trim(),
    grammarInfo: String(raw?.grammarInfo || "").trim(),
    category: cats.length ? cats : ["Genel"],
  };
}

/* ---------------------------------------------------------------- story */

export const LEVELS = [
  {
    id: "A1",
    rules: [
      "ONLY Präsens. Perfekt, Präteritum and Futur are FORBIDDEN.",
      "Only main clauses (Hauptsätze). Do NOT use subordinate clauses (weil, dass, wenn).",
      "Sentences have at most 8 words.",
      "Stay inside the 500 most common basic words.",
      "Only Nominativ and Akkusativ. Do NOT use Dativ/Genitiv.",
    ],
  },
  {
    id: "A2",
    rules: [
      "Use Präsens and Perfekt. Präteritum only for \"war\" and \"hatte\".",
      "Simple subordinate clauses with \"weil\", \"dass\", \"und\", \"aber\", \"oder\" are allowed.",
      "Sentences have at most 12 words.",
      "Dativ is allowed, Genitiv is NOT.",
      "Everyday vocabulary: home, work, shopping, travel, family.",
    ],
  },
  {
    id: "B1",
    rules: [
      "Präsens, Perfekt and Präteritum freely.",
      "Subordinate clauses freely: weil, dass, obwohl, während, wenn, als.",
      "Relative clauses (with der/die/das) are allowed.",
      "Sentences have at most 16 words.",
      "All cases (Nominativ, Akkusativ, Dativ, Genitiv) are allowed.",
    ],
  },
  {
    id: "B2",
    rules: [
      "All tenses, Passiv and Konjunktiv II are allowed.",
      "Complex sentence structures and Partizipialkonstruktionen are allowed.",
      "Nominalisierung and idiomatic expressions fit.",
      "Sentence length is free, but keep it readable.",
    ],
  },
  {
    id: "C1",
    rules: [
      "Rich, literary language. Every grammatical structure is allowed.",
      "Use idioms, sayings, subtle meanings and stylistic play.",
      "The text should have literary quality; do not simplify.",
    ],
  },
] as const;
export type Level = (typeof LEVELS)[number]["id"];

export const GENRES = [
  { id: "daily", hint: "an everyday, realistic scene (home, work, street, shop); simple and natural language" },
  { id: "dialog", hint: "a lively dialogue between two people; every line starts on a new line with \"—\"" },
  { id: "funny", hint: "light and funny; an unexpected but logical twist at the end" },
  { id: "mystery", hint: "build a small mystery, keep the suspense and REVEAL the answer at the end" },
  { id: "adventure", hint: "an eventful journey or discovery; the place changes and tension rises" },
  { id: "news", hint: "short news style: the first sentence gives the main event, then details; objective, NO first person" },
  { id: "letter", hint: "a personal letter or e-mail: greeting (Liebe/Lieber …), body, closing and signature" },
  { id: "diary", hint: "a diary entry: start with a date, first person, past tense, personal thoughts and feelings" },
  { id: "interview", hint: "an interview: the journalist's questions and the guest's answers alternate; questions end with a question mark" },
  { id: "recipe", hint: "a recipe: first the list of ingredients, then numbered steps; use the imperative" },
  { id: "fairytale", hint: "a fairy tale: start with \"Es war einmal…\", simple past (Präteritum), a small moral at the end" },
  { id: "scifi", hint: "a short science-fiction scene in the future; describe the technology but keep the language simple" },
  { id: "review", hint: "a review (film, book, restaurant): what it is, what was good, what was not, a recommendation at the end" },
  { id: "howto", hint: "an explanatory text: explain step by step how something is done; use \"zuerst, dann, danach, zum Schluss\"" },
] as const;
export type Genre = (typeof GENRES)[number]["id"];

export const LENGTHS = [
  { id: "short", words: 90 },
  { id: "medium", words: 170 },
  { id: "long", words: 260 },
] as const;
export type Length = (typeof LENGTHS)[number]["id"];

export const STORY_MODES = ["AUTO", "DUE", "HARD", "NEW", "LEARNED", "MIXED"] as const;
export type StoryMode = (typeof STORY_MODES)[number];

export function storySystem(lang: string) {
  const L = langEn(lang);
  return `You are an experienced German teacher with native-level German and a story writer.
Your job: write a short, INTERESTING and GRAMMATICALLY FLAWLESS German text using the learner's own word list.

Fixed rules:
1. ZERO grammar mistakes in German. Articles, cases, verb forms and word order must be perfect.
2. Use ALL the given target words in the text. They may be inflected ("gehen" → "ging", "Haus" → "Häuser").
3. The text is one complete story: beginning, development, ending. NOT a pile of unrelated sentences.
4. The translation is in ${L}: natural and fluent, not word for word.
5. Answer ONLY with JSON. No explanation, no intro, no markdown.
6. Do not invent words. If unsure about a structure, choose the simpler one.`;
}

export function storyPrompt(p: { words: Word[]; level: Level; genre: Genre; genreName: string; length: Length; glossary: boolean; lang: string }) {
  const L = langEn(p.lang);
  const lv = LEVELS.find((l) => l.id === p.level) ?? LEVELS[2];
  const g = GENRES.find((x) => x.id === p.genre) ?? GENRES[0];
  const len = LENGTHS.find((x) => x.id === p.length) ?? LENGTHS[1];
  const list = p.words.map((w, i) => `${i + 1}. ${fullWord(w)} — ${w.translation}`).join("\n");
  const gl = p.glossary ? `,\n  "glossary": [{ "word": "a hard word from the text", "meaning": "its short meaning in ${L}" }]` : "";
  return `TARGET WORDS (all must appear in the text):
${list}

LEVEL: ${lv.id}
Mandatory frame for this level:
${lv.rules.map((r) => `- ${r}`).join("\n")}

GENRE: ${p.genreName} — ${g.hint}
LENGTH: about ${len.words} words (±20). Not more, not less.

STEPS (for yourself, do not show them):
1. Read the target words and think of a scene where all of them fit naturally.
2. Build the story: who, where, what happens, how it ends.
3. Write it inside the ${lv.id} frame.
4. CHECK: (a) are all target words there? (b) any grammar mistake? (c) is the level rule broken? (d) is the length right? Fix anything wrong.

ANSWER FORMAT — exactly this JSON, nothing else:
{
  "title": "a short German title (3-5 words)",
  "story": "the German text. Separate paragraphs with \\n.",
  "translation": "a natural ${L} translation of the whole text, same paragraphs.",
  "usedWords": ["base forms of the target words you used"]${gl}
}`;
}

/** The word pool for a story selection mode (the web app's rules). */
export function pickStoryWords(words: Word[], mode: StoryMode): Word[] {
  const now = Date.now();
  switch (mode) {
    case "LEARNED":
      return words.filter(isLearned);
    case "NEW":
      return words.filter(isNew);
    case "DUE":
      return words.filter((w) => isDue(w, now));
    case "HARD":
      return words.filter((w) => w.mistakes > 0).sort((a, b) => b.mistakes - a.mistakes);
    case "MIXED":
      return [...words];
    default: {
      const hard = words.filter((w) => w.mistakes > 0).sort((a, b) => b.mistakes - a.mistakes);
      const fresh = words.filter(isNew);
      const mix = [...hard.slice(0, 10), ...fresh.slice(0, 10)];
      return mix.length >= 3 ? mix : [...words];
    }
  }
}

/* ---------------------------------------------------------------- AI practice */

export const PRACTICE_SYSTEM = "You are a German teacher. You answer only with a valid JSON object, no markdown, no explanation.";

export function practicePrompt(words: Word[], level: string, lang: string) {
  const L = langEn(lang);
  return `Prepare a German practice at level ${level}.
Write ONE sentence for EACH of these words: [${words.map((w) => w.word).join(", ")}].
Return only this JSON object:
{"sentences":[{
  "target":"the word from the list this sentence is for, copied exactly",
  "sentenceDe":"a grammatically flawless German sentence that uses the target word",
  "sentenceL1":"a natural ${L} translation of the whole sentence",
  "hints":["a short grammar hint in ${L}","hint 2"],
  "words":[{"l1":"word of the ${L} sentence","de":"its German counterpart"}]
}]}
RULES:
- "sentenceL1" must be completely natural ${L}. Do not translate word for word.
- The "words" array covers ALL words of "sentenceL1" in order, each with its counterpart in "sentenceDe". If grammar does not map 1:1, match by meaning.
- Exactly as many sentences as words, no more, no fewer.`;
}

export interface PracticeItem {
  target?: string;
  sentenceDe: string;
  sentenceL1: string;
  hints: string[];
  words: { l1: string; de: string }[];
}

export function readPractice(raw: any): PracticeItem[] {
  let p = raw;
  if (p && !Array.isArray(p)) p = Array.isArray(p.sentences) ? p.sentences : Object.values(p).find((v) => Array.isArray(v)) ?? [];
  if (!Array.isArray(p)) return [];
  return p
    .map((x: any) => ({ ...x, sentenceL1: x?.sentenceL1 ?? x?.sentenceAz ?? x?.sentenceTr ?? x?.sentenceEn }))
    .filter((x: any) => x && typeof x.sentenceDe === "string" && typeof x.sentenceL1 === "string" && x.sentenceDe.trim() && x.sentenceL1.trim())
    .map((x: any) => ({
      target: typeof x.target === "string" ? x.target.trim() : "",
      sentenceDe: x.sentenceDe.trim(),
      sentenceL1: x.sentenceL1.trim(),
      hints: Array.isArray(x.hints) ? x.hints.filter((h: unknown) => typeof h === "string") : [],
      words: Array.isArray(x.words)
        ? x.words
            .map((w: any) => ({ l1: w?.l1 ?? w?.az ?? w?.tr ?? w?.en, de: w?.de }))
            .filter((w: any) => typeof w.l1 === "string" && typeof w.de === "string")
        : [],
    }));
}

/**
 * Which word each sentence is for: by the word the model names, else by finding the word in the
 * sentence, else by its place, but only when no sentence is missing. A sentence that fits no word is
 * left out: its answer would be counted for the wrong one.
 */
export function pairPractice(items: PracticeItem[], words: Word[]): (PracticeItem & { word: Word })[] {
  const low = (s: string) => s.toLowerCase().replace(/^(der|die|das)\s+/, "").trim();
  const free = [...words];
  const take = (w: Word | undefined) => (w ? free.splice(free.indexOf(w), 1)[0] : undefined);
  const out: (Word | undefined)[] = items.map((it) => (it.target ? take(free.find((w) => low(w.word) === low(it.target!))) : undefined));
  items.forEach((it, i) => {
    if (out[i]) return;
    const sentence = it.sentenceDe.toLowerCase();
    out[i] = take(free.find((w) => {
      const b = low(w.word);
      return b.length >= 3 && sentence.includes(b.length > 5 ? b.slice(0, -2) : b);
    }));
  });
  items.forEach((_, i) => {
    if (!out[i] && items.length === words.length && free.includes(words[i])) out[i] = take(words[i]);
  });
  return items.flatMap((it, i) => (out[i] ? [{ ...it, word: out[i]! }] : []));
}

export function evalPrompt(item: PracticeItem, answer: string, lang: string) {
  const L = langEn(lang);
  return `Grade the learner's translation.
${L} sentence: "${item.sentenceL1}"
Expected German sentence: "${item.sentenceDe}"
The learner wrote: "${answer}"
Ignore punctuation mistakes if they do not change the meaning. Other correct German variants are also correct.
Return only this JSON object:
{"status":"correct" or "partial" or "wrong",
 "message":"a short, friendly explanation in ${L}; if there is a mistake, say why",
 "correctVersion":"the correct German sentence (closest to the learner's version)"}`;
}

/* ---------------------------------------------------------------- word diff + hints */

const plain = (x: string) => String(x || "").toLowerCase().replace(/[.,!?;:„“"'()]/g, "").trim();

export type DiffPart = { kind: "ok" | "case" | "missing" | "extra"; word: string; right?: string };

/** Word-by-word comparison (LCS), instant and offline. */
export function wordDiff(answer: string, right: string): DiffPart[] {
  const a = String(answer || "").trim().split(/\s+/).filter(Boolean);
  const b = String(right || "").trim().split(/\s+/).filter(Boolean);
  const c = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) c[i][j] = plain(a[i - 1]) === plain(b[j - 1]) ? c[i - 1][j - 1] + 1 : Math.max(c[i - 1][j], c[i][j - 1]);
  const out: DiffPart[] = [];
  let i = a.length;
  let j = b.length;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && plain(a[i - 1]) === plain(b[j - 1])) {
      out.unshift({ kind: a[i - 1] === b[j - 1] ? "ok" : "case", word: a[i - 1], right: b[j - 1] });
      i--;
      j--;
    } else if (j > 0 && (i === 0 || c[i][j - 1] >= c[i - 1][j])) {
      out.unshift({ kind: "missing", word: b[j - 1] });
      j--;
    } else {
      out.unshift({ kind: "extra", word: a[i - 1] });
      i--;
    }
  }
  return out;
}

/** Automatic hints that open step by step: word count → initial letters → the start. */
export function autoHints(sentence: string, t: (k: string, v?: Record<string, string | number>) => string) {
  const ws = String(sentence || "").trim().split(/\s+/).filter(Boolean);
  if (!ws.length) return [];
  const letters = ws.map((w) => w[0] + "·".repeat(Math.max(0, w.length - 1))).join(" ");
  const start = ws.slice(0, Math.max(1, Math.ceil(ws.length / 3))).join(" ");
  return [t("aip.hint.words", { n: ws.length }), t("aip.hint.letters", { letters }), t("aip.hint.first", { start: start + "…" })];
}

/* ---------------------------------------------------------------- assistant */

export const QUICK_TASKS = [
  { id: "text", ask: true },
  { id: "fix", ask: true },
  { id: "roleplay", ask: false },
  { id: "add", ask: true },
  { id: "explain", ask: true },
  { id: "grammar", ask: true },
  { id: "talk", ask: true },
  { id: "weak", ask: false },
  { id: "quiz", ask: false },
  { id: "example", ask: true },
] as const;
export type QuickTask = (typeof QUICK_TASKS)[number]["id"];

export function assistantSystem(lang: string) {
  const L = langEn(lang);
  return `You are the assistant inside "WortSchatz", a personal app for learning German vocabulary. The user is learning German.

RULES:
1. ALWAYS write your explanations, comments and questions in ${L}.
2. GERMAN PARTS STAY GERMAN: example sentences, exercise sentences, corrected sentences, words and grammar examples are written in German. Only their explanation is in ${L}.
3. Be short and to the point. No intro phrases like "Of course, let me help" — go straight to the answer.
4. Everything you write in German must be grammatically flawless: article, case, verb form, word order.
5. When correcting: first write the CORRECT German version, then explain why in 1-2 sentences.
6. You get information about the user's word list; use it when the question relates to it.
7. Do not make things up. If you are not sure, say so.
8. Write plain text. No markdown headings, asterisks or ###. For lists start the line with "-".
9. Keep answers under 200 words unless the user explicitly asks for a long explanation.

ADDING A WORD:
If the user EXPLICITLY wants to add a new word, append exactly this block at the END of your answer:

<<<ADD_WORD
word: the German word (nouns capitalised, without article)
article: der or die or das or none
translation: the meaning in ${L} (main meaning first, 2-4 meanings separated by commas if needed)
sentence: one natural German sentence a native speaker would really say, whose context makes the meaning of the word clear
grammar: noun → "Plural: die …"; verb → "Partizip II: … (haben/sein)"; add an important rule after " · " if there is one
category: Genel or Seyahat or Yiyecek/İçecek or Fiiller or Sıfatlar or Zaman/Mekan or Meslekler or Aile/İnsanlar or Vücut/Sağlık or Ev/Eşyalar
>>>

Write one short sentence before the block.
If the user only asks what a word means, do NOT write the block — just explain.`;
}

export interface AddWordAction {
  word: string;
  article: Article;
  translation: string;
  sentence: string;
  grammarInfo: string;
  category: string[];
}

function field(body: string, name: string) {
  const m = body.match(new RegExp("^\\s*" + name + "\\s*:\\s*(.+)$", "im"));
  return m ? m[1].trim() : "";
}

export function parseAssistantReply(text: string): { reply: string; action: AddWordAction | null } {
  if (!text) return { reply: "", action: null };
  const block = text.match(/<<<ADD_WORD([\s\S]*?)>>>/i);
  if (!block) return { reply: text.trim(), action: null };
  const reply = (text.slice(0, block.index) + text.slice((block.index ?? 0) + block[0].length)).trim();
  const body = block[1];
  const word = field(body, "word");
  if (!word) return { reply: reply || text.trim(), action: null };
  const art = field(body, "article").toLowerCase();
  const cat = field(body, "category");
  const cats = cat.split(/\s*,\s*/).filter((c) => (CATEGORIES as readonly string[]).includes(c));
  return {
    reply,
    action: {
      word: word.replace(/^(der|die|das)\s+/i, ""),
      article: (["der", "die", "das"].includes(art) ? art : "none") as Article,
      translation: field(body, "translation"),
      sentence: field(body, "sentence"),
      grammarInfo: field(body, "grammar") || field(body, "grammarInfo"),
      category: cats.length ? cats : ["Genel"],
    },
  };
}

/** A small, useful context — never the whole list (1000+ words would eat tokens). */
export function assistantContext(words: Word[], userText = "") {
  if (!words.length) return "The user has no words yet.";
  const now = Date.now();
  const learned = words.filter(isLearned).length;
  const due = words.filter((w) => isDue(w, now)).length;
  const hard = [...words]
    .filter((w) => w.mistakes > 0)
    .sort((a, b) => b.mistakes - a.mistakes)
    .slice(0, 12)
    .map((w) => `${fullWord(w)} (${w.translation}) - ${w.mistakes} mistakes`);
  const terms = userText.toLowerCase().match(/[\p{L}]{3,}/gu) || [];
  const related = words
    .filter((w) => terms.some((s) => w.word?.toLowerCase().includes(s) || w.translation?.toLowerCase().includes(s)))
    .slice(0, 8)
    .map((w) => `${fullWord(w)} = ${w.translation}${w.grammarInfo ? ` [${w.grammarInfo}]` : ""}${w.sentence ? ` | "${w.sentence}"` : ""}`);
  const parts = [`The user's list has ${words.length} words. ${learned} are learned, ${due} are due for review today.`];
  if (hard.length) parts.push(`Words with the most mistakes:\n${hard.join("\n")}`);
  if (related.length) parts.push(`Words that may relate to the question:\n${related.join("\n")}`);
  return parts.join("\n\n");
}

export function quickTaskMessage(id: QuickTask, extra: string, lang: string) {
  const L = langEn(lang);
  switch (id) {
    case "add":
      return `I want to add the word "${extra}" to my list. Prepare its details.`;
    case "fix":
      return `Check this German sentence of mine and correct the mistakes:\n"${extra}"`;
    case "explain":
      return `Explain the word "${extra}": meaning, article, plural, how it is used and one example sentence.`;
    case "grammar":
      return extra;
    case "talk":
      return `Practise a German conversation with me about "${extra}". Stay in your role, I answer. Correct my mistakes briefly. Start simple and ask me a question after each of your answers.`;
    case "weak":
      return "Take the words I make the most mistakes with and give a short memory hint for each.";
    case "quiz":
      return "Prepare 5 questions from the words in my list and give them to me. Wait for my answers and check them all together. Do not write the answers now.";
    case "example":
      return `Write 3 different example sentences for "${extra}" and put the ${L} translation under each.`;
    default:
      return extra;
  }
}
