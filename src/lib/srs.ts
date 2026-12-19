/**
 * Spaced repetition (SM-2), exactly the web app's schedule:
 *   grades 1 Again · 2 Hard · 3 Good · 4 Easy
 *   first three steps 1 → 3 → 6 days, then the interval grows with the ease factor
 *   under a cap that opens slowly (8 days per success, at most 60 days).
 */
export const MAX_INTERVAL = 60;
export type Grade = 1 | 2 | 3 | 4;

export interface SrsState {
  repetition: number;
  interval: number;
  easeFactor: number;
}

export function nextReview(grade: Grade, s: SrsState, now = new Date()) {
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
    if (repetition === 1) interval = 1;
    else if (repetition === 2) interval = 3;
    else if (repetition === 3) interval = 6;
    else {
      const cap = Math.min(MAX_INTERVAL, 8 * (repetition - 2));
      const cur = s.interval || 1;
      if (grade === 4) interval = Math.min(cap, Math.round(cur * ease));
      else if (grade === 3) interval = Math.min(Math.round(cap * 0.7), Math.round(cur * 1.5));
      else interval = Math.min(10, Math.max(1, Math.round(cur * 1.2)));
      if (grade >= 3 && interval < cur) interval = cur;
    }
  }
  const next = new Date(now);
  next.setDate(next.getDate() + interval);
  return { repetition, interval, easeFactor: Math.round(ease * 1000) / 1000, nextReview: next.toISOString() };
}

/** How the four buttons would schedule a word ("1 g", "6 g"…): shown under the buttons. */
export function previewIntervals(s: SrsState): Record<Grade, number> {
  return {
    1: nextReview(1, s).interval,
    2: nextReview(2, s).interval,
    3: nextReview(3, s).interval,
    4: nextReview(4, s).interval,
  };
}

export const isLearned = (w: { interval: number }) => (w.interval || 0) >= 10;
export const isNew = (w: { repetition: number }) => !w.repetition;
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
