/* WortSchatz's guided tour: the chapters and steps, and how the engine reaches the app.
 * Texts are under `tour.` in the dictionaries; every step lights up an element marked
 * with data-tour="…" (stable names, independent of styling). */
import { app, go, openSettings, setPrefs, toast } from "../store.svelte";
import { platform } from "../platform";
import { t, LANGS, i18n, type Lang } from "../i18n/index.svelte";
import {
  closeTour, initTour, maybeWelcome, redrawTour, resumeTour, shown, sleep, startTour, tourInfo, until,
  type TourConfig, type TourHostBase, type TourState, type TourStep,
} from "./engine";

export { closeTour, maybeWelcome, redrawTour, resumeTour, startTour, tourInfo };

/** Raise when the steps change in a way people who finished should hear about (new chapters do this by themselves). */
export const TOUR_VERSION = 1;

export const CHAPTERS = ["basics", "today", "review", "words", "practice", "ai", "stats", "settings"] as const;
export type ChapterId = (typeof CHAPTERS)[number];

/** Reactive copy of the tour's status, for the settings page and the "new" dot. */
export const tourUi = $state({ rev: 0, newCount: 0 });

const q = (s: string) => document.querySelector<HTMLElement>(s);
const sel = (name: string) => `[data-tour="${name}"]`;

async function page(route: Parameters<typeof go>[0], ready: string) {
  if (app.route !== route) go(route);
  await until(() => !!q(ready), 2500);
  await sleep(220); // the page's own fade-in
}
async function settingsTab(tab: Parameters<typeof openSettings>[0]) {
  if (app.route !== "settings" || app.settingsTab !== tab) openSettings(tab);
  await until(() => !!q(`[data-set-tab="${tab}"]`), 2500);
  await sleep(180);
}
/** the sidebar was folded in and the tour opened it: it is folded in again afterwards */
let foldBack = false;
async function ensureSidebar() {
  if (app.prefs.sidebarCollapsed) {
    foldBack = true;
    setPrefs({ sidebarCollapsed: false });
    await sleep(240);
  }
}
function restoreSidebar() {
  if (foldBack) {
    foldBack = false;
    setPrefs({ sidebarCollapsed: true });
  }
}
/** nothing to review right now: the review steps about the card are left out */
const noCard = () => app.due.length === 0;
const noWords = () => app.words.length === 0;
const reviewPage = () => page("review", ".review");
const hasCard = () => shown(q(sel("card")));

type Host = TourHostBase;

export const STEPS: TourStep<Host>[] = [
  // 1 · the basic layout
  { id: "nav", ch: "basics", target: [sel("nav")], place: "right", prepare: async () => { await ensureSidebar(); await page("today", ".page"); } },
  { id: "add", ch: "basics", target: [sel("add")], place: "right", prepare: () => ensureSidebar() },
  { id: "search", ch: "basics", target: [sel("search")], place: "bottom" },
  { id: "goal", ch: "basics", target: [sel("goal")], place: "right", prepare: () => ensureSidebar() },
  // 2 · today
  { id: "todayHero", ch: "today", target: [sel("today-hero"), sel("today-empty")], place: "bottom", prepare: () => { restoreSidebar(); return page("today", ".page"); } },
  { id: "todayQuick", ch: "today", skip: noWords, target: [sel("today-quick")], place: "top", prepare: () => page("today", ".page") },
  { id: "todayWeek", ch: "today", skip: noWords, target: [sel("today-week")], place: "top", prepare: () => page("today", ".page") },
  // 3 · review
  {
    id: "card",
    ch: "review",
    target: [sel("card"), sel("review-empty"), sel("review-finish")],
    place: "right",
    prepare: reviewPage,
    variant: () => (hasCard() || !noCard() ? undefined : "empty"),
    tryIt: { check: () => !!q(".flash.flipped"), when: hasCard },
  },
  {
    id: "grades",
    ch: "review",
    skip: noCard,
    target: [sel("grades"), sel("review-empty"), sel("review-finish")],
    place: "top",
    prepare: async () => {
      await reviewPage();
      if (hasCard() && !q(".flash.flipped")) {
        q(sel("card"))?.click();
        await until(() => !!q(".grades.open"), 1200);
      }
    },
  },
  {
    id: "queue",
    ch: "review",
    skip: noCard,
    target: [sel("queue"), sel("review-top")],
    place: "left",
    prepare: async () => {
      await reviewPage();
      if (!q(sel("queue")) && hasCard()) q(sel("queue-toggle"))?.click();
    },
  },
  { id: "reviewTools", ch: "review", skip: noCard, target: [sel("review-top")], place: "bottom", prepare: reviewPage },
  // 4 · the word list
  { id: "wordsTable", ch: "words", variant: () => (noWords() ? "empty" : undefined), target: [sel("words-table")], place: "inside", prepare: () => page("words", ".words") },
  { id: "wordsFilter", ch: "words", target: [sel("words-toolbar")], place: "bottom", prepare: () => page("words", ".words") },
  { id: "wordsIo", ch: "words", target: [sel("words-io")], place: "bottom", prepare: () => page("words", ".words") },
  // 5 · practice
  { id: "games", ch: "practice", target: [sel("modes-games")], place: "bottom", prepare: () => page("practice", sel("modes-games")) },
  { id: "aiPractice", ch: "practice", target: [sel("modes-ai")], place: "top", prepare: () => page("practice", sel("modes-ai")) },
  // 6 · AI (needs a free key and the internet)
  { id: "story", ch: "ai", target: [sel("story-side")], place: "right", prepare: () => page("story", sel("story-side")) },
  {
    id: "assistant",
    ch: "ai",
    target: [sel("assistant")],
    follow: [sel("assistant-panel")],
    place: "bottom",
    prepare: async () => {
      app.assistantOpen = false;
      await page("today", ".page");
    },
    // stays open to look around in; "Next" closes it
    tryIt: { check: () => !!q(sel("assistant-panel")), advance: false },
    leave: () => (app.assistantOpen = false),
  },
  { id: "aiKeys", ch: "ai", target: [sel("settings-content")], mark: '[data-set-tab="ai"]', place: "inside", prepare: () => settingsTab("ai") },
  // 7 · statistics
  { id: "statsStrip", ch: "stats", target: [sel("stats-strip")], place: "bottom", prepare: () => page("stats", sel("stats-strip")) },
  { id: "heatmap", ch: "stats", target: [sel("stats-heat")], place: "top", prepare: () => page("stats", sel("stats-strip")) },
  // 8 · settings and safety
  { id: "reminders", ch: "settings", skip: () => platform.web, target: [sel("settings-content")], mark: '[data-set-tab="reminders"]', place: "inside", prepare: () => settingsTab("reminders") },
  { id: "data", ch: "settings", target: [sel("settings-content")], mark: '[data-set-tab="data"]', place: "inside", prepare: () => settingsTab("data") },
  { id: "theme", ch: "settings", target: [sel("theme")], place: "bottom" },
  { id: "statusbar", ch: "settings", target: [sel("statusbar")], place: "top" },
];

const svg = (body: string) =>
  `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ICONS = {
  welcome: svg('<path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z"/><path d="M22 10v6"/><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/>'),
  done: svg('<path d="M20 6 9 17l-5-5"/>'),
  pointer: svg('<path d="M4.037 4.688a.495.495 0 0 1 .651-.651l16 6.5a.5.5 0 0 1-.063.947l-6.124 1.58a2 2 0 0 0-1.438 1.435l-1.579 6.126a.5.5 0 0 1-.947.063z"/>'),
  close: svg('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
};

export const TOUR_CONFIG: TourConfig<Host> = {
  version: TOUR_VERSION,
  chapters: CHAPTERS,
  steps: STEPS,
  t: (k, p) => t(k, p),
  langs: LANGS.map((l) => ({ code: l.id, name: l.name })),
  getLang: () => i18n.lang,
  setLang: (code) => setPrefs({ lang: code as Lang }),
  modalSelector: ".backdrop",
  escOwners: `.sel-menu, ${sel("assistant-panel")}`,
  onClose: restoreSidebar,
  icons: ICONS,
};

function refresh() {
  tourUi.newCount = tourInfo().newCount;
  tourUi.rev++;
}

/** Called once the preferences are loaded. */
export function setupTour(): void {
  initTour(
    TOUR_CONFIG,
    {
      save: (s: TourState) => {
        setPrefs({ tour: s });
        refresh();
      },
      toast: (msg) => toast(msg, "info"),
    },
    app.prefs.tour,
  );
  refresh();
}
