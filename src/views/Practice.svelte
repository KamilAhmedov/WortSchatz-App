<script lang="ts">
  import { Shuffle, Timer, ListChecks, Grid2x2, Sparkles, Trophy, ArrowLeft, Play, Flame, X, Lock } from "@lucide/svelte";
  import type { Component } from "svelte";
  import { app, practiceAnswer, saveHighscore, setPrefs, toast } from "../lib/store.svelte";
  import { t } from "../lib/i18n/index.svelte";
  import { layer } from "../lib/layers.svelte";
  import { shuffle, lastSeen } from "../lib/util";
  import { isNew } from "../lib/srs";
  import Game from "./practice/Game.svelte";
  import Match from "./practice/Match.svelte";
  import AiPractice from "./practice/AiPractice.svelte";
  import Result from "./practice/Result.svelte";
  import type { Word } from "../lib/types";
  import type { Mode } from "./practice/types";

  type Strategy = "random" | "lowest_progress" | "mistakes" | "newest" | "oldest";

  const MODES: { id: Mode; icon: Component; color: string; min: number }[] = [
    { id: "classic", icon: Shuffle, color: "var(--accent)", min: 4 },
    { id: "time_attack", icon: Timer, color: "var(--amber)", min: 4 },
    { id: "quiz", icon: ListChecks, color: "var(--sage)", min: 4 },
    { id: "match", icon: Grid2x2, color: "var(--violet)", min: 5 },
    { id: "ai_practice", icon: Sparkles, color: "var(--die)", min: 1 },
  ];
  const COUNTS = [10, 15, 20, 25, 30, 35];
  const STRATEGIES: Strategy[] = ["random", "lowest_progress", "mistakes", "newest", "oldest"];
  const LEVELS = ["A1", "A2", "B1", "B2", "C1"];

  const defaults = app.prefs.practiceDefaults ?? { count: 15, strategy: "random", level: "B1" };
  let phase = $state<"modes" | "setup" | "play" | "end">("modes");
  let mode = $state<Mode>("classic");
  let count = $state(defaults.count);
  let strategy = $state<Strategy>(defaults.strategy as Strategy);
  let level = $state(defaults.level);
  let words = $state.raw<Word[]>([]);
  let runKey = $state(0);
  let session = $state({ score: 0, correct: 0, wrong: 0, combo: 0, maxCombo: 0, mistakes: [] as Word[], record: false });

  const nouns = $derived(app.words.filter((w) => w.article !== "none"));
  const focus = $derived(app.practiceFocus);

  // came from elsewhere with a mode (Today's quick start) or with words (Review's hard ones)
  const preset = sessionStorage.getItem("ws-practice-mode") as Mode | null;
  if (preset) {
    sessionStorage.removeItem("ws-practice-mode");
    pick(preset);
  }

  function best(m: Mode) {
    return app.highscores.find((h) => h.mode === m);
  }
  function blocked(m: (typeof MODES)[number]) {
    if (m.id === "time_attack") return nouns.length < m.min ? t("pr.needArticles", { n: m.min }) : "";
    return app.words.length < m.min ? t("pr.needWords", { n: m.min }) : "";
  }

  function pick(m: Mode) {
    // also when another page asks for a mode: with too few words there would be an empty game
    const why = blocked(MODES.find((x) => x.id === m)!);
    if (why) {
      toast(why, "info");
      return;
    }
    mode = m;
    if (m === "time_attack") start();
    else phase = "setup";
  }

  function pool(): Word[] {
    if (focus?.length) {
      const s = new Set(focus);
      const f = app.words.filter((w) => s.has(w.id));
      if (f.length) return shuffle(f);
    }
    // an imported word without a meaning would be a question without a question
    const known = app.words.filter((w) => w.translation.trim());
    const all = known.length >= 5 ? known : [...app.words];
    switch (strategy) {
      case "mistakes": {
        const p = all.filter((w) => w.mistakes > 0).sort((a, b) => b.mistakes - a.mistakes);
        if (!p.length) toast(t("pr.warn.noMistakes"), "info");
        return p.length ? p : shuffle(all);
      }
      case "lowest_progress":
        return all.sort((a, b) => (a.interval || 0) - (b.interval || 0));
      case "oldest":
        return all.sort((a, b) => lastSeen(a) - lastSeen(b));
      case "newest": {
        const p = all.filter(isNew);
        if (!p.length) toast(t("pr.warn.noNew"), "info");
        return p.length ? shuffle(p) : shuffle(all);
      }
      default:
        return shuffle(all);
    }
  }

  function start() {
    session = { score: 0, correct: 0, wrong: 0, combo: 0, maxCombo: 0, mistakes: [], record: false };
    if (mode === "time_attack") words = shuffle(nouns);
    else {
      const n = mode === "match" ? Math.max(5, Math.round(count / 5) * 5) : count;
      words = shuffle(pool().slice(0, n));
      setPrefs({ practiceDefaults: { count, strategy, level } });
    }
    runKey++;
    phase = "play";
  }

  /** Every answer of every mode lands here. */
  function answer(w: Word, ok: boolean) {
    if (ok) {
      session.score += 10;
      session.correct++;
      session.combo++;
      session.maxCombo = Math.max(session.maxCombo, session.combo);
    } else {
      session.wrong++;
      session.combo = 0;
      if (!session.mistakes.some((x) => x.id === w.id)) session.mistakes = [...session.mistakes, w];
    }
    practiceAnswer(w.id, ok).catch(() => {});
  }

  async function end() {
    if (phase !== "play") return; // left just as the last answer was finishing
    phase = "end";
    app.practiceFocus = null;
    if (mode === "ai_practice" && !session.correct && !session.wrong) return;
    const value = mode === "time_attack" ? session.correct : session.score;
    try {
      session.record = (await saveHighscore(mode, value, session.maxCombo)) && value > 0;
    } catch {
      /* the record is a bonus, not worth an error */
    }
  }

  // "back" on a phone: out of the game first, then to the list of games
  layer(() => phase !== "modes", () => (phase === "play" ? quit() : (phase = "modes")));
  function quit() {
    if (session.correct + session.wrong > 0) end();
    else phase = "modes";
  }
</script>

<div class="page">
  <div class="page-inner pr-inner" class:narrow={phase !== "modes"}>
    {#if phase === "modes"}
      <div class="page-head anim-up">
        <div>
          <div class="page-title">{t("pr.title")}</div>
          <div class="page-sub">{t("pr.sub")}</div>
        </div>
      </div>
      {#if focus?.length}
        <div class="alert info anim-pop" style="margin-bottom:14px">
          <Flame /><span class="grow">{t("rv.done.practice")} · {focus.length}</span>
          <button class="btn btn-sm btn-ghost" onclick={() => (app.practiceFocus = null)}><X /></button>
        </div>
      {/if}
      {#each [{ key: "games", list: MODES.filter((m) => m.id !== "ai_practice") }, { key: "ai", list: MODES.filter((m) => m.id === "ai_practice") }] as sec (sec.key)}
      <div class="sec-title">{t(`pr.sec.${sec.key}`)}</div>
      <div class="modes {sec.key}" data-tour="modes-{sec.key}">
        {#each sec.list as m, i (m.id)}
          {@const Icon = m.icon}
          {@const b = best(m.id)}
          {@const why = blocked(m)}
          <button class="mode card anim-up" style="--c:{m.color};animation-delay:{i * 40}ms" disabled={!!why} onclick={() => pick(m.id)}>
            <div class="mtop">
              <div class="mi"><Icon /></div>
              <strong>{t(`pr.m.${m.id}`)}</strong>
            </div>
            <p>{t(`pr.m.${m.id}.desc`)}</p>
            <div class="meta">
              {#if why}
                <span class="lock"><Lock />{why}</span>
              {:else if b && b.bestScore > 0}
                <span class="rec"><Trophy />{t("pr.best", { s: m.id === "time_attack" ? t("pr.correctN", { n: b.bestScore }) : t("pr.score", { n: b.bestScore }) })}</span>
                {#if b.bestCombo > 1}<span class="combo-s"><Flame />{t("sx.combo", { n: b.bestCombo })}</span>{/if}
              {:else}
                <span>{t("pr.noBest")}</span>
              {/if}
            </div>
          </button>
        {/each}
      </div>
      {/each}
    {:else if phase === "setup"}
      <button class="btn btn-ghost back" onclick={() => (phase = "modes")}><ArrowLeft />{t("common.back")}</button>
      <div class="card card-pad setup anim-up">
        <h2>{t(`pr.m.${mode}`)}</h2>
        <p class="hint">{t(`pr.m.${mode}.desc`)}</p>
        {#if !focus?.length}
          <div class="field">
            <span class="label">{t("pr.count")}</span>
            <div class="seg">
              {#each COUNTS as c (c)}<button class:on={count === c} onclick={() => (count = c)}>{c}</button>{/each}
            </div>
          </div>
          <div class="field">
            <span class="label">{t("pr.strategy")}</span>
            <div class="strats">
              {#each STRATEGIES as s (s)}
                <button class="strat" class:on={strategy === s} onclick={() => (strategy = s)}>
                  <strong>{t(`pr.st.${s}`)}</strong><span>{t(`pr.st.${s}.desc`)}</span>
                </button>
              {/each}
            </div>
          </div>
        {:else}
          <div class="alert info"><Flame />{t("rv.done.practice")} · {focus.length}</div>
        {/if}
        {#if mode === "ai_practice"}
          <div class="field">
            <span class="label">{t("pr.level")}</span>
            <div class="seg">{#each LEVELS as l (l)}<button class:on={level === l} onclick={() => (level = l)}>{l}</button>{/each}</div>
          </div>
        {/if}
        <div class="row" style="justify-content:flex-end;margin-top:6px">
          <button class="btn btn-primary btn-lg" onclick={start}><Play />{t("pr.start")}</button>
        </div>
      </div>
    {:else if phase === "play"}
      <div class="playbar">
        <button class="btn btn-ghost btn-sm" onclick={quit}><X />{t("pr.quit")}</button>
        <span class="grow"></span>
        {#if session.combo > 1}<span class="combo anim-pop"><Flame />{session.combo}</span>{/if}
        <span class="score tabular">{mode === "time_attack" ? t("pr.correctN", { n: session.correct }) : t("pr.score", { n: session.score })}</span>
      </div>
      {#key runKey}
        {#if mode === "match"}
          <Match {words} onanswer={answer} onend={end} />
        {:else if mode === "ai_practice"}
          <AiPractice {words} {level} onanswer={answer} onend={end} />
        {:else}
          <Game {mode} {words} onanswer={answer} onend={end} />
        {/if}
      {/key}
    {:else}
      <Result {mode} {session} onagain={start} onmodes={() => (phase = "modes")} />
    {/if}
  </div>
</div>

<style>
  .narrow { max-width: 760px; }
  .pr-inner { container-type: inline-size; container-name: page; }
  /* mode cards: icon + name on top, what it is, then the record (or why it is locked) along the bottom */
  .sec-title { font-size: 12px; font-weight: 600; color: var(--text-muted); margin: 6px 0 8px; }
  .modes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-bottom: 18px; }
  @container page (min-width: 900px) { .modes.games { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
  /* the single AI mode: one wide row */
  .modes.ai { grid-template-columns: 1fr; }
  .modes.ai .mode { min-height: 0; display: grid; grid-template-columns: auto 1fr; grid-template-areas: "top meta" "desc meta"; column-gap: 24px; }
  .modes.ai .mtop { grid-area: top; }
  .modes.ai p { grid-area: desc; padding-left: 48px; }
  .modes.ai .meta { grid-area: meta; border-top: none; padding-top: 0; margin: 0; justify-content: flex-end; align-self: center; }
  .mode {
    display: flex; flex-direction: column; align-items: stretch; gap: 8px; padding: 16px; text-align: left; cursor: default;
    color: var(--text-primary); font: inherit; min-height: 148px; transition: background 0.12s;
  }
  .mode:hover:not(:disabled) { background: var(--bg-hover); }
  .mode:disabled { opacity: 0.7; }
  .mode:disabled .mi { filter: grayscale(0.6); }
  .mtop { display: flex; align-items: center; gap: 12px; min-width: 0; }
  .mi { width: 36px; height: 36px; border-radius: 9px; display: grid; place-items: center; background: color-mix(in srgb, var(--c) 16%, transparent); color: var(--c); flex-shrink: 0; }
  .mi :global(svg) { width: 18px; height: 18px; }
  .mode strong { font-size: 14px; font-weight: 600; min-width: 0; }
  .mode p { font-size: 13px; color: var(--text-secondary); line-height: 1.45; }
  .meta { margin-top: auto; padding-top: 10px; border-top: 1px solid var(--border); display: flex; align-items: center; flex-wrap: wrap; gap: 4px 12px; font-size: 12px; color: var(--text-muted); min-width: 0; }
  .meta span { display: inline-flex; align-items: flex-start; gap: 5px; line-height: 1.35; }
  .meta :global(svg) { width: 13px; height: 13px; flex-shrink: 0; margin-top: 1px; }
  .meta .lock { color: var(--amber); }
  .meta .rec { color: var(--violet); font-weight: 500; }
  .back { margin-bottom: 10px; }
  .setup { display: flex; flex-direction: column; gap: 16px; padding: 22px 24px; }
  .setup h2 { font-family: var(--font-display); font-size: 19px; font-weight: 700; }
  .setup .hint { margin-top: -10px; }
  .strats { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 8px; }
  .strat { display: flex; flex-direction: column; gap: 2px; align-items: flex-start; padding: 10px 12px; border-radius: 9px; border: 1px solid var(--border-strong); background: var(--btn-grad); cursor: default; text-align: left; transition: all 0.15s var(--ease); }
  .strat strong { font-size: 12.5px; }
  .strat span { font-size: 11.5px; color: var(--text-muted); }
  .strat:hover { background: var(--bg-hover); }
  .strat.on { border-color: var(--accent); background: var(--accent-soft); }
  .playbar { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; }
  .combo { display: inline-flex; align-items: center; gap: 4px; font-weight: 700; color: var(--amber); font-size: 13px; }
  .combo :global(svg) { width: 15px; height: 15px; }
  .score { font-weight: 700; font-size: 14px; padding: 4px 12px; border-radius: 999px; background: var(--accent-soft); color: var(--accent-text); }
</style>
