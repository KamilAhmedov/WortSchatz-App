/* The assistant's special modes. Each one is a single, purpose-built request (or none):
     - words from a text: 1 request finds the candidates, then 1 request per 10 chosen words fills them
     - text correction:   1 request, the differences are found here, offline
     - role play:         1 request per turn; the correction and the translation come in the same answer
     - ask about a word:  an ordinary chat message that carries the word's details
     - slash commands:    offline
   Nothing here changes the word list: adding is always the user's click. */
import type { Article, Word } from "./types";
import { CATEGORIES, fullWord } from "./util";
import { normalize } from "./search";
import { grammarRules, langEn, readAddWord, sentenceRules, translationRules, wordDiff, type AddWordAction, type DiffPart, type SentenceLevel } from "./prompts";

/* ---------------------------------------------------------------- words from a text */

/** Longest text sent in one go (≈ 1 page): keeps the request small and the answer complete. */
export const HARVEST_MAX_CHARS = 3000;
/** Words filled per request. */
export const FILL_BATCH = 10;
const MAX_CANDIDATES = 40;

export interface Candidate {
  key: string;
  word: string;
  article: Article;
  meaning: string;
  level: string;
  /** the sentence of the text the word stands in */
  sentence: string;
}

/** Spelling as German compares it: case and ß/ss do not matter, umlauts do (schon ≠ schön). */
const spell = (w: string) => w.toLowerCase().replace(/ß/g, "ss").replace(/\s+/g, " ").trim();
export const candKey = (word: string, article: string) => `${spell(word)}|${article}`;

export function harvestPrompt(text: string, lang: string) {
  const L = langEn(lang);
  return `WORD HARVEST. You are a German teacher. Pick the words from this German text that are worth learning, as JSON.

TEXT:
"""
${text}
"""

JSON: {"words":[{"word":"…","article":"der|die|das|none","meaning":"…","level":"A1|A2|B1|B2|C1","sentence":"…"}]}

Rules:
- "word" is the DICTIONARY FORM: nouns in the nominative singular and capitalised, verbs in the infinitive (separable verbs joined: "anfangen"), adjectives in the base form. Never the inflected form of the text.
- Keep useful nouns, verbs, adjectives, adverbs and fixed expressions ("Bescheid sagen"). Skip names, numbers, and the most basic words every beginner knows (der, und, ich, sein, haben, gut, sehr, …).
- Every word only once. At most ${MAX_CANDIDATES} words, the most useful first.
- "article" only for nouns, otherwise "none".
- "meaning": the meaning IN THIS TEXT, short, in ${L}.
- "level": the CEFR level of the word.
- "sentence": the sentence of the text the word stands in, copied exactly (at most 25 words; cut a longer one at a comma).`;
}

export function readHarvest(raw: any): Candidate[] {
  const list: any[] = Array.isArray(raw) ? raw : Array.isArray(raw?.words) ? raw.words : [];
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const x of list) {
    let word = String(x?.word ?? "").trim().replace(/\s+/g, " ");
    let art = String(x?.article ?? "").trim().toLowerCase();
    const m = word.match(/^(der|die|das)\s+(.+)$/i);
    if (m) {
      art = m[1].toLowerCase();
      word = m[2];
    }
    if (!word || word.length > 60) continue;
    const article = (["der", "die", "das"].includes(art) ? art : "none") as Article;
    const key = candKey(word, article);
    if (seen.has(key)) continue;
    seen.add(key);
    const level = String(x?.level ?? "").toUpperCase().trim();
    out.push({
      key,
      word,
      article,
      meaning: String(x?.meaning ?? "").trim(),
      level: /^[ABC][12]$/.test(level) ? level : "",
      sentence: String(x?.sentence ?? "").trim().replace(/^["„“]+|["“”]+$/g, ""),
    });
    if (out.length >= MAX_CANDIDATES) break;
  }
  return out;
}

/** The word the user already has: same spelling (case and ß/ss aside) and, for two nouns, the same article (der/die See). */
export function inList(words: Word[], c: { word: string; article?: Article }) {
  const n = spell(c.word);
  const art = c.article ?? "none";
  return words.find((w) => spell(w.word ?? "") === n && (art === "none" || w.article === "none" || w.article === art)) ?? null;
}

export interface FillItem {
  word: string;
  article: Article;
  /** the text's sentence, used as the example when the user wants that */
  sentence?: string;
}

export function fillBatchPrompt(items: FillItem[], lang: string, level: SentenceLevel, keepSentence: boolean) {
  const L = langEn(lang);
  const list = items
    .map((it, i) => `${i + 1}. ${it.article !== "none" ? it.article + " " : ""}${it.word}${keepSentence && it.sentence ? ` — text sentence: "${it.sentence}"` : ""}`)
    .join("\n");
  return `You are a native German vocabulary expert. Give the facts for EACH of these German words, as JSON, in the same order.

WORDS:
${list}

JSON: {"words":[{"word":"dictionary form, nouns capitalised, WITHOUT the article","article":"der|die|das|none","translation":"…","sentence":"…","grammarInfo":"…","category":"one of: ${CATEGORIES.join(", ")}"}]}

${translationRules(L)}

${
  keepSentence
    ? `sentence: if a word comes with a "text sentence", copy that sentence EXACTLY as the example (fix only an obvious typo). For a word without one, write one by the rules below.\n\n${sentenceRules(level)}`
    : sentenceRules(level)
}

${grammarRules()}`;
}

/** The filled words, by their key; a word the model left out simply stays unfilled. */
export function readFillBatch(raw: any, items: FillItem[]): Record<string, AddWordAction> {
  const list: any[] = Array.isArray(raw) ? raw : Array.isArray(raw?.words) ? raw.words : [];
  const out: Record<string, AddWordAction> = {};
  items.forEach((it, i) => {
    // match by spelling first; the position is the fallback for a model that changed the spelling a little
    // match by spelling; the position only when the model answered every word (otherwise it would pair the wrong ones)
    const x = list.find((y) => spell(String(y?.word ?? "").replace(/^(der|die|das)\s+/i, "")) === spell(it.word)) ?? (list.length === items.length ? list[i] : undefined);
    if (!x) return;
    const r = readAddWord(x);
    if (!r.translation) return;
    out[candKey(it.word, it.article)] = {
      word: it.word,
      article: it.article !== "none" ? it.article : r.article,
      translation: r.translation,
      sentence: r.sentence,
      grammarInfo: r.grammarInfo,
      category: r.category,
    };
  });
  return out;
}

/* ---------------------------------------------------------------- text correction */

export interface FixNote {
  wrong: string;
  right: string;
  why: string;
}
export interface FixResult {
  original: string;
  corrected: string;
  notes: FixNote[];
  ok: boolean;
  diff: DiffPart[];
}

export function fixPrompt(text: string, lang: string) {
  const L = langEn(lang);
  return `TEXT CORRECTION. You are a careful German teacher. Correct this German text written by a learner.

TEXT:
"""
${text}
"""

JSON: {"corrected":"the whole text, corrected","notes":[{"wrong":"the wrong part","right":"the correct part","why":"short reason in ${L}"}]}

Rules:
- Correct real mistakes only: spelling, capitalisation, article, case, ending, verb form, word order, wrong word. Keep the learner's meaning, words and style wherever they are correct. Do NOT rewrite correct sentences to sound nicer.
- "corrected" keeps the original sentences and line breaks.
- One note per mistake, at most 12; "why" is ONE short sentence in ${L} naming the rule.
- No mistakes at all? "corrected" is the text unchanged and "notes" is [].`;
}

/** Two messages of the same side in a row (a failed answer leaves one) are joined: the models want them alternating. */
export function alternate<T extends { role: "user" | "assistant"; text: string }>(turns: T[]): { role: T["role"]; text: string }[] {
  const out: { role: T["role"]; text: string }[] = [];
  for (const m of turns) {
    const last = out[out.length - 1];
    if (last && last.role === m.role) last.text += "\n\n" + m.text;
    else out.push({ role: m.role, text: m.text });
  }
  return out;
}

/** Word diff that keeps the line breaks when the correction kept the lines. */
function diffKeepingLines(original: string, corrected: string): DiffPart[] {
  const a = original.split(/\n+/);
  const b = corrected.split(/\n+/);
  if (a.length < 2 || a.length !== b.length) return wordDiff(original, corrected);
  return a.flatMap((line, i) => [...(i ? [{ kind: "ok" as const, word: "\n" }] : []), ...wordDiff(line, b[i])]);
}

export function readFix(raw: any, original: string): FixResult {
  const corrected = String(raw?.corrected ?? "").trim() || original;
  const notes: FixNote[] = (Array.isArray(raw?.notes) ? raw.notes : [])
    .map((n: any) => ({ wrong: String(n?.wrong ?? "").trim(), right: String(n?.right ?? "").trim(), why: String(n?.why ?? "").trim() }))
    .filter((n: FixNote) => (n.wrong || n.right) && n.wrong !== n.right)
    .slice(0, 12);
  const diff = diffKeepingLines(original, corrected);
  const ok = diff.every((d) => d.kind === "ok");
  return { original, corrected, notes: ok ? [] : notes, ok, diff };
}

/* ---------------------------------------------------------------- role play */

export const SCENARIOS = [
  { id: "doctor", role: "a friendly family doctor", place: "a doctor's practice; the user is the patient" },
  { id: "bakery", role: "a baker behind the counter", place: "a bakery; the user is a customer" },
  { id: "restaurant", role: "a waiter", place: "a restaurant; the user is a guest" },
  { id: "flat", role: "a landlord showing a flat", place: "a flat viewing; the user wants to rent it" },
  { id: "job", role: "a manager doing a job interview", place: "a job interview; the user is the applicant" },
  { id: "station", role: "a ticket clerk at the counter", place: "a train station; the user needs a ticket and information" },
  { id: "office", role: "a clerk at the citizens' office (Bürgeramt)", place: "a registration office; the user registers an address" },
  { id: "shop", role: "a shop assistant in a clothes shop", place: "a clothes shop; the user wants to buy something" },
] as const;
export type ScenarioId = (typeof SCENARIOS)[number]["id"];
export const RP_LEVELS = ["A1", "A2", "B1", "B2", "C1"] as const;
/** Turns sent back to the model: the conversation stays cheap however long it gets. */
export const RP_HISTORY = 8;

/** Up to 6 of the user's own words to weave in: hard and due ones first, nouns and verbs. */
export function roleplayWords(words: Word[], n = 6): Word[] {
  const pool = words.filter((w) => w.word && w.word.length < 30);
  const hard = pool.filter((w) => w.mistakes > 0).sort((a, b) => b.mistakes - a.mistakes).slice(0, 30);
  const rest = pool.filter((w) => !w.mistakes);
  const pick = (arr: Word[], k: number) => [...arr].sort(() => Math.random() - 0.5).slice(0, k);
  const chosen = [...pick(hard, Math.ceil(n / 2)), ...pick(rest, n)];
  const seen = new Set<string>();
  return chosen.filter((w) => !seen.has(w.id) && seen.add(w.id)).slice(0, n);
}

export function roleplaySystem(id: ScenarioId, level: string, targets: Word[], lang: string) {
  const L = langEn(lang);
  const s = SCENARIOS.find((x) => x.id === id) ?? SCENARIOS[0];
  const lv = (RP_LEVELS as readonly string[]).includes(level) ? (level as SentenceLevel) : "A2";
  return `ROLE PLAY. You are ${s.role}. Scene: ${s.place}. The user is learning German at level ${lv}.

HOW YOU ANSWER:
- Stay in your role and speak ONLY German. Short and natural: at most 3 sentences (about 40 words), then ask the user something to keep the scene going.
- Speak at level ${lv}. ${sentenceRules(lv).split("\n").filter((l) => l.startsWith("- Level")).join(" ")}
- When it fits naturally, use some of the user's own words: ${targets.map(fullWord).join(", ") || "-"}.
- After your German line, ALWAYS add the translation of your line in ${L}:
<<<TR
your line in ${L}
>>>
- If the user's LAST message has a German mistake, ALSO add (otherwise leave this block out):
<<<FIX
corrected: the user's message, corrected
why: one short sentence in ${L} about the rule
>>>
- Never step out of the role outside these blocks. Write plain text, no markdown.`;
}

export const ROLEPLAY_OPEN = "Begin the scene now with your first line.";

export interface RpReply {
  text: string;
  tr: string;
  fix: { corrected: string; why: string } | null;
}

export function readRoleplay(raw: string): RpReply {
  const tr = raw.match(/<<<TR([\s\S]*?)>>>/i)?.[1]?.trim() ?? "";
  const fixBody = raw.match(/<<<FIX([\s\S]*?)>>>/i)?.[1] ?? "";
  const corrected = fixBody.match(/^\s*corrected\s*:\s*(.+)$/im)?.[1]?.trim() ?? "";
  const why = fixBody.match(/^\s*why\s*:\s*(.+)$/im)?.[1]?.trim() ?? "";
  const text = raw.replace(/<<<(TR|FIX)[\s\S]*?>>>/gi, "").replace(/<<<(TR|FIX)[\s\S]*$/i, "").trim();
  return { text, tr, fix: corrected ? { corrected, why } : null };
}

/* ---------------------------------------------------------------- ask about a word */

export const WORD_ASKS = ["explain", "examples", "compare", "mnemonic"] as const;
export type WordAsk = (typeof WORD_ASKS)[number];

export function wordFacts(w: Word) {
  return `${fullWord(w)} = ${w.translation}${w.grammarInfo ? ` [${w.grammarInfo}]` : ""}${w.sentence ? ` | example: "${w.sentence}"` : ""}`;
}

export function wordAskMessage(kind: WordAsk | "free", w: Word, extra: string, lang: string) {
  const L = langEn(lang);
  const about = `(About my word: ${wordFacts(w)})`;
  switch (kind) {
    case "explain":
      return `Explain the word "${fullWord(w)}" to me: what it means, how and when it is used, and what to watch out for. ${about}`;
    case "examples":
      return `Give me 3 new, natural example sentences with "${fullWord(w)}" in everyday situations, each with its ${L} translation under it. Use other forms of the word too (plural, other persons or tenses). ${about}`;
    case "compare":
      return `Which German words are easy to confuse with "${fullWord(w)}" (similar meaning or similar spelling)? Show the difference with one short example each. ${about}`;
    case "mnemonic":
      return `Give me a short, memorable hint (an image, a sound-alike or a little story) to remember "${fullWord(w)}" and its meaning${w.article !== "none" ? " and its article" : ""}. ${about}`;
    default:
      return `${extra}\n${about}`;
  }
}

/* ---------------------------------------------------------------- slash commands */

/** What a command does: start a mode that needs text, run at once, or open the role play setup. */
export const COMMANDS = [
  { id: "text", input: true },
  { id: "fix", input: true },
  { id: "roleplay", input: false },
  { id: "explain", input: true },
  { id: "example", input: true },
  { id: "add", input: true },
  { id: "grammar", input: true },
  { id: "quiz", input: false },
  { id: "weak", input: false },
] as const;
export type CommandId = (typeof COMMANDS)[number]["id"];

const fold = (s: string) => normalize(s).replace(/\s+/g, "");

/**
 * "/dü" → the commands whose name (in the interface language, or the English id) starts so.
 * `names` gives the localised name of each command.
 */
export function matchCommands(input: string, names: (id: CommandId) => string): CommandId[] {
  const m = input.match(/^\/(\S*)$/);
  if (!m) return [];
  const q = fold(m[1]);
  const ids = COMMANDS.map((c) => c.id);
  if (!q) return ids;
  // the names in the user's language first, then the English ones
  const local = ids.filter((id) => fold(names(id)).startsWith(q));
  return [...local, ...ids.filter((id) => !local.includes(id) && id.startsWith(q))];
}

/** "/düzelt Ich habe gegangen" → the command and its text, when the name is written out in full. */
export function parseCommand(input: string, names: (id: CommandId) => string): { id: CommandId; rest: string } | null {
  const m = input.match(/^\/(\S+)(?:\s+([\s\S]*))?$/);
  if (!m) return null;
  const q = fold(m[1]);
  const c = COMMANDS.find((x) => fold(names(x.id)) === q || x.id === q);
  return c ? { id: c.id, rest: (m[2] ?? "").trim() } : null;
}
