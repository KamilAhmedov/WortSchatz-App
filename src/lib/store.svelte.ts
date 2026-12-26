/**
 * The app's single source of truth. Words live in a raw (non-proxied) array that
 * is replaced on every change: cheap for thousands of words and every $derived
 * below recomputes exactly once per change.
 */
import { api, inTauri, win } from "./api";
import { i18n, t, detectLang, type Lang } from "./i18n/index.svelte";
import { isDue, isLearned, isNew } from "./srs";
import { fullWord, localDay, streak, todayStat } from "./util";
import type { AppInfo, DailyStat, Highscore, KeyState, Prefs, Word, WordInput } from "./types";

export type Route = "today" | "review" | "words" | "practice" | "story" | "stats" | "settings";
export type SettingsTab = "general" | "study" | "ai" | "voice" | "reminders" | "data" | "sync" | "account" | "about";

export interface Toast {
  id: number;
  kind: "ok" | "info" | "warn" | "bad";
  text: string;
  action?: { label: string; run: () => void };
  ms: number;
}

export interface ConfirmReq {
  title: string;
  text?: string;
  ok?: string;
  danger?: boolean;
  typeToConfirm?: string;
  resolve: (v: boolean) => void;
}

export const DEFAULT_PREFS: Required<Pick<Prefs,
  "theme" | "sidebarCollapsed" | "reducedMotion" | "fontScale" | "autoBackup" | "backupKeep" | "dailyGoal" |
  "reviewFront" | "autoSpeak" | "voice" | "speechRate" | "listDensity">> = {
  theme: "dark",
  sidebarCollapsed: false,
  reducedMotion: false,
  fontScale: 1,
  autoBackup: true,
  backupKeep: 14,
  dailyGoal: 30,
  reviewFront: "german",
  autoSpeak: false,
  voice: "auto",
  speechRate: 0.9,
  listDensity: "compact",
};

class AppState {
  ready = $state(false);
  words = $state.raw<Word[]>([]);
  stats = $state.raw<DailyStat[]>([]);
  highscores = $state.raw<Highscore[]>([]);
  prefs = $state<Prefs>({});
  keys = $state.raw<KeyState[]>([]);
  info = $state.raw<AppInfo | null>(null);
  /** Last usage counters a service sent, per "service:model" (Groq: x-ratelimit-*). */
  /** A filter another page asks the Words page to open with (e.g. a click on a statistic). */
  wordsFilter = $state<{ article?: "der" | "die" | "das" | "none"; cat?: string; status?: "new" | "learning" | "learned" | "due" | "hard" } | null>(null);
  aiLimits = $state.raw<Record<string, { limits: Record<string, string>; at: number }>>({});
  online = $state(true);
  checkingNet = $state(false);
  now = $state(Date.now());

  route = $state<Route>("today");
  settingsTab = $state<SettingsTab>("general");
  assistantOpen = $state(false);
  /** a word the assistant was opened for ("Ask the assistant"): its id, shown as a chip with ready questions */
  assistantWord = $state<string | null>(null);
  paletteOpen = $state(false);
  editor = $state<{ open: boolean; word: Word | null; draft: WordInput | null }>({ open: false, word: null, draft: null });
  importOpen = $state(false);
  exportReq = $state<{ open: boolean; ids: string[] | null; filteredIds: string[] | null }>({ open: false, ids: null, filteredIds: null });
  welcomeOpen = $state(false);
  confirmReq = $state<ConfirmReq | null>(null);
  toasts = $state<Toast[]>([]);
  /** Words a screen asks the review / practice screens to focus on. */
  practiceFocus = $state.raw<string[] | null>(null);
  /** the next review session has only these words (then forgotten) */
  reviewFocus: string[] | null = null;
  wordsFocus = $state<string | null>(null);
  /** bumped to rebuild the current page, e.g. when the assistant opens Words with new filters */
  navKey = $state(0);

  due = $derived(this.words.filter((w) => isDue(w, this.now)));
  learnedCount = $derived(this.words.filter(isLearned).length);
  newCount = $derived(this.words.filter(isNew).length);
  // both read the clock too, so they move on to the new day at midnight while the app is open
  streak = $derived((void this.now, streak(this.stats)));
  today = $derived((void this.now, todayStat(this.stats)));
  todayAnswers = $derived(this.today.reviewCount + this.today.practiceCount);
  goal = $derived(Math.max(5, Number(this.prefs.dailyGoal) || DEFAULT_PREFS.dailyGoal));
  categories = $derived.by(() => {
    const s = new Set<string>();
    for (const w of this.words) for (const c of w.category) s.add(c);
    return [...s].sort((a, b) => a.localeCompare(b, "tr"));
  });
  hasAiKey = $derived(this.keys.some((k) => (k.service === "gemini" || k.service === "groq") && k.set));

  pref<K extends keyof typeof DEFAULT_PREFS>(k: K): (typeof DEFAULT_PREFS)[K] {
    return (this.prefs[k] ?? DEFAULT_PREFS[k]) as (typeof DEFAULT_PREFS)[K];
  }
}

export const app = new AppState();

/* ---------------------------------------------------------------- toasts */

let toastSeq = 0;
export function toast(text: string, kind: Toast["kind"] = "ok", opts: { action?: Toast["action"]; ms?: number } = {}) {
  const id = ++toastSeq;
  const ms = opts.ms ?? (kind === "bad" ? 6500 : opts.action ? 6000 : 3200);
  app.toasts = [...app.toasts.slice(-3), { id, kind, text, action: opts.action, ms }];
  setTimeout(() => dismissToast(id), ms);
  return id;
}
export function dismissToast(id: number) {
  app.toasts = app.toasts.filter((x) => x.id !== id);
}
export function errText(e: unknown) {
  const m = e instanceof Error ? e.message : String(e ?? "");
  return m.replace(/^Error:\s*/, "");
}
export function toastError(e: unknown) {
  toast(t("common.error", { e: errText(e) }), "bad");
}

/** Copies a text; when the system refuses it says so instead of claiming it was copied. */
export async function copyText(text: string, say = true): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    if (say) toast(t("common.copied"), "info");
    return true;
  } catch (e) {
    toastError(e);
    return false;
  }
}

export function confirmDialog(req: Omit<ConfirmReq, "resolve">): Promise<boolean> {
  return new Promise((resolve) => {
    app.confirmReq = { ...req, resolve };
  });
}

/* ---------------------------------------------------------------- appearance */

const media = typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: light)") : null;

export function effectiveTheme(): "dark" | "light" {
  const th = app.pref("theme");
  if (th === "system") return media?.matches ? "light" : "dark";
  return th;
}

export function applyAppearance() {
  const root = document.documentElement;
  const theme = effectiveTheme();
  root.dataset.theme = theme;
  try {
    localStorage.setItem("ws-theme", JSON.stringify(theme));
  } catch {
    /* storage off: only the first frame may flash */
  }
  root.classList.toggle("no-motion", !!app.prefs.reducedMotion);
  const scale = Number(app.prefs.fontScale) || 1;
  (document.body.style as CSSStyleDeclaration & { zoom: string }).zoom = scale === 1 ? "" : String(scale);
  win().then((w) => w?.setTheme?.(theme).catch(() => {}));
}
media?.addEventListener("change", () => app.pref("theme") === "system" && applyAppearance());

/* ---------------------------------------------------------------- prefs */

export async function setPrefs(patch: Partial<Prefs>) {
  app.prefs = { ...app.prefs, ...patch };
  if (patch.lang) i18n.lang = patch.lang;
  if ("theme" in patch || "reducedMotion" in patch || "fontScale" in patch) applyAppearance();
  try {
    await api.prefsWrite(patch);
  } catch (e) {
    toastError(e);
  }
}

export function toggleTheme() {
  setPrefs({ theme: effectiveTheme() === "dark" ? "light" : "dark" });
}

/* ---------------------------------------------------------------- data */

export async function reloadWords() {
  app.words = await api.wordsAll();
}
export async function reloadStats() {
  const [s, h] = await Promise.all([api.statsDaily(), api.highscores()]);
  app.stats = s;
  app.highscores = h;
}
export async function reloadKeys() {
  app.keys = await api.aiKeys();
}
export async function reloadInfo() {
  app.info = await api.appInfo();
}
/** After a restore: the settings came back with the backup. */
export async function reloadPrefs() {
  const prefs = await api.prefsRead();
  app.prefs = prefs;
  i18n.lang = (prefs.lang as Lang) || detectLang();
  applyAppearance();
}

export async function reloadAll() {
  await Promise.all([reloadWords(), reloadStats(), reloadInfo()]);
}

function replaceWords(updated: Word[]) {
  const m = new Map(updated.map((w) => [w.id, w]));
  app.words = app.words.map((w) => m.get(w.id) ?? w);
}

export async function addWord(input: WordInput) {
  const w = await api.wordAdd(input);
  app.words = [w, ...app.words];
  bumpLocal({ newWords: 1 });
  return w;
}
export async function updateWord(id: string, patch: WordInput) {
  const w = await api.wordUpdate(id, patch);
  replaceWords([w]);
  return w;
}
export async function updateWords(ids: string[], patch: WordInput) {
  const ws = await api.wordsUpdate(ids, patch);
  replaceWords(ws);
  return ws;
}
export async function deleteWords(ids: string[]) {
  const n = await api.wordsDelete(ids);
  const s = new Set(ids);
  app.words = app.words.filter((w) => !s.has(w.id));
  // the database knows which of them counted as added today (imports never did)
  await reloadStats().catch(() => {});
  return n;
}
/**
 * Words just added from the assistant: one toast for all of them, with "Undo" that deletes them again
 * (a wrong click on "Add all" costs nothing). onUndo lets the card show its buttons again.
 */
export function addedToast(words: Word[], onUndo?: () => void) {
  if (!words.length) return;
  const ids = words.map((w) => w.id);
  let used = false;
  const text = words.length === 1 ? t("as.added", { w: fullWord(words[0]) }) : t("as.addedN", { n: words.length });
  toast(text, "ok", {
    ms: 8000,
    action: {
      label: t("common.undo"),
      run: async () => {
        if (used) return;
        used = true;
        const still = ids.filter((id) => app.words.some((w) => w.id === id));
        try {
          if (still.length) await deleteWords(still);
          onUndo?.();
          toast(t("as.undone", { n: still.length }));
        } catch (e) {
          used = false; // the button can be pressed again
          toastError(e);
        }
      },
    },
  });
}
/** Takes a review back: the word as it was, and one answer fewer on the day it was given. */
export async function undoReview(before: Word, day: string) {
  const w = await api.wordReviewUndo(before.id, {
    repetition: before.repetition, interval: before.interval, easeFactor: before.easeFactor, nextReview: before.nextReview,
    mistakes: before.mistakes, reviews: before.reviews, lapses: before.lapses, lastReview: before.lastReview, difficultyLevel: before.difficultyLevel,
  }, day);
  replaceWords([w]);
  await reloadStats().catch(() => {});
  return w;
}
export async function reviewWord(id: string, patch: WordInput, failed: boolean) {
  const w = await api.wordReview(id, patch, failed);
  replaceWords([w]);
  bumpLocal({ reviewCount: 1 });
  return w;
}
/** Practice answers: mistakes −1 on a right answer, +1 on a wrong one; practice count +1. */
export async function practiceAnswer(id: string, correct: boolean) {
  const m = await api.wordBumpMistakes(id, correct ? -1 : 1);
  app.words = app.words.map((w) => (w.id === id ? { ...w, mistakes: m } : w));
  bumpLocal({ practiceCount: 1 });
  api.statsBump(0, 1).catch(() => {});
}

/** Keep today's numbers live without a round trip (the database already counted them). */
function bumpLocal(d: Partial<Pick<DailyStat, "reviewCount" | "practiceCount" | "newWords">>) {
  // the clock, not app.today: right after midnight that may still name yesterday
  const day = localDay();
  const found = app.stats.some((s) => s.date === day);
  const base = found ? app.stats : [...app.stats, { date: day, reviewCount: 0, practiceCount: 0, newWords: 0 }];
  app.stats = base.map((s) =>
    s.date === day
      ? {
          ...s,
          reviewCount: s.reviewCount + (d.reviewCount ?? 0),
          practiceCount: s.practiceCount + (d.practiceCount ?? 0),
          newWords: Math.max(0, s.newWords + (d.newWords ?? 0)),
        }
      : s,
  );
}

export async function saveHighscore(mode: string, score: number, combo: number) {
  const improved = await api.highscoreSave(mode, score, combo);
  app.highscores = await api.highscores();
  return improved;
}

/* ---------------------------------------------------------------- navigation */

export function go(r: Route) {
  app.route = r;
}
export function openSettings(tab: SettingsTab = "general") {
  app.settingsTab = tab;
  app.route = "settings";
}
export function openEditor(word: Word | null = null, draft: WordInput | null = null) {
  app.editor = { open: true, word, draft };
}
/** Opens the assistant about one word, with ready questions for it. */
export function askAssistant(w: Word) {
  app.assistantWord = w.id;
  app.assistantOpen = true;
}
export function closeEditor() {
  app.editor = { open: false, word: null, draft: null };
}
export function openExport(ids: string[] | null = null, filteredIds: string[] | null = null) {
  app.exportReq = { open: true, ids, filteredIds };
}

/* ---------------------------------------------------------------- connection */

let netTimer: ReturnType<typeof setInterval> | undefined;

export async function checkNet(announce = true) {
  app.checkingNet = true;
  let ok: boolean;
  try {
    ok = inTauri ? await api.netOnline() : navigator.onLine;
  } catch {
    ok = false;
  }
  app.checkingNet = false;
  if (ok !== app.online) {
    app.online = ok;
    if (announce) toast(ok ? t("off.back") : t("off.lost"), ok ? "ok" : "warn", { ms: 4200 });
  }
  return ok;
}

function startNetWatch() {
  window.addEventListener("online", () => checkNet());
  window.addEventListener("offline", () => checkNet());
  clearInterval(netTimer);
  // a TCP connect every 25 s while visible; nothing while minimized
  netTimer = setInterval(() => {
    if (document.visibilityState === "visible") checkNet();
  }, 25_000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      app.now = Date.now();
      checkNet();
    }
  });
}

/* ---------------------------------------------------------------- start */

export async function boot() {
  const prefs = await api.prefsRead().catch(() => ({}) as Prefs);
  app.prefs = prefs;
  i18n.lang = (prefs.lang as Lang) || detectLang();
  applyAppearance();

  await Promise.all([reloadAll().catch(toastError), reloadKeys().catch(() => {})]);
  app.ready = true;

  if (!prefs.welcomeDone) app.welcomeOpen = true;
  // a damaged database: say so (backups stop and nothing old is removed until it is fixed)
  api.dataHealth().then((p) => p && toast(t("se.d.healthBad"), "bad", { ms: 12000 })).catch(() => {});
  // the clock that decides what is "due" ticks once a minute
  setInterval(() => (app.now = Date.now()), 60_000);
  startNetWatch();
  checkNet(false);
}
