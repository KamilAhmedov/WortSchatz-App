/* The assistant's reach into the app, without any vendor-specific "function calling":
   the model writes small <<<BLOCKS>>> and the app reads them.

   Reading (run at once, the result goes back to the model in a hidden follow-up turn):
     <<<FIND: query>>>              fuzzy search in the list
     <<<LIST: status=hard; category=Fiiller; article=der; sort=mistakes; limit=30>>>
     <<<STATS>>>                    learning progress, streak, last 7 days
   Acting (shown to the user as a card; nothing changes until they press its button):
     <<<ADD_WORD ...>>>  (see prompts.ts)   <<<EDIT_WORD ...>>>   <<<OPEN ...>>>

   Small lists go into the prompt whole (≈8 tokens a word); big ones are reached through
   FIND / LIST, so a 2000-word list does not cost 16k tokens on every message. */
import type { Article, DailyStat, Word, WordInput } from "./types";
import { CATEGORIES, fullWord, streak, bestStreak, localDay, addDays } from "./util";
import { isDue, isLearned, isNew, learnPercent } from "./srs";
import { searchWords } from "./search";
import { parseAssistantReply, type AddWordAction } from "./prompts";

/** up to this many words the whole list is sent with every message */
export const FULL_LIST_MAX = 400;
const MAX_EDITS = 20;

export type Status = "new" | "learning" | "learned" | "due" | "hard";
export type OpenTarget = "review" | "practice" | "words" | "stats" | "story";
export const PRACTICE_MODES = ["classic", "time_attack", "quiz", "match", "ai_practice"] as const;
export type PracticeMode = (typeof PRACTICE_MODES)[number];

export interface EditAction {
  id: string;
  word: string;
  article: Article;
  patch: WordInput;
  changes: { field: "article" | "translation" | "sentence" | "grammarInfo" | "category"; from: string; to: string }[];
}
export interface OpenAction {
  target: OpenTarget;
  mode?: PracticeMode;
  ids?: string[];
  filter?: { status?: Status; cat?: string; article?: Article };
}
export interface Actions {
  adds: AddWordAction[];
  edits: EditAction[];
  open: OpenAction | null;
}

const line = (w: Word) => `${fullWord(w)}=${w.translation}`;
const detail = (w: Word) =>
  `${fullWord(w)} = ${w.translation}` +
  (w.grammarInfo ? ` [${w.grammarInfo}]` : "") +
  (w.sentence ? ` | "${w.sentence}"` : "") +
  ` | ${w.category.join(", ")} | ${learnPercent(w)}% learned, ${w.mistakes} mistakes`;

function statusOf(w: Word, now: number): Status {
  if (isDue(w, now) && !isNew(w)) return "due";
  if (isNew(w)) return "new";
  return isLearned(w) ? "learned" : "learning";
}

function catCounts(words: Word[]) {
  const m = new Map<string, number>();
  for (const w of words) for (const c of w.category) m.set(c, (m.get(c) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c} ${n}`).join(", ");
}

/** What goes into the system prompt about the user's list. */
export function listContext(words: Word[], userText: string) {
  if (!words.length) return "The user has no words yet.";
  const now = Date.now();
  const learned = words.filter(isLearned).length;
  const due = words.filter((w) => isDue(w, now)).length;
  const fresh = words.filter(isNew).length;
  const parts = [
    `${words.length} words: ${learned} learned, ${words.length - learned - fresh} learning, ${fresh} new; ${due} due for review now.`,
    `Categories: ${catCounts(words)}.`,
  ];
  const hard = [...words].filter((w) => w.mistakes > 0).sort((a, b) => b.mistakes - a.mistakes).slice(0, 10);
  if (hard.length) parts.push(`Most mistakes: ${hard.map((w) => `${fullWord(w)} (${w.mistakes})`).join(", ")}.`);
  if (words.length <= FULL_LIST_MAX) {
    parts.push(`THE WHOLE LIST (word=meaning):\n${[...words].sort((a, b) => a.word.localeCompare(b.word, "de")).map(line).join("\n")}`);
  } else {
    parts.push(`The list is too long to include. Use FIND or LIST to look words up before answering about them.`);
    const related = matchText(words, userText).slice(0, 8);
    if (related.length) parts.push(`Words that may relate to the message:\n${related.map(detail).join("\n")}`);
  }
  return parts.join("\n");
}

function matchText(words: Word[], text: string) {
  const terms = text.toLowerCase().match(/[\p{L}]{3,}/gu) || [];
  return words.filter((w) => terms.some((s) => w.word.toLowerCase().includes(s) || w.translation.toLowerCase().includes(s)));
}

/* ------------------------------------------------------------------ reading tools */

type ReadTool = { kind: "find"; q: string } | { kind: "list"; args: Record<string, string> } | { kind: "stats" };

export function readTools(raw: string): ReadTool[] {
  const out: ReadTool[] = [];
  for (const m of raw.matchAll(/<<<\s*(FIND|LIST|STATS)\s*:?\s*([\s\S]*?)>>>/gi)) {
    const k = m[1].toUpperCase();
    const body = m[2].trim();
    if (k === "FIND" && body) out.push({ kind: "find", q: body.slice(0, 80) });
    else if (k === "LIST") {
      const args: Record<string, string> = {};
      for (const p of body.split(/[;\n,]+/)) {
        const [key, ...v] = p.split("=");
        if (key && v.length) args[key.trim().toLowerCase()] = v.join("=").trim();
      }
      out.push({ kind: "list", args });
    } else if (k === "STATS") out.push({ kind: "stats" });
  }
  return out.slice(0, 4);
}

export function runTools(tools: ReadTool[], words: Word[], stats: DailyStat[]) {
  const now = Date.now();
  return tools
    .map((tool) => {
      if (tool.kind === "find") {
        const hits = searchWords(words, tool.q).slice(0, 25);
        return `FIND "${tool.q}": ${hits.length ? `\n${hits.map(detail).join("\n")}` : "no words found"}`;
      }
      if (tool.kind === "list") {
        const a = tool.args;
        let list = [...words];
        const st = a.status as Status | undefined;
        if (st === "hard") list = list.filter((w) => w.mistakes > 0);
        else if (st) list = list.filter((w) => (st === "due" ? isDue(w, now) : statusOf(w, now) === st));
        if (a.category) list = list.filter((w) => w.category.some((c) => c.toLowerCase() === a.category.toLowerCase()));
        if (a.article) list = list.filter((w) => w.article === a.article.toLowerCase());
        const sort = (a.sort || "").toLowerCase();
        if (sort === "mistakes" || st === "hard") list.sort((x, y) => y.mistakes - x.mistakes);
        else if (sort === "newest") list.sort((x, y) => y.createdAt.localeCompare(x.createdAt));
        else if (sort === "oldest") list.sort((x, y) => x.createdAt.localeCompare(y.createdAt));
        else if (sort === "progress") list.sort((x, y) => learnPercent(x) - learnPercent(y));
        const limit = Math.min(60, Math.max(1, Number(a.limit) || 30));
        const desc = Object.entries(a).map(([k, v]) => `${k}=${v}`).join("; ") || "all";
        return `LIST (${desc}): ${list.length} words${list.length > limit ? `, first ${limit}` : ""}\n${list.slice(0, limit).map(detail).join("\n")}`;
      }
      const days = Array.from({ length: 7 }, (_, i) => localDay(addDays(new Date(), -6 + i)));
      const by = new Map(stats.map((s) => [s.date, s.reviewCount + s.practiceCount]));
      const total = stats.reduce((n, s) => n + s.reviewCount + s.practiceCount, 0);
      return `STATS: ${words.length} words, ${words.filter(isLearned).length} learned, ${words.filter((w) => isDue(w, now)).length} due now. ` +
        `Streak ${streak(stats)} days (best ${bestStreak(stats)}). Answers in total: ${total}. ` +
        `Last 7 days: ${days.map((d) => `${d.slice(5)} ${by.get(d) ?? 0}`).join(", ")}. Categories: ${catCounts(words)}.`;
    })
    .join("\n\n");
}

/* ------------------------------------------------------------------ actions */

function field(body: string, name: string) {
  const m = body.match(new RegExp(`^\\s*${name}\\s*:\\s*(.*)$`, "im"));
  return m ? m[1].trim() : "";
}

function findWord(words: Word[], ref: string) {
  const r = ref.trim().toLowerCase();
  const bare = r.replace(/^(der|die|das)\s+/, "");
  return (
    words.find((w) => fullWord(w).toLowerCase() === r) ??
    words.find((w) => w.word.toLowerCase() === bare) ??
    null
  );
}

function parseEdits(raw: string, words: Word[]): EditAction[] {
  const out: EditAction[] = [];
  for (const m of raw.matchAll(/<<<\s*EDIT_WORD([\s\S]*?)>>>/gi)) {
    const body = m[1];
    const w = findWord(words, field(body, "word"));
    if (!w || out.some((e) => e.id === w.id)) continue;
    const patch: WordInput = {};
    const changes: EditAction["changes"] = [];
    const art = field(body, "article").toLowerCase();
    if (["der", "die", "das", "none"].includes(art) && art !== w.article) {
      patch.article = art as Article;
      changes.push({ field: "article", from: w.article, to: art });
    }
    for (const [key, name] of [["translation", "translation"], ["sentence", "sentence"], ["grammarInfo", "grammar"]] as const) {
      const v = field(body, name);
      if (v && v !== w[key]) {
        patch[key] = v;
        changes.push({ field: key, from: w[key], to: v });
      }
    }
    const cat = field(body, "category");
    if (cat) {
      const known = new Set<string>([...CATEGORIES, ...words.flatMap((x) => x.category)]);
      const cats = cat.split(/\s*,\s*/).filter((c) => known.has(c));
      if (cats.length && cats.join(",") !== w.category.join(",")) {
        patch.category = cats;
        changes.push({ field: "category", from: w.category.join(", "), to: cats.join(", ") });
      }
    }
    if (changes.length) out.push({ id: w.id, word: w.word, article: w.article, patch, changes });
    if (out.length >= MAX_EDITS) break;
  }
  return out;
}

function parseOpen(raw: string, words: Word[]): OpenAction | null {
  const m = raw.match(/<<<\s*OPEN([\s\S]*?)>>>/i);
  if (!m) return null;
  const body = m[1];
  const target = (field(body, "target") || body.trim().split(/\s/)[0] || "").toLowerCase() as OpenTarget;
  if (!["review", "practice", "words", "stats", "story"].includes(target)) return null;
  const act: OpenAction = { target };
  const mode = field(body, "mode").toLowerCase();
  if (target === "practice" && (PRACTICE_MODES as readonly string[]).includes(mode)) act.mode = mode as PracticeMode;
  const list = field(body, "words");
  if (list && (target === "practice" || target === "review")) {
    const ids = list.split(/\s*,\s*/).map((r) => findWord(words, r)?.id).filter((x): x is string => !!x);
    if (ids.length) act.ids = [...new Set(ids)];
  }
  if (target === "words") {
    const f: OpenAction["filter"] = {};
    const st = field(body, "status").toLowerCase();
    if (["new", "learning", "learned", "due", "hard"].includes(st)) f.status = st as Status;
    const cat = field(body, "category");
    if (cat && words.some((w) => w.category.includes(cat))) f.cat = cat;
    const art = field(body, "article").toLowerCase();
    if (["der", "die", "das", "none"].includes(art)) f.article = art as Article;
    if (Object.keys(f).length) act.filter = f;
  }
  return act;
}

/** Splits a final reply into the text to show and the actions to offer. */
export function readReply(raw: string, words: Word[]): { text: string; actions: Actions } {
  const adds: AddWordAction[] = [];
  for (const m of raw.matchAll(/<<<ADD_WORD[\s\S]*?>>>/gi)) {
    const a = parseAssistantReply(m[0]).action;
    if (a && !adds.some((x) => x.word.toLowerCase() === a.word.toLowerCase())) adds.push(a);
  }
  const actions: Actions = { adds: adds.slice(0, 15), edits: parseEdits(raw, words), open: parseOpen(raw, words) };
  const text = raw.replace(/<<<[\s\S]*?>>>/g, "").replace(/\n{3,}/g, "\n\n").trim();
  return { text, actions };
}

export const hasActions = (a: Actions | undefined | null) => !!a && (a.adds.length > 0 || a.edits.length > 0 || !!a.open);

/** The part of the system prompt that teaches the blocks. */
export function toolsPrompt(words: Word[]) {
  const big = words.length > FULL_LIST_MAX;
  return `
LOOKING THINGS UP IN THE APP (write the block alone; the app answers with the data and you continue):
<<<FIND: Haus>>>  search the user's words (typos are fine)
<<<LIST: status=hard; category=Fiiller; article=der; sort=mistakes; limit=30>>>  status: new, learning, learned, due, hard · sort: mistakes, newest, oldest, progress · every part is optional
<<<STATS>>>  progress, streak and the last 7 days
${big ? "The list is NOT in this prompt: look words up before you say anything about the user's words." : "The whole list is in this prompt; only use FIND/LIST when you need details (sentences, grammar, progress)."}
Never invent words the user has; never pretend you looked something up.

DOING THINGS IN THE APP (the user sees a card and confirms; write one short sentence before the blocks):
Change a word the user has (only the fields that change):
<<<EDIT_WORD
word: der Tisch
translation: …
sentence: …
grammar: …
article: der/die/das/none
category: one or more of the categories, comma separated
>>>
Use one EDIT_WORD block per word (up to ${MAX_EDITS}). Only when the user asks to change, fix or complete words, or agrees to your suggestion.

Open a screen (only when the user wants to study, practise or see something):
<<<OPEN
target: review | practice | words | stats | story
mode: classic | time_attack | quiz | match | ai_practice   (practice only)
words: Haus, Tisch, gehen   (practice/review on just these words; optional)
status: hard | due | new | learning | learned   (words screen filter; optional)
category: Fiiller   (words screen filter; optional)
>>>
At most one OPEN block. Several ADD_WORD blocks are allowed (up to 15) when the user asks for several words.
Never delete words; tell the user to do that in the Words screen.`;
}
