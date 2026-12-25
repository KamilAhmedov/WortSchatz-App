/**
 * Spaced repetition (SM-2), exactly the web app's schedule:
 *   grades 1 Again · 2 Hard · 3 Good · 4 Easy
 *   first three steps 1 → 3 → 6 days, then the interval grows with the ease factor
 *   under a cap that opens slowly (8 days per success, at most 60 days).
 */
export const MAX_INTERVAL = 60;
export type Grade = 1 | 2 | 3 | 4;

/** How often words come back: the first three steps (days) and the longest interval. */
export interface SrsConfig {
  steps: [number, number, number];
  max: number;
}
export const SRS_PRESETS = {
  frequent: { steps: [1, 2, 4], max: 30 },
  normal: { steps: [1, 3, 6], max: MAX_INTERVAL },
  relaxed: { steps: [1, 4, 10], max: 120 },
} as const satisfies Record<string, SrsConfig>;
export const DEFAULT_SRS: SrsConfig = { steps: [1, 3, 6], max: MAX_INTERVAL };
export const MAX_CHOICES = [30, 60, 90, 120, 180, 365] as const;

/** A saved setting made safe: whole days, each step at least the one before, all within the longest interval. */
export function srsConfig(v: unknown): SrsConfig {
  const o = (v ?? {}) as Partial<SrsConfig>;
  const max = MAX_CHOICES.includes(Number(o.max) as (typeof MAX_CHOICES)[number]) ? Number(o.max) : MAX_INTERVAL;
  const raw = Array.isArray(o.steps) && o.steps.length === 3 ? o.steps : DEFAULT_SRS.steps;
  const steps = [0, 0, 0] as [number, number, number];
  for (let i = 0; i < 3; i++) {
    const n = Math.round(Number(raw[i]));
    steps[i] = Math.min(max, Math.max(i ? steps[i - 1] : 1, Number.isFinite(n) ? n : DEFAULT_SRS.steps[i]));
  }
  return { steps, max };
}

/** The intervals a word gets when every answer is "Good" (shown in the settings). */
export function goodPath(cfg: SrsConfig, n = 8) {
  const out: number[] = [];
  let s: SrsState = { repetition: 0, interval: 1, easeFactor: 2.5 };
  for (let i = 0; i < n; i++) {
    s = nextReview(3, s, new Date(), cfg);
    out.push(s.interval);
  }
  return out;
}

export interface SrsState {
  repetition: number;
  interval: number;
  easeFactor: number;
}

export function nextReview(grade: Grade, s: SrsState, now = new Date(), cfg: SrsConfig = DEFAULT_SRS) {
  const smGrade = grade === 1 ? 0 : grade === 2 ? 2 : grade === 3 ? 4 : 5;
  let ease = s.easeFactor + (0.1 - (5 - smGrade) * (0.08 + (5 - smGrade) * 0.02));
  if (ease < 1.3) ease = 1.3;

  let repetition: number;
  let interval: number;
  if (grade === 1) {
    repetition = 0;
    interval = 1;
  } else {
    repetition = s.repetition + 1;
    if (repetition <= 3) interval = cfg.steps[repetition - 1];
    else {
      // the cap opens a little with every success: 8 days a step for a 60-day maximum
      const slope = Math.max(8, Math.round((cfg.max * 8) / MAX_INTERVAL));
      const cap = Math.max(cfg.steps[2], Math.min(cfg.max, slope * (repetition - 2)));
      const cur = s.interval || 1;
      if (grade === 4) interval = Math.min(cap, Math.round(cur * ease));
      else if (grade === 3) interval = Math.min(Math.round(cap * 0.7), Math.round(cur * 1.5));
      else interval = Math.min(Math.max(10, cfg.steps[2]), Math.max(1, Math.round(cur * 1.2)));
      if (grade >= 3 && interval < cur) interval = Math.min(cur, cfg.max);
    }
  }
  const next = new Date(now);
  next.setDate(next.getDate() + interval);
  return { repetition, interval, easeFactor: Math.round(ease * 1000) / 1000, nextReview: next.toISOString() };
}

/** How the four buttons would schedule a word ("1 g", "6 g"…): shown under the buttons. */
export function previewIntervals(s: SrsState, cfg: SrsConfig = DEFAULT_SRS): Record<Grade, number> {
  const now = new Date();
  return {
    1: nextReview(1, s, now, cfg).interval,
    2: nextReview(2, s, now, cfg).interval,
    3: nextReview(3, s, now, cfg).interval,
    4: nextReview(4, s, now, cfg).interval,
  };
}

export const isLearned = (w: { interval: number }) => (w.interval || 0) >= 10;
/** Never answered yet. A word whose interval was set by hand to a learned one is learned, not both. */
export const isNew = (w: { repetition: number; interval?: number }) => !w.repetition && (w.interval || 0) < 10;
/** End of the local calendar day of `now`. */
export function endOfDay(now = Date.now()) {
  const d = new Date(now);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}
/**
 * Due from the start of its day: a word reviewed at 21:00 and sent "1 day" ahead can be
 * reviewed any time tomorrow, not only after 21:00 (the reminder counts the same way).
 */
export const isDue = (w: { nextReview: string }, now = Date.now()) => !!w.nextReview && new Date(w.nextReview).getTime() <= endOfDay(now);

/** 0–100: how far a word is on its way to "learned" (interval 10 days). */
export function learnPercent(w: { interval: number; repetition: number }) {
  if (isLearned(w)) return 100;
  if (!w.repetition) return 0;
  return Math.min(99, Math.round(((w.interval || 0) / 10) * 100));
}
