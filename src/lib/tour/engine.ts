/* ============================================================================
 * Guided tour engine (the same tour as LernKern's, made independent of the app).
 *
 * A welcome card, then chapters of short steps. Each step lights up one part of the
 * app (the rest is dimmed) and explains it in a small card placed beside it. Some
 * steps wait for the person to try the thing; "Next" always works. Progress lives in
 * the preferences file: an update never restarts the tour, new chapters only show a
 * small "new" badge in the settings.
 *
 * The app gives: the chapters and steps, a text function (keys under `tour.`), a
 * host (save, toast …) and a few selectors. Everything else happens here.
 * ============================================================================ */

export type Place = "right" | "left" | "bottom" | "top" | "inside" | "center";

export interface TourState {
  v?: number;
  /** finished or ended on purpose */
  done?: boolean;
  /** "don't show again" on the welcome card */
  dismissed?: boolean;
  /** how often the welcome card came up by itself */
  asked?: number;
  /** where a paused tour goes on */
  step?: string;
  /** chapters walked through or skipped */
  seen?: string[];
}

export interface TourHostBase {
  save(state: TourState): void;
  toast(msg: string): void;
}

export interface TourStep<H extends TourHostBase = TourHostBase> {
  /** key under tour.steps */
  id: string;
  ch: string;
  /** first selector that matches a visible element is lit up; a function may light up several (their outline) */
  target?: string[] | (() => HTMLElement | HTMLElement[] | null);
  /** menus and panels the lit part opens: while one is shown, the light covers it too */
  follow?: string[];
  /** the exact thing the text is about, ringed inside (or outside) the light: a tab, a nav button */
  mark?: string;
  place?: Place;
  prepare?: (h: H) => Promise<void> | void;
  /** re-applied while the target is missing (a panel that was closed) */
  keep?: (h: H) => void;
  /** a small task: done when check() is true, the tour goes on once settle() is true.
   *  `when` false: no task this time (nothing to try on); `advance` false: stay, so the result can be looked at */
  tryIt?: { check: () => boolean; settle?: () => boolean; when?: () => boolean; advance?: boolean };
  /** left out this time (what it shows does not exist yet, e.g. no words); "Next" and "Back" pass it by */
  skip?: () => boolean;
  /** other texts for a different situation: tour.steps.<id>.<variant>.t / .b (e.g. "empty") */
  variant?: () => string | undefined;
  /** tidy up when the step is left */
  leave?: () => void;
  /** the light moves with the mouse: the card stays where it is while it does not cover the light */
  steady?: boolean;
}

export interface TourConfig<H extends TourHostBase> {
  /** raise when the steps change in a way people who finished should hear about */
  version: number;
  chapters: readonly string[];
  steps: TourStep<H>[];
  /** texts: tour.welcomeTitle, tour.steps.<id>.t … */
  t: (key: string, params?: Record<string, string | number>) => string;
  /** language picker on the welcome card */
  langs?: { code: string; name: string }[];
  getLang?: () => string;
  setLang?: (code: string) => void;
  /** windows that sit over everything (a dialog): the tour steps aside meanwhile */
  modalSelector?: string;
  /** open menus Esc should close first, before it pauses the tour */
  escOwners?: string;
  /** parts that use the arrow keys and Enter themselves */
  keyOwners?: string;
  /** the tour closed (paused, ended, finished): undo what the steps changed for it, e.g. a panel opened */
  onClose?: () => void;
  icons: { welcome: string; done: string; pointer: string; close: string };
}

/* ---------- DOM helpers ---------- */
const $ = (s: string) => document.querySelector<HTMLElement>(s);
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export function shown(el: Element | null): el is HTMLElement {
  if (!el || !(el as HTMLElement).isConnected) return false;
  const r = el.getBoundingClientRect();
  return r.width > 2 && r.height > 2 && getComputedStyle(el).visibility !== "hidden";
}
export async function until(fn: () => boolean, ms = 1500): Promise<boolean> {
  const t0 = performance.now();
  while (!fn()) {
    if (performance.now() - t0 > ms) return false;
    await sleep(40);
  }
  return true;
}
/** Scrolls a part that sits outside the window (further down a list, say) into view. */
function reveal(el: HTMLElement | null, again = true) {
  if (!el) return;
  const r = el.getBoundingClientRect();
  if (r.height > window.innerHeight * 0.8) return; // a whole panel: nothing to scroll
  let top = 0, left = 0, bottom = window.innerHeight, right = window.innerWidth;
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (/(auto|scroll|hidden)/.test(cs.overflowY + cs.overflowX)) {
      const pr = p.getBoundingClientRect();
      top = Math.max(top, pr.top);
      left = Math.max(left, pr.left);
      bottom = Math.min(bottom, pr.bottom);
      right = Math.min(right, pr.right);
    }
  }
  if (r.top < top || r.bottom > bottom || r.left < left || r.right > right) {
    el.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
  }
  // a panel that is still opening moves its parts: look once more when it has settled
  if (again) setTimeout(() => target?.includes(el) && reveal(el, false), 450);
}

/* ---------- state ---------- */
let cfg: TourConfig<TourHostBase> | null = null;
let host: TourHostBase | null = null;
let state: TourState = {};
let root: HTMLElement | null = null;
let mode: "off" | "welcome" | "step" | "finish" = "off";
let index = 0;
/** the lit parts of the step (their outline is lit) */
let target: HTMLElement[] | null = null;
let raf = 0;
/** backup clock: animation frames stop when the window is hidden or not painted */
let backup = 0;
let lastTick = 0;
let tryDone = false;
let settleAt = 0;
let lastKeep = 0;
/** the step the card was last placed for (a steady step keeps it there) */
let cardFor = -1;
let preparing = false;
/** the step's part was on screen in this step (so it missing now means the person went elsewhere) */
let hadTarget = false;
let lostSince = 0;
let lost = false;

const steps = () => cfg?.steps ?? [];
const skipped = (s: TourStep | undefined) => {
  try {
    return !!s?.skip?.();
  } catch {
    return false;
  }
};
/** the steps shown this time, for the counter and the dots */
const live = () => steps().filter((s) => !skipped(s));
/** from `i` in direction `d`, the first step that is not left out (-1 if none) */
function nextLive(i: number, d: 1 | -1) {
  for (let j = i; j >= 0 && j < steps().length; j += d) if (!skipped(steps()[j])) return j;
  return -1;
}
function activeTry(step: TourStep | undefined) {
  const t = step?.tryIt;
  if (!t) return undefined;
  try {
    return t.when && !t.when() ? undefined : t;
  } catch {
    return t;
  }
}
function textKey(step: TourStep, part: "t" | "b") {
  const v = step.variant?.();
  if (v) {
    const k = `tour.steps.${step.id}.${v}.${part}`;
    if (tt(k) !== k) return k;
  }
  return `tour.steps.${step.id}.${part}`;
}
const chapters = () => cfg?.chapters ?? [];
const tt = (key: string, params?: Record<string, string | number>) => cfg?.t(key, params) ?? key;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** `Ctrl+K` in a text becomes a key cap */
const fmt = (s: string) => esc(s).replace(/`([^`]+)`/g, "<kbd>$1</kbd>");
const chapterName = (ch: string) => tt(`tour.ch.${ch}`);

function persist() {
  state.v = cfg?.version;
  host?.save({ ...state, seen: [...(state.seen || [])] });
}
function markSeen(ch: string) {
  const s = new Set(state.seen || []);
  s.add(ch);
  state.seen = chapters().filter((c) => s.has(c));
}

/* ---------- public ---------- */
export function initTour<H extends TourHostBase>(config: TourConfig<H>, h: H, saved: unknown): void {
  cfg = config as unknown as TourConfig<TourHostBase>;
  host = h;
  state = saved && typeof saved === "object" ? { ...(saved as TourState) } : {};
  if (Array.isArray(state.seen)) state.seen = state.seen.filter((c) => typeof c === "string" && chapters().includes(c));
  else state.seen = undefined;
  // a paused step that no longer exists (renamed in an update): start that tour over later
  if (state.step && !steps().some((s) => s.id === state.step)) state.step = undefined;
  // the steps changed in a way that matters: those who finished get the badge, nobody gets a restart
  if (state.done && (state.v ?? 0) < config.version) state.seen = [];
}

/** Status for the settings */
export function tourInfo() {
  const seen = new Set(state.seen || []);
  const at = state.step ? steps().findIndex((s) => s.id === state.step) : -1;
  return {
    active: mode !== "off",
    done: !!state.done,
    /** stopped part-way (also when a chapter is watched again after the tour was finished) */
    paused: mode === "off" && at >= 0,
    index: at + 1,
    total: steps().length,
    /** chapters added by an update after the tour was finished */
    newCount: state.done ? chapters().filter((c) => !seen.has(c)).length : 0,
    chapters: chapters().map((id) => ({ id, name: chapterName(id), seen: seen.has(id) })),
  };
}

/** On start-up: the welcome card for someone who has not met the tour yet (at most twice). */
export function maybeWelcome(): void {
  if (!host || mode !== "off" || state.done || state.dismissed || state.step || (state.asked || 0) >= 2) return;
  state.asked = (state.asked || 0) + 1;
  persist();
  open("welcome");
}

export function startTour(chapter?: string): void {
  if (!host) return;
  const i = chapter ? steps().findIndex((s) => s.ch === chapter) : 0;
  const j = nextLive(Math.max(0, i), 1);
  index = j < 0 ? Math.max(0, i) : j;
  open("step");
}

export function resumeTour(): void {
  const i = state.step ? steps().findIndex((s) => s.id === state.step) : -1;
  if (i < 0) return startTour();
  const j = nextLive(i, 1);
  index = j < 0 ? i : j;
  open("step");
}

/** Closes the tour without changing its saved progress. */
export function closeTour(): void {
  if (mode !== "off" || root) close();
}

/** The language changed: draw the card again in it. */
export function redrawTour(): void {
  if (root && mode !== "off") {
    draw();
    place();
  }
}

/* ---------- overlay ---------- */
function open(m: "welcome" | "step" | "finish") {
  if (!root) {
    root = document.createElement("div");
    root.className = "tour-root";
    root.innerHTML = `<div class="tour-hole" hidden></div><div class="tour-mark" hidden></div><div class="tour-card" role="dialog" aria-modal="false"></div>`;
    document.body.appendChild(root);
    root.addEventListener("click", onClick);
    window.addEventListener("keydown", onKey, true);
  }
  mode = m;
  root.dataset.mode = m;
  if (m === "step") void enterStep();
  else {
    target = null;
    draw();
  }
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(tick);
  window.clearInterval(backup);
  backup = window.setInterval(() => tick(performance.now(), true), 250);
}

function close() {
  const was = mode;
  mode = "off";
  if (was === "step" || was === "finish") {
    try {
      cfg?.onClose?.();
    } catch {
      /* ignore */
    }
  }
  cancelAnimationFrame(raf);
  window.clearInterval(backup);
  window.removeEventListener("keydown", onKey, true);
  root?.remove();
  root = null;
  target = null;
}

async function enterStep() {
  const step = steps()[index];
  if (!step || !host) return;
  preparing = true;
  hadTarget = false;
  lost = false;
  lostSince = 0;
  tryDone = false;
  settleAt = 0;
  target = null;
  state.step = step.id;
  persist();
  draw();
  try {
    await step.prepare?.(host);
  } catch {
    /* a missing part never stops the tour */
  }
  if (steps()[index] !== step || mode !== "step") return;
  await until(() => mode !== "step" || !!findTarget(step), 1200);
  if (steps()[index] !== step || mode !== "step") return;
  preparing = false;
  target = findTarget(step);
  if (target) hadTarget = true;
  reveal(target?.[0] ?? null);
  draw();
  place();
}

function findTarget(step: TourStep): HTMLElement[] | null {
  if (!step.target) return null;
  if (typeof step.target === "function") {
    const got = step.target();
    const list = (Array.isArray(got) ? got : [got]).filter(shown);
    return list.length ? list : null;
  }
  for (const sel of step.target) {
    const el = $(sel);
    if (shown(el)) return [el];
  }
  return null;
}

/** The outline of the lit parts plus any open menu or panel they opened. */
function spot(): DOMRect | null {
  if (mode !== "step" || !target) return null;
  const step = steps()[index];
  const els = [...target];
  for (const sel of step?.follow || []) {
    document.querySelectorAll<HTMLElement>(sel).forEach((el) => shown(el) && els.push(el));
  }
  let l = Infinity, tp = Infinity, rt = -Infinity, b = -Infinity;
  for (const el of els) {
    const r = el.getBoundingClientRect();
    l = Math.min(l, r.left);
    tp = Math.min(tp, r.top);
    rt = Math.max(rt, r.right);
    b = Math.max(b, r.bottom);
  }
  return Number.isFinite(l) ? new DOMRect(l, tp, rt - l, b - tp) : null;
}

const modalOpen = () => !!(cfg?.modalSelector && document.querySelector(cfg.modalSelector));

function go(to: number) {
  const from = steps()[index];
  try {
    if (mode === "step") from?.leave?.();
  } catch {
    /* ignore */
  }
  const d: 1 | -1 = to >= index ? 1 : -1;
  let dest = to >= steps().length ? -1 : nextLive(Math.max(0, to), d);
  if (dest < 0 && d === -1) dest = nextLive(index, 1); // nothing before: stay
  if (dest < 0 || to >= steps().length) {
    for (let j = index; j < steps().length; j++) markSeen(steps()[j].ch);
    return finish();
  }
  if (d === 1) for (let j = index; j < dest; j++) if (steps()[j].ch !== steps()[dest].ch) markSeen(steps()[j].ch);
  index = dest;
  void enterStep();
}

function skipChapter() {
  const ch = steps()[index]?.ch;
  if (!ch) return;
  try {
    steps()[index]?.leave?.();
  } catch {
    /* ignore */
  }
  markSeen(ch);
  const nextIdx = steps().findIndex((s, i) => i > index && s.ch !== ch && !skipped(s));
  if (nextIdx < 0) finish();
  else {
    index = nextIdx;
    void enterStep();
  }
}

function pause() {
  try {
    steps()[index]?.leave?.();
  } catch {
    /* ignore */
  }
  persist();
  close();
  host?.toast(tt("tour.pausedToast"));
}

function endForGood() {
  try {
    steps()[index]?.leave?.();
  } catch {
    /* ignore */
  }
  state.done = true;
  state.step = undefined;
  chapters().forEach(markSeen);
  persist();
  close();
  host?.toast(tt("tour.endedToast"));
}

function finish() {
  state.done = true;
  state.step = undefined;
  chapters().forEach(markSeen);
  persist();
  open("finish");
}

/* ---------- drawing ---------- */
function draw() {
  if (!root || !cfg) return;
  const card = root.querySelector<HTMLElement>(".tour-card")!;
  const ic = cfg.icons;
  if (mode === "welcome") {
    const langs = cfg.langs && cfg.getLang && cfg.setLang
      ? `<div class="tour-lang"><span>${esc(tt("tour.language"))}</span><div class="tour-seg">${cfg.langs
          .map((l) => `<button type="button" data-tour-lang="${l.code}" class="${cfg!.getLang!() === l.code ? "on" : ""}" title="${esc(l.name)}">${l.code.toUpperCase()}</button>`)
          .join("")}</div></div>`
      : "";
    card.innerHTML = `
      <div class="tour-welcome-icon">${ic.welcome}</div>
      <h3 class="tour-title">${esc(tt("tour.welcomeTitle"))}</h3>
      <p class="tour-body">${fmt(tt("tour.welcomeBody"))}</p>
      <div class="tour-chips">${chapters().map((c, i) => `<span><b>${i + 1}</b>${esc(chapterName(c))}</span>`).join("")}</div>
      ${langs}
      <div class="tour-foot">
        <button type="button" class="tour-link" data-tour="dismiss">${esc(tt("tour.dontShow"))}</button>
        <span class="tour-grow"></span>
        <button type="button" class="tour-btn ghost" data-tour="later">${esc(tt("tour.later"))}</button>
        <button type="button" class="tour-btn primary" data-tour="start">${esc(tt("tour.start"))}</button>
      </div>`;
    return;
  }
  if (mode === "finish") {
    card.innerHTML = `
      <div class="tour-welcome-icon done">${ic.done}</div>
      <h3 class="tour-title">${esc(tt("tour.finishTitle"))}</h3>
      <p class="tour-body">${fmt(tt("tour.finishBody"))}</p>
      <div class="tour-foot"><span class="tour-grow"></span><button type="button" class="tour-btn primary" data-tour="close">${esc(tt("tour.close"))}</button></div>`;
    return;
  }
  const step = steps()[index];
  if (!step) return;
  const all = live();
  const at = Math.max(0, all.indexOf(step));
  const inCh = all.filter((s) => s.ch === step.ch);
  const pos = inCh.indexOf(step);
  const chNo = chapters().indexOf(step.ch) + 1;
  const last = nextLive(index + 1, 1) < 0;
  const tryIt = activeTry(step);
  const tryText = tryIt ? tt(`tour.steps.${step.id}.try`) : "";
  const first = nextLive(index - 1, -1) < 0;
  card.innerHTML = `
    <div class="tour-bar"><i style="width:${((at + 1) / all.length) * 100}%"></i></div>
    <div class="tour-head">
      <span class="tour-chap">${chNo} · ${esc(chapterName(step.ch))}</span>
      <span class="tour-count">${at + 1} / ${all.length}</span>
      <button type="button" class="tour-x" data-tour="pause" title="${esc(tt("tour.pause"))}">${ic.close}</button>
    </div>
    <h3 class="tour-title">${esc(tt(textKey(step, "t")))}</h3>
    <p class="tour-body">${fmt(tt(textKey(step, "b")))}</p>
    ${lost ? `<div class="tour-lost"><span>${esc(tt("tour.lost"))}</span><button type="button" class="tour-btn ghost" data-tour="again">${esc(tt("tour.showMe"))}</button></div>` : ""}
    ${tryIt ? `<div class="tour-try ${tryDone ? "done" : ""}">${tryDone ? ic.done : ic.pointer}<span>${fmt(tryDone ? tt("tour.tryDone") : tryText)}</span></div>` : ""}
    <div class="tour-foot">
      <span class="tour-dots">${inCh.map((_, i) => `<i class="${i === pos ? "on" : i < pos ? "past" : ""}"></i>`).join("")}</span>
      <span class="tour-grow"></span>
      ${!first ? `<button type="button" class="tour-btn ghost" data-tour="back">${esc(tt("tour.back"))}</button>` : ""}
      <button type="button" class="tour-btn primary" data-tour="next">${esc(last ? tt("tour.finish") : tt("tour.next"))}</button>
    </div>
    <div class="tour-links">
      ${chapters().indexOf(step.ch) < chapters().length - 1 ? `<button type="button" class="tour-link" data-tour="skip">${esc(tt("tour.skipChapter"))}</button>` : ""}
      <button type="button" class="tour-link" data-tour="end">${esc(tt("tour.endTour"))}</button>
    </div>`;
}

/** Card next to the lit part: the side with room, else inside its lower right corner, else the middle. */
function place() {
  if (!root) return;
  const hole = root.querySelector<HTMLElement>(".tour-hole")!;
  const card = root.querySelector<HTMLElement>(".tour-card")!;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const cw = card.offsetWidth;
  const ch = card.offsetHeight;
  const gap = 14;
  const m = 10;
  const away = mode === "step" && modalOpen();
  root.classList.toggle("away", away);
  if (away) return;
  const markEl = root.querySelector<HTMLElement>(".tour-mark")!;
  const markSel = mode === "step" ? steps()[index]?.mark : undefined;
  const mk = markSel && target ? $(markSel) : null;
  if (mk && shown(mk)) {
    const mr = mk.getBoundingClientRect();
    markEl.hidden = false;
    Object.assign(markEl.style, { left: `${mr.left - 4}px`, top: `${mr.top - 4}px`, width: `${mr.width + 8}px`, height: `${mr.height + 8}px` });
  } else markEl.hidden = true;
  const r = spot();
  root.classList.toggle("no-target", !r);
  if (!r) {
    hole.hidden = true;
    card.style.left = `${Math.round((vw - cw) / 2)}px`;
    card.style.top = `${Math.round((vh - ch) / 2)}px`;
    return;
  }
  const pad = 6;
  hole.hidden = false;
  const hx = Math.max(2, r.left - pad);
  const hy = Math.max(2, r.top - pad);
  const hw = Math.min(vw - 4, r.right + pad) - hx;
  const hh = Math.min(vh - 4, r.bottom + pad) - hy;
  Object.assign(hole.style, { left: `${hx}px`, top: `${hy}px`, width: `${hw}px`, height: `${hh}px` });

  const step = mode === "step" ? steps()[index] : undefined;
  if (step?.steady && cardFor === index) {
    // keep the card still while the light moves under the mouse, unless it would cover the light
    const cx = card.offsetLeft;
    const cy = card.offsetTop;
    const clear = cx + cw + gap <= hx || cx >= hx + hw + gap || cy + ch + gap <= hy || cy >= hy + hh + gap;
    if (clear && cx >= 0 && cy >= 0 && cx + cw <= vw && cy + ch <= vh) return;
  }
  cardFor = mode === "step" ? index : -1;
  const clampX = (x: number) => Math.min(vw - cw - m, Math.max(m, x));
  const clampY = (y: number) => Math.min(vh - ch - m, Math.max(m, y));
  const fits: Record<Exclude<Place, "inside" | "center">, () => [number, number] | null> = {
    right: () => (vw - (hx + hw) - gap >= cw + m ? [hx + hw + gap, clampY(r.top + r.height / 2 - ch / 2)] : null),
    left: () => (hx - gap >= cw + m ? [hx - gap - cw, clampY(r.top + r.height / 2 - ch / 2)] : null),
    bottom: () => (vh - (hy + hh) - gap >= ch + m ? [clampX(r.left + r.width / 2 - cw / 2), hy + hh + gap] : null),
    top: () => (hy - gap >= ch + m ? [clampX(r.left + r.width / 2 - cw / 2), hy - gap - ch] : null),
  };
  const want = step?.place || "right";
  const order: (keyof typeof fits)[] = want === "inside" || want === "center" ? [] : [want, "right", "left", "bottom", "top"];
  let at: [number, number] | null = null;
  for (const p of order) {
    at = fits[p]();
    if (at) break;
  }
  if (!at && want !== "inside" && want !== "center") {
    // no side has full room: the spot that covers the least of the light (a side pushed
    // into the window, or a corner of the window), so the lit part stays usable
    const cover = (x: number, y: number) =>
      Math.max(0, Math.min(x + cw, hx + hw) - Math.max(x, hx)) * Math.max(0, Math.min(y + ch, hy + hh) - Math.max(y, hy));
    const midY = clampY(r.top + r.height / 2 - ch / 2);
    const midX = clampX(r.left + r.width / 2 - cw / 2);
    const cands: [number, number][] = [
      [clampX(hx + hw + gap), midY], [clampX(hx - gap - cw), midY], [midX, clampY(hy + hh + gap)], [midX, clampY(hy - gap - ch)],
      [vw - cw - m, vh - ch - m], [m, vh - ch - m], [vw - cw - m, m], [m, m],
    ];
    let best = Infinity;
    for (const [x, y] of cands) {
      const c = cover(x, y);
      if (c < best - 1) [best, at] = [c, [x, y]];
    }
  }
  if (!at) at = [clampX(r.right - cw - 24), clampY(r.bottom - ch - 24)];
  card.style.left = `${Math.round(at[0])}px`;
  card.style.top = `${Math.round(at[1])}px`;
}

function tick(now: number, fromBackup = false) {
  if (!root || mode === "off") return;
  if (fromBackup && now - lastTick < 200) return; // frames are running: nothing to do
  lastTick = now;
  if (mode === "step" && !preparing) {
    const step = steps()[index];
    if (step) {
      if (typeof step.target === "function" || !target || !target.every(shown)) {
        const before = target?.[0];
        target = findTarget(step);
        if (target?.[0] !== before) reveal(target?.[0] ?? null);
        if (target) hadTarget = true;
        if (!target && step.keep && host && now - lastKeep > 600) {
          lastKeep = now;
          step.keep(host);
        }
      }
      // the person went elsewhere (another page): offer to bring the part back
      const gone = hadTarget && !target && !!step.prepare && !modalOpen();
      if (gone && !lostSince) lostSince = now;
      if (!gone) lostSince = 0;
      const nowLost = gone && now - lostSince > 700;
      if (nowLost !== lost) {
        lost = nowLost;
        draw();
      }
      const tryIt = activeTry(step);
      if (tryIt && !tryDone && tryIt.check()) {
        tryDone = true;
        settleAt = tryIt.advance === false ? 0 : now + 900;
        draw();
      } else if (tryDone && settleAt && now > settleAt && (tryIt?.settle ? tryIt.settle() : true)) {
        settleAt = 0;
        go(index + 1);
      }
    }
  }
  place();
  if (!fromBackup) raf = requestAnimationFrame((t) => tick(t));
}

/* ---------- input ---------- */
function onClick(e: MouseEvent) {
  const el = (e.target as HTMLElement).closest<HTMLElement>("[data-tour], [data-tour-lang]");
  if (!el || !root?.contains(el)) return;
  if (el.dataset.tourLang) {
    e.stopPropagation();
    cfg?.setLang?.(el.dataset.tourLang);
    // the app redraws on its language change; draw now too in case it does not
    setTimeout(() => redrawTour(), 0);
    return;
  }
  switch (el.dataset.tour) {
    case "start":
      state.dismissed = false;
      startTour();
      break;
    case "later":
      close();
      host?.toast(tt("tour.laterToast"));
      break;
    case "dismiss":
      state.dismissed = true;
      persist();
      close();
      host?.toast(tt("tour.laterToast"));
      break;
    case "next":
      go(index + 1);
      break;
    case "back":
      go(index - 1);
      break;
    case "skip":
      skipChapter();
      break;
    case "again":
      void enterStep();
      break;
    case "pause":
      pause();
      break;
    case "end":
      endForGood();
      break;
    case "close":
      close();
      break;
  }
}

function onKey(e: KeyboardEvent) {
  if (mode === "off") return;
  const tgt = e.target as HTMLElement | null;
  const typing = !!tgt && (tgt.tagName === "INPUT" || tgt.tagName === "TEXTAREA" || tgt.tagName === "SELECT" || tgt.isContentEditable);
  if (e.key === "Escape" && !typing) {
    // Esc first closes what is open (a dialog, a menu); only then pauses the tour
    if (modalOpen() || (cfg?.escOwners && document.querySelector(cfg.escOwners))) return;
    e.preventDefault();
    e.stopPropagation();
    if (mode === "step") pause();
    else close();
    return;
  }
  if (typing || mode !== "step") return;
  // a focused button (one the person just clicked, say) keeps its Enter
  const ae = document.activeElement as HTMLElement | null;
  const outside = !!ae && ae !== document.body && !root?.contains(ae);
  if (outside && e.key === "Enter") return;
  if (outside && ae!.closest('[role="slider"], [role="listbox"], [role="tablist"], [role="menu"], [role="grid"]')) return;
  if (modalOpen()) return;
  if (!root?.contains(ae) && cfg?.keyOwners && document.querySelector(cfg.keyOwners)) return;
  if (e.key === "ArrowRight" || (e.key === "Enter" && !e.ctrlKey)) {
    e.preventDefault();
    e.stopPropagation();
    go(index + 1);
  } else if (e.key === "ArrowLeft" && nextLive(index - 1, -1) >= 0) {
    e.preventDefault();
    e.stopPropagation();
    go(index - 1);
  }
}
