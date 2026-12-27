<script lang="ts">
  import { Volume2, Pencil, Undo2, ListOrdered, PartyPopper, Dumbbell, House, Coffee, Plus, RotateCw, Frown, Brain, ThumbsUp, Zap, PanelRightClose, PanelRightOpen, Shuffle, Copy, Check, BotMessageSquare, X } from "@lucide/svelte";
  import { app, go, openEditor, askAssistant, reviewWord, undoReview, setPrefs, toast, toastError } from "../lib/store.svelte";
  import { t, relDay, fmtNum, catName } from "../lib/i18n/index.svelte";
  import { nextReview, previewIntervals, learnPercent, srsConfig, isDue, type Grade } from "../lib/srs";
  import { fullWord, localDay } from "../lib/util";
  import { speak } from "../lib/speech";
  import { isPhone } from "../lib/platform";
  import { layer } from "../lib/layers.svelte";
  import type { Word } from "../lib/types";

  // the session is a snapshot of ids; the words themselves stay live (edits show up)
  const only = app.reviewFocus ? new Set(app.reviewFocus) : null;
  app.reviewFocus = null;
  let queue = $state<string[]>(
    app.due.filter((w) => !only || only.has(w.id)).sort((a, b) => a.nextReview.localeCompare(b.nextReview)).map((w) => w.id),
  );
  let index = $state(0);
  let flipped = $state(false);
  /** Which way the card is turning: only a flip the user asked for is animated. */
  let turn = $state<"" | "to-back" | "to-front">("");
  let busy = $state(false);
  /** the answer is stored, the next card comes in a moment */
  let moving = $state(false);
  let showQueue = $state(!isPhone());
  // every answer of the session (the undo list below keeps only the last 20)
  let answers = $state<{ id: string; hard: boolean }[]>([]);
  const hard = $derived(answers.filter((a) => a.hard).length);
  let againIds = $state<Set<string>>(new Set());
  let history = $state<{ before: Word; index: number; requeued: boolean; day: string }[]>([]);

  const byId = $derived(new Map(app.words.map((w) => [w.id, w])));
  const card = $derived(byId.get(queue[index] ?? ""));
  const done = $derived(index >= queue.length);
  // on a phone the list lies over the card, on a wide screen it stands beside it
  layer(() => isPhone() && showQueue && !!queue.length && !done, () => (showQueue = false));
  // a word deleted meanwhile, or already answered on another device, leaves the session. Words answered
  // here stay: "Again" shows them once more at the end, and the one just answered is still on the screen.
  $effect(() => {
    if (busy || moving) return;
    const mine = new Set(answers.map((a) => a.id));
    const stays = (id: string) => { const w = byId.get(id); return !!w && (mine.has(id) || isDue(w, app.now)); };
    if (queue.every((id, i) => i < index || stays(id))) return;
    const shown = queue[index];
    queue = queue.filter((id, i) => i < index || stays(id));
    if (queue[index] !== shown) { turn = ""; flipped = false; } // never the next card with its answer up
  });
  // "nothing to review" is on the screen and a word becomes due (one was just added, or a new day began)
  $effect(() => {
    if (!queue.length && app.due.length) restartWithDue();
  });
  const front = $derived(app.prefs.reviewFront ?? "german");
  const srs = $derived(srsConfig(app.prefs.srs));
  const preview = $derived(card ? previewIntervals(card, srs) : null);
  const left = $derived(Math.max(0, queue.length - index));
  const nextDue = $derived.by(() => {
    let min: string | null = null;
    for (const w of app.words) if (w.nextReview && (!min || w.nextReview < min)) min = w.nextReview;
    return min;
  });

  const GRADES: { g: Grade; key: string; icon: typeof Frown; cls: string }[] = [
    { g: 1, key: "rv.g1", icon: Frown, cls: "again" },
    { g: 2, key: "rv.g2", icon: Brain, cls: "hard" },
    { g: 3, key: "rv.g3", icon: ThumbsUp, cls: "good" },
    { g: 4, key: "rv.g4", icon: Zap, cls: "easy" },
  ];

  // a turn that is still running is let finish: starting the other one mid-way made the card jump
  let turnTimer: ReturnType<typeof setTimeout> | undefined;
  function turned() {
    clearTimeout(turnTimer);
    turn = "";
  }
  function flip() {
    if (!card || turn) return;
    flipped = !flipped;
    turn = flipped ? "to-back" : "to-front";
    clearTimeout(turnTimer);
    turnTimer = setTimeout(turned, 760);
    if (flipped && app.prefs.autoSpeak) say();
  }
  let copied = $state(false);
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;
  function copySentence(e: MouseEvent) {
    e.stopPropagation();
    if (!card?.sentence) return;
    navigator.clipboard.writeText(card.sentence).then(() => {
      copied = true;
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => (copied = false), 1400);
    }, toastError);
  }
  function say() {
    if (card) speak(fullWord(card));
  }

  async function grade(g: Grade) {
    if (!card || busy) return;
    busy = true;
    const before = { ...card };
    const s = nextReview(g, card, new Date(), srs);
    try {
      const day = localDay();
      await reviewWord(card.id, s, g === 1);
      let requeued = false;
      if (g === 1 && !againIds.has(card.id)) {
        // see it once more at the end of this session
        againIds = new Set([...againIds, card.id]);
        queue = [...queue, card.id];
        requeued = true;
      }
      answers = [...answers, { id: card.id, hard: g <= 2 }];
      history = [...history.slice(-19), { before, index, requeued, day }];
      // the next card simply fades in, already on its front: no turning back of the old one
      moving = true;
      setTimeout(() => {
        turn = "";
        flipped = false;
        index += 1;
        moving = false;
      }, 90);
    } catch (e) {
      toastError(e);
    } finally {
      setTimeout(() => (busy = false), 140);
    }
  }

  async function undo() {
    if (busy) return;
    // a word deleted since then cannot be taken back: go on to the answer before it
    const alive = history.filter((x) => byId.has(x.before.id));
    if (alive.length < history.length) history = alive;
    const h = history.at(-1);
    if (!h) return;
    busy = true;
    try {
      const b = h.before;
      // one step in the database: the word as it was, and the answer off the day it counted on
      await undoReview(b, h.day);
      if (h.requeued) {
        const last = queue.lastIndexOf(b.id);
        queue = queue.filter((_, i) => i !== last);
        againIds.delete(b.id);
        againIds = new Set(againIds);
      }
      index = h.index;
      turn = "";
      flipped = true;
      history = history.slice(0, -1);
      const last = answers.map((a) => a.id).lastIndexOf(b.id);
      answers = answers.filter((_, i) => i !== last);
      toast(t("rv.undone"), "info");
    } catch (e) {
      toastError(e);
    } finally {
      busy = false;
    }
  }

  function jump(i: number) {
    if (i <= index) return;
    const q = [...queue];
    const [id] = q.splice(i, 1);
    q.splice(index, 0, id);
    queue = q;
    turn = "";
    flipped = false;
    if (isPhone()) showQueue = false;
  }

  function restartWithDue() {
    queue = [...app.due].sort((a, b) => a.nextReview.localeCompare(b.nextReview)).map((w) => w.id);
    index = 0;
    answers = [];
    flipped = false;
    turn = "";
    againIds = new Set();
    history = [];
  }

  /** Shuffles the cards still to come (the current one included); every press gives a new order. */
  let spins = $state(0);
  function shuffle() {
    if (busy || queue.length - index < 2) return;
    const rest = queue.slice(index);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    // a "shuffle" that leaves the same card in front feels like nothing happened
    if (rest.length > 1 && rest[0] === queue[index]) [rest[0], rest[1]] = [rest[1], rest[0]];
    queue = [...queue.slice(0, index), ...rest];
    turn = "";
    flipped = false;
    spins++;
  }

  function practiceHard() {
    app.practiceFocus = [...new Set(answers.filter((a) => a.hard).map((a) => a.id))];
    go("practice");
  }

  function keys(e: KeyboardEvent) {
    if (app.editor.open || app.paletteOpen || app.confirmReq || app.importOpen || app.exportReq.open) return;
    const tag = (e.target as HTMLElement).tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.ctrlKey && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); return; }
    if (e.ctrlKey || e.altKey) return;
    // a key held down repeats: it must not flip back and forth or grade the next cards too
    if (e.repeat) return;
    if (!card) return;
    if (e.code === "Space" || e.key === "Enter") { e.preventDefault(); flip(); }
    else if (flipped && ["1", "2", "3", "4"].includes(e.key)) { e.preventDefault(); grade(Number(e.key) as Grade); }
    else if (e.key.toLowerCase() === "s") { e.preventDefault(); say(); }
    else if (e.key.toLowerCase() === "e") { e.preventDefault(); openEditor(card); }
    else if (e.key.toLowerCase() === "r") { e.preventDefault(); shuffle(); }
  }

  const days = (n: number) => t("time.days", { n });
</script>

<svelte:window onkeydown={keys} />

<div class="review">
  <div class="stage">
    <div class="top" data-tour="review-top">
      <div class="seg">
        <button class:on={front === "german"} onclick={() => setPrefs({ reviewFront: "german" })}>{t("rv.front.german")}</button>
        <button class:on={front === "meaning"} onclick={() => setPrefs({ reviewFront: "meaning" })}>{t("rv.front.meaning")}</button>
      </div>
      <div class="grow prog">
        {#if queue.length && !done}
          <div class="bar"><i style="width:{(index / queue.length) * 100}%"></i></div>
          <span class="tabular muted">{t("rv.progress", { i: Math.min(index + 1, queue.length), n: queue.length })} · {t("rv.timeLeft", { m: Math.max(1, Math.round((left * 9) / 60)) })}</span>
        {/if}
      </div>
      <button class="icon-btn shuf" data-tip={t("rv.shuffle") + " · R"} aria-label={t("rv.shuffle")} disabled={busy || done || queue.length - index < 2} onclick={shuffle}>
        {#key spins}<span class="spin-once" class:go={spins > 0}><Shuffle /></span>{/key}
      </button>
      <button class="icon-btn" data-tip={t("rv.undo") + " · Ctrl+Z"} aria-label={t("rv.undo")} disabled={!history.length || busy} onclick={undo}><Undo2 /></button>
      <button class="icon-btn" class:on={showQueue} data-tour="queue-toggle" data-tip={t("rv.queue")} aria-label={t("rv.queue")} onclick={() => (showQueue = !showQueue)}>
        {#if showQueue}<PanelRightClose />{:else}<PanelRightOpen />{/if}
      </button>
    </div>

    <div class="center">
      {#if !queue.length}
        <div class="empty anim-up" data-tour="review-empty">
          <div class="empty-icon"><Coffee /></div>
          <h3>{t("rv.empty.title")}</h3>
          <p>{app.words.length ? t("rv.empty.text", { when: relDay(nextDue) }) : t("rv.empty.never")}</p>
          <div class="row" style="margin-top:6px">
            {#if app.words.length}
              <button class="btn btn-primary" onclick={() => go("practice")}><Dumbbell />{t("rv.empty.practice")}</button>
            {/if}
            <button class="btn" onclick={() => openEditor()}><Plus />{t("nav.add")}</button>
          </div>
        </div>
      {:else if done}
        <div class="finish anim-up" data-tour="review-finish">
          <div class="confetti"><PartyPopper /></div>
          <h2>{t("rv.done.title")}</h2>
          <p>{t("rv.done.text", { n: fmtNum(answers.length), h: hard })}</p>
          <div class="row" style="margin-top:10px">
            <button class="btn btn-primary btn-lg" onclick={() => go("today")}><House />{t("rv.done.home")}</button>
            {#if hard}<button class="btn btn-lg" onclick={practiceHard}><Dumbbell />{t("rv.done.practice")}</button>{/if}
            {#if app.due.length}<button class="btn btn-lg" onclick={restartWithDue}><RotateCw />{t("today.due.start")} ({app.due.length})</button>{/if}
          </div>
        </div>
      {:else if card}
        {#key queue[index] + ":" + index}
          {#snippet cardTools()}
            <!-- on each face, so the buttons turn away with their side instead of floating over the flip -->
            <div class="tools">
              <button class="icon-btn" data-tip={t("common.speak") + " · S"} onclick={(e) => { e.stopPropagation(); say(); }}><Volume2 /></button>
              <button class="icon-btn" data-tip={t("rv.edit") + " · E"} onclick={(e) => { e.stopPropagation(); openEditor(card); }}><Pencil /></button>
              {#if flipped}<button class="icon-btn" data-tip={t("wa.ask")} aria-label={t("wa.ask")} onclick={(e) => { e.stopPropagation(); askAssistant(card); }}><BotMessageSquare /></button>{/if}
            </div>
          {/snippet}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="card-wrap anim-up" data-tour="card" onclick={flip}>
            <div class="flash {turn}" class:flipped onanimationend={(e) => { if (e.target === e.currentTarget) turned(); }}>
              <div class="face frontf">
                {@render cardTools()}
                {#if againIds.has(card.id) && queue.indexOf(card.id) !== index}<span class="badge warn again-b">{t("rv.again")}</span>{/if}
                <span class="ask">{front === "german" ? t("rv.whatMeans") : t("rv.whatGerman")}</span>
                {#if front === "german"}
                  <div class="word">
                    {#if card.article !== "none"}<span class="t-{card.article}">{card.article}</span>{/if}
                    {card.word}
                  </div>
                {:else}
                  <div class="word meaning">{card.translation}</div>
                {/if}
                <span class="tap">{t("rv.tapToFlip")}</span>
              </div>
              <div class="face backf">
                {@render cardTools()}
                <div class="word sm">
                  {#if card.article !== "none"}<span class="t-{card.article}">{card.article}</span>{/if}
                  {card.word}
                </div>
                <div class="meaning-b selectable">{card.translation}</div>
                {#if card.sentence}
                  <div class="block ex">
                    <span class="label">{t("rv.example")}</span><p class="selectable sent">„{card.sentence}“</p>
                    <button class="icon-btn copy" class:done={copied} data-tip={copied ? t("common.copied") : t("common.copy")} aria-label={t("common.copy")} onclick={copySentence}>
                      {#if copied}<Check />{:else}<Copy />{/if}
                    </button>
                  </div>
                {/if}
                {#if card.grammarInfo}
                  <div class="block"><span class="label">{t("rv.grammar")}</span><p class="selectable">{card.grammarInfo}</p></div>
                {/if}
                <div class="cats">{#each card.category as c (c)}<span class="badge">{catName(c)}</span>{/each}</div>
              </div>
            </div>
          </div>
        {/key}

        <div class="grades" data-tour="grades" class:open={flipped}>
          {#if flipped && preview}
            {#each GRADES as gr (gr.g)}
              {@const Icon = gr.icon}
              <button class="grade {gr.cls}" onclick={() => grade(gr.g)} disabled={busy}>
                <Icon />
                <span class="gl">{t(gr.key)}</span>
                <span class="gi">{days(preview[gr.g])}</span>
                <span class="kbd">{gr.g}</span>
              </button>
            {/each}
          {:else}
            <button class="btn btn-primary btn-lg show" onclick={flip}>{t("rv.show")}<span class="kbd light">Space</span></button>
          {/if}
        </div>
        <div class="keys">{t("rv.keys")}</div>
      {/if}
    </div>
  </div>

  {#if showQueue && queue.length && !done}
    {#if isPhone()}
      <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
      <div class="page-shade" onclick={() => (showQueue = false)}></div>
    {/if}
    <aside class="queue" data-tour="queue">
      <div class="qh"><ListOrdered /><strong class="grow">{t("rv.queue")}</strong><span class="badge info">{left}</span>{#if isPhone()}<button class="icon-btn" aria-label={t("common.close")} onclick={() => (showQueue = false)}><X /></button>{/if}</div>
      <p class="hint qhint">{t("rv.queueHint")}</p>
      <div class="ql">
        {#each queue as id, i (id + ":" + i)}
          {#if i >= index}
            {@const w = byId.get(id)}
            {@const p = w ? learnPercent(w) : 0}
            {#if w}
              <button class="qi" class:cur={i === index} onclick={() => jump(i)}>
                <span class="art {w.article}">{w.article === "none" ? "—" : w.article}</span>
                <span class="grow ellipsis">{w.word}</span>
                {#if app.prefs.queueProgress === "percent"}
                  <span class="pct" class:full={p === 100} class:zero={p === 0}>
                    <svg viewBox="0 0 16 16" aria-hidden="true"><circle class="tr" cx="8" cy="8" r="6" /><circle class="fg" cx="8" cy="8" r="6" pathLength="100" stroke-dasharray="{p} 100" /></svg>
                    <b>{p}%</b>
                  </span>
                {:else}
                  <span class="mini-bar"><i style="width:{p}%"></i></span>
                {/if}
              </button>
            {/if}
          {/if}
        {/each}
      </div>
    </aside>
  {/if}
</div>

<style>
  .review { height: 100%; display: flex; min-height: 0; }
  .stage { flex: 1; display: flex; flex-direction: column; min-width: 0; }
  .top { display: flex; align-items: center; gap: 12px; padding: 14px 20px; border-bottom: 1px solid var(--border); }
  .prog { display: flex; align-items: center; gap: 12px; font-size: 11.5px; }
  .prog .bar { flex: 1; max-width: 420px; }
  .center { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: safe center; gap: 18px; padding: 20px 28px 16px; overflow-y: auto; }
  .card-wrap { width: min(640px, 100%); position: relative; perspective: 1400px; cursor: default; }
  /* both faces share one grid cell: the card is as tall as its longer side, so the back never needs a scroll bar */
  .flash { position: relative; display: grid; min-height: 330px; transform-style: preserve-3d; }
  /* at rest the card is flat (no 3D layer): text stays sharp and nothing is left for the GPU to redraw wrongly */
  .flash.flipped:not(.to-back):not(.to-front) .frontf { visibility: hidden; }
  .flash.flipped:not(.to-back):not(.to-front) .backf { transform: none; }
  /* while turning, the two sides are kept a hair apart so the GPU never mixes them up */
  .flash.to-back .frontf, .flash.to-front .frontf { transform: translateZ(1px); }
  .flash.to-back .backf, .flash.to-front .backf { transform: rotateY(180deg) translateZ(1px); }
  /* the flip: the card lifts a little as it turns, swings a few degrees past and settles */
  .flash.to-back { animation: toBack 0.62s both; }
  .flash.to-front { animation: toFront 0.62s both; }
  @keyframes toBack {
    0% { transform: rotateY(0deg) scale(1); animation-timing-function: cubic-bezier(0.45, 0, 0.55, 1); }
    50% { transform: rotateY(96deg) scale(1.03); animation-timing-function: cubic-bezier(0.3, 0, 0.3, 1); }
    82% { transform: rotateY(185deg) scale(1.005); animation-timing-function: cubic-bezier(0.4, 0, 0.4, 1); }
    100% { transform: rotateY(180deg) scale(1); }
  }
  @keyframes toFront {
    0% { transform: rotateY(180deg) scale(1); animation-timing-function: cubic-bezier(0.45, 0, 0.55, 1); }
    50% { transform: rotateY(84deg) scale(1.03); animation-timing-function: cubic-bezier(0.3, 0, 0.3, 1); }
    82% { transform: rotateY(-5deg) scale(1.005); animation-timing-function: cubic-bezier(0.4, 0, 0.4, 1); }
    100% { transform: rotateY(0deg) scale(1); }
  }
  .face {
    grid-area: 1 / 1; position: relative; min-width: 0; backface-visibility: hidden; -webkit-backface-visibility: hidden; border-radius: 18px; border: 1px solid var(--border-strong);
    background: var(--card-face); box-shadow: var(--shadow-sm); padding: 28px 34px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; text-align: center;
  }
  .card-wrap:hover .face { border-color: color-mix(in srgb, var(--accent) 40%, var(--border-strong)); }
  .backf { transform: rotateY(180deg); padding-top: 34px; padding-bottom: 26px; }
  .ask { position: absolute; top: 18px; left: 0; right: 0; font-size: 11.5px; color: var(--text-muted); font-weight: 500; letter-spacing: 0.02em; }
  .again-b { position: absolute; top: 14px; right: 16px; }
  .tap { position: absolute; bottom: 16px; font-size: 11px; color: var(--text-muted); }
  .word { font-family: var(--font-display); font-size: 42px; font-weight: 700; letter-spacing: -0.025em; line-height: 1.15; word-break: break-word; }
  .word span { margin-right: 6px; }
  .word.meaning { font-size: 30px; }
  .word.sm { font-size: 26px; }
  .meaning-b { font-size: 19px; font-weight: 600; color: var(--text-primary); margin-bottom: 6px; }
  .block { width: 100%; max-width: 500px; text-align: left; padding: 10px 14px; border-radius: 10px; background: var(--bg-hover); display: flex; flex-direction: column; gap: 3px; }
  .block p { font-size: 13.5px; line-height: 1.5; }
  .sent { font-style: italic; }
  .ex { position: relative; padding-right: 40px; }
  .copy { position: absolute; top: 6px; right: 6px; width: 28px; height: 28px; opacity: 0; transition: opacity 0.14s var(--ease); }
  .copy :global(svg) { width: 14px; height: 14px; }
  .ex:hover .copy, .copy:focus-visible, .copy.done { opacity: 1; }
  .copy.done { color: var(--sage, var(--success)); }
  .cats { display: flex; gap: 5px; flex-wrap: wrap; justify-content: center; margin-top: 4px; }
  .tools { position: absolute; top: 12px; left: 12px; display: flex; gap: 2px; z-index: 2; }
  .grades { width: min(640px, 100%); display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; min-height: 74px; }
  .grades:not(.open) { display: flex; justify-content: center; align-items: flex-start; }
  .show { min-width: 220px; }
  .grade {
    position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; height: 74px; border-radius: 12px; cursor: default;
    border: 1px solid var(--border-strong); background: var(--btn-grad); box-shadow: var(--btn-inset); transition: all 0.16s var(--ease); animation: popIn 0.2s var(--ease) both;
  }
  .grade:nth-child(2) { animation-delay: 30ms; } .grade:nth-child(3) { animation-delay: 60ms; } .grade:nth-child(4) { animation-delay: 90ms; }
  .grade :global(svg) { width: 18px; height: 18px; }
  .gl { font-weight: 600; font-size: 13px; }
  .gi { font-size: 11px; color: var(--text-muted); }
  .grade .kbd { position: absolute; top: 6px; right: 6px; }
  .grade:hover:not(:disabled) { background: var(--bg-hover); }
  .again :global(svg), .again .gl { color: var(--danger); }
  .again:hover:not(:disabled) { border-color: var(--danger); background: var(--danger-soft); }
  .hard :global(svg), .hard .gl { color: var(--amber); }
  .hard:hover:not(:disabled) { border-color: var(--amber); background: var(--amber-soft); }
  .good :global(svg), .good .gl { color: var(--accent-text); }
  .good:hover:not(:disabled) { border-color: var(--accent); background: var(--accent-soft); }
  .easy :global(svg), .easy .gl { color: var(--sage); }
  .easy:hover:not(:disabled) { border-color: var(--sage); background: var(--sage-soft); }
  .kbd.light { background: rgba(255, 255, 255, 0.16); border-color: rgba(255, 255, 255, 0.2); color: rgba(255, 255, 255, 0.85); margin-left: 6px; }
  .keys { font-size: 11px; color: var(--text-muted); }
  .finish { text-align: center; display: flex; flex-direction: column; align-items: center; gap: 8px; }
  .finish h2 { font-family: var(--font-display); font-size: 26px; font-weight: 700; letter-spacing: -0.02em; }
  .finish p { color: var(--text-secondary); }
  .confetti { width: 72px; height: 72px; border-radius: 22px; display: grid; place-items: center; background: var(--sage-soft); color: var(--sage); margin-bottom: 8px; animation: popIn 0.5s var(--ease); }
  .confetti :global(svg) { width: 34px; height: 34px; }
  .queue { width: 250px; flex-shrink: 0; border-left: 1px solid var(--border); background: var(--bg-sidebar); display: flex; flex-direction: column; min-height: 0; }
  .qh { display: flex; align-items: center; gap: 8px; padding: 14px 14px 4px; font-size: 12.5px; }
  .qh :global(svg) { width: 15px; height: 15px; color: var(--text-muted); }
  .qhint { padding: 0 14px 8px; }
  .ql { flex: 1; overflow-y: auto; padding: 0 0 10px 6px; scrollbar-gutter: stable; }
  .qi { width: 100%; display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 8px; border: none; border-radius: 6px; background: none; cursor: default; font-size: 12.5px; color: var(--text-secondary); text-align: left; }
  .qi:hover { background: var(--bg-hover); color: var(--text-primary); }
  .qi.cur { background: var(--accent-soft); color: var(--text-primary); font-weight: 600; }
  .qi .art { min-width: 28px; height: 18px; font-size: 10px; }
  .mini-bar { width: 32px; height: 4px; border-radius: 4px; background: var(--bg-hover); overflow: hidden; }
  .mini-bar i { display: block; height: 100%; background: var(--sage); }
  /* percent view: a small ring and the number (blue while learning, green once learned) */
  .pct { display: inline-flex; align-items: center; justify-content: flex-end; gap: 5px; min-width: 48px; font-size: 11px; font-variant-numeric: tabular-nums; color: var(--text-muted); }
  .pct svg { width: 14px; height: 14px; transform: rotate(-90deg); flex: none; }
  .pct circle { fill: none; stroke-width: 2.4; }
  .pct .tr { stroke: var(--bg-hover); }
  .pct .fg { stroke: var(--accent); stroke-linecap: round; transition: stroke-dasharray 0.3s var(--ease); }
  .pct.zero .fg { display: none; }
  .pct b { font-weight: 600; min-width: 28px; text-align: right; }
  .pct.full .fg { stroke: var(--sage); }
  .pct.full b { color: var(--sage); }
  .qi.cur .pct b { color: var(--text-primary); }
  .qi.cur .pct.full b { color: var(--sage); }
  .qi:hover .pct .tr, .qi.cur .pct .tr { stroke: color-mix(in srgb, var(--text-muted) 30%, transparent); }
  .spin-once { display: inline-flex; }
  .spin-once.go { animation: shufSpin 0.45s var(--ease); }
  @keyframes shufSpin { 0% { transform: rotate(0) scale(1); } 40% { transform: rotate(-14deg) scale(0.86); } 100% { transform: rotate(0) scale(1); } }
</style>
