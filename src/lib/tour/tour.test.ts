// @vitest-environment jsdom
// Guided tour: every step has its texts in each language, the welcome card follows its rules,
// progress is saved and an update never restarts a finished tour.
import { afterEach, describe, expect, it, vi } from "vitest";
// the app's store reads the Windows theme when it loads; jsdom has no matchMedia
vi.hoisted(() => {
  window.matchMedia = ((q: string) => ({ matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
});
import tr from "../i18n/tr";
import de from "../i18n/de";
import en from "../i18n/en";
import az from "../i18n/az";
import { closeTour, initTour, maybeWelcome, startTour, tourInfo, type TourConfig, type TourHostBase, type TourState } from "./engine";
import { CHAPTERS, STEPS, TOUR_CONFIG } from "./index.svelte";

const SOURCES = import.meta.glob<string>(["./engine.ts", "./index.svelte.ts"], { query: "?raw", import: "default", eager: true });

function host(saves: TourState[]): TourHostBase {
  return { save: (s) => saves.push(s), toast: () => undefined };
}
const cfg = TOUR_CONFIG as TourConfig<TourHostBase>;

afterEach(() => closeTour());

describe("tour texts", () => {
  it("every chapter has steps and every step a title and a text in all four languages", () => {
    for (const ch of CHAPTERS) expect(STEPS.some((s) => s.ch === ch), ch).toBe(true);
    for (const [name, dict] of Object.entries({ tr, de, en, az }) as [string, Record<string, string>][]) {
      for (const ch of CHAPTERS) expect(dict[`tour.ch.${ch}`], `${name} ${ch}`).toBeTruthy();
      for (const s of STEPS) {
        expect(dict[`tour.steps.${s.id}.t`], `${name} ${s.id}.t`).toBeTruthy();
        expect(dict[`tour.steps.${s.id}.b`], `${name} ${s.id}.b`).toBeTruthy();
        if (s.tryIt) expect(dict[`tour.steps.${s.id}.try`], `${name} ${s.id}.try`).toBeTruthy();
      }
    }
  });
  it("tour and settings texts keep the same placeholders in every language", () => {
    const keys = Object.keys(tr).filter((k) => /^(tour|se\.tour)/.test(k));
    const ph = (s: string) => new Set(s.match(/\{\w+\}/g) || []);
    for (const dict of [de, en, az] as Record<string, string>[]) {
      for (const k of keys) expect(ph(dict[k] ?? ""), k).toEqual(ph((tr as Record<string, string>)[k]));
    }
  });
  it("step ids are unique and the steps of a chapter stay together", () => {
    expect(new Set(STEPS.map((s) => s.id)).size).toBe(STEPS.length);
    const order = STEPS.map((s) => s.ch).filter((c, i, a) => c !== a[i - 1]);
    expect(order).toEqual([...CHAPTERS]);
  });
  it("every selector of the steps is valid", () => {
    for (const st of STEPS) {
      const sels = [...(Array.isArray(st.target) ? st.target : []), ...(st.follow || []), ...(st.mark ? [st.mark] : [])];
      for (const sel of sels) expect(() => document.querySelector(sel), `${st.id}: ${sel}`).not.toThrow();
    }
  });
  it("the tour code itself holds no Turkish text", () => {
    for (const src of Object.values(SOURCES)) expect(src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")).not.toMatch(/[çğışöüÇĞİŞÖÜ]/);
  });
});

describe("tour state", () => {
  it("someone new sees the welcome card, at most twice", () => {
    const saves: TourState[] = [];
    initTour(cfg, host(saves), undefined);
    maybeWelcome();
    expect(document.querySelector(".tour-root[data-mode='welcome']")).not.toBeNull();
    expect(saves.at(-1)?.asked).toBe(1);
    closeTour();
    expect(document.querySelector(".tour-root")).toBeNull();
    initTour(cfg, host(saves), { asked: 2 });
    maybeWelcome();
    expect(document.querySelector(".tour-root")).toBeNull();
  });
  it("a finished, dismissed or paused tour never opens by itself (also after an update)", () => {
    for (const saved of [{ done: true, v: 1 }, { dismissed: true }, { step: "card" }, { done: true, v: 0 }] as TourState[]) {
      initTour(cfg, host([]), saved);
      maybeWelcome();
      expect(document.querySelector(".tour-root"), JSON.stringify(saved)).toBeNull();
    }
    // the same check opens the card for someone new (so the loop above really tested something)
    initTour(cfg, host([]), {});
    maybeWelcome();
    expect(document.querySelector(".tour-root")).not.toBeNull();
  });
  it("reports progress and chapters added by an update", () => {
    initTour(cfg, host([]), { step: "card" });
    const p = tourInfo();
    expect(p.paused).toBe(true);
    expect(p.index).toBe(STEPS.findIndex((s) => s.id === "card") + 1);
    expect(p.total).toBe(STEPS.length);
    // finished before a newer chapter existed: only a badge, no restart
    initTour(cfg, host([]), { done: true, v: 1, seen: CHAPTERS.filter((c) => c !== "stats") });
    expect(tourInfo().newCount).toBe(1);
    expect(tourInfo().paused).toBe(false);
    initTour(cfg, host([]), { done: true, v: 1, seen: [...CHAPTERS, "old"] });
    expect(tourInfo().newCount).toBe(0);
    // a step an update removed is forgotten instead of breaking "continue"
    initTour(cfg, host([]), { step: "gone" });
    expect(tourInfo().paused).toBe(false);
  });
  it("starting a chapter saves where the tour is; Esc pauses and keeps it", async () => {
    // a small tour of its own: the app's steps open pages, which a test has none of
    const mini: TourConfig<TourHostBase> = { ...cfg, chapters: ["a", "b"], steps: [{ id: "one", ch: "a" }, { id: "two", ch: "b" }, { id: "three", ch: "b" }] };
    const saves: TourState[] = [];
    initTour(mini, host(saves), {});
    startTour("b");
    await new Promise((r) => setTimeout(r, 30));
    expect(saves.at(-1)?.step).toBe("two");
    expect(document.querySelector(".tour-root[data-mode='step']")).not.toBeNull();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(document.querySelector(".tour-root")).toBeNull();
    expect(saves.at(-1)?.step).toBe("two");
    expect(tourInfo().paused).toBe(true);
  });
  it("left-out steps are passed by, counted out, and Back goes past them too", async () => {
    let empty = true;
    const mini: TourConfig<TourHostBase> = {
      ...cfg, chapters: ["a", "b"],
      steps: [{ id: "one", ch: "a" }, { id: "two", ch: "a", skip: () => empty }, { id: "three", ch: "b" }],
    };
    const saves: TourState[] = [];
    initTour(mini, host(saves), {});
    startTour();
    await new Promise((r) => setTimeout(r, 30));
    expect(document.querySelector(".tour-count")?.textContent).toBe("1 / 2");
    (document.querySelector('.tour-root [data-tour="next"]') as HTMLElement).click();
    await new Promise((r) => setTimeout(r, 30));
    expect(saves.at(-1)?.step).toBe("three");
    expect(document.querySelector(".tour-count")?.textContent).toBe("2 / 2");
    expect(saves.at(-1)?.seen).toEqual(["a"]);
    (document.querySelector('.tour-root [data-tour="back"]') as HTMLElement).click();
    await new Promise((r) => setTimeout(r, 30));
    expect(saves.at(-1)?.step).toBe("one");
    empty = false;
    (document.querySelector('.tour-root [data-tour="next"]') as HTMLElement).click();
    await new Promise((r) => setTimeout(r, 30));
    expect(saves.at(-1)?.step).toBe("two");
  });
  it("a variant text is used when it exists, and closing runs the app's tidy-up", async () => {
    let closed = 0;
    const texts: Record<string, string> = { "tour.steps.one.empty.t": "Empty title" };
    const mini: TourConfig<TourHostBase> = {
      ...cfg, chapters: ["a"], onClose: () => closed++,
      t: (k, p) => texts[k] ?? cfg.t(k, p),
      steps: [{ id: "one", ch: "a", variant: () => "empty" }],
    };
    initTour(mini, host([]), {});
    startTour();
    await new Promise((r) => setTimeout(r, 30));
    expect(document.querySelector(".tour-title")?.textContent).toBe("Empty title");
    // the body has no variant: the usual text stays
    expect(document.querySelector(".tour-body")?.textContent).toBe(cfg.t("tour.steps.one.b"));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(closed).toBe(1);
  });
});
