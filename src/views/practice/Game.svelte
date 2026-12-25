<script lang="ts">
  /* Classic mix, time attack and multiple choice: one card at a time. */
  import { Check, X, Volume2, SkipForward, Timer } from "@lucide/svelte";
  import { onMount, tick, untrack } from "svelte";
  import { app } from "../../lib/store.svelte";
  import { t, catName } from "../../lib/i18n/index.svelte";
  import { shuffle, fullWord } from "../../lib/util";
  import { editDistance } from "../../lib/search";
  import { speak } from "../../lib/speech";
  import { foldGerman, sameMeaning, type Mode } from "./types";
  import type { Article, Word } from "../../lib/types";

  let { mode, words, onanswer, onend }: { mode: Mode; words: Word[]; onanswer: (w: Word, ok: boolean) => void; onend: () => void } = $props();

  type Kind = "article" | "type" | "quiz";
  let deck = $state<Word[]>(untrack(() => [...words]));
  let i = $state(0);
  let kind = $state<Kind>("article");
  let options = $state<string[]>([]);
  let input = $state("");
  let feedback = $state<null | { ok: boolean; almost?: boolean; answer: string; picked?: string }>(null);
  let timeLeft = $state(60);
  let inputEl: HTMLInputElement | undefined = $state();
  let timer: ReturnType<typeof setInterval> | undefined;
  let next: ReturnType<typeof setTimeout> | undefined;

  const w = $derived(deck[i]);
  const ARTS: Exclude<Article, "none">[] = ["der", "die", "das"];

  function setup() {
    if (!w) return;
    input = "";
    if (mode === "time_attack") kind = "article";
    else if (mode === "quiz") {
      kind = "quiz";
      const seen = new Set([w.translation.trim().toLowerCase()]);
      const wrong: string[] = [];
      for (const x of shuffle(app.words)) {
        const m = x.translation.trim();
        if (!m || seen.has(m.toLowerCase())) continue;
        seen.add(m.toLowerCase());
        wrong.push(m);
        if (wrong.length === 3) break;
      }
      options = shuffle([w.translation, ...wrong]);
    } else kind = w.article === "none" ? "type" : Math.random() > 0.5 ? "article" : "type";
    if (kind === "type") tick().then(() => inputEl?.focus());
  }

  onMount(() => {
    setup();
    if (mode === "time_attack") {
      timer = setInterval(() => {
        timeLeft -= 1;
        if (timeLeft <= 0) {
          clearInterval(timer);
          clearTimeout(next);
          onend();
        }
      }, 1000);
    }
    return () => {
      clearInterval(timer);
      clearTimeout(next);
    };
  });

  function advance() {
    feedback = null;
    if (i + 1 < deck.length) i++;
    else if (mode === "time_attack") {
      deck = shuffle(words);
      i = 0;
    } else return onend();
    setup();
  }

  function resolve(ok: boolean, answer: string, extra: { almost?: boolean; picked?: string } = {}) {
    if (feedback || !w) return;
    feedback = { ok, answer, ...extra };
    onanswer(w, ok);
    const delay = mode === "time_attack" ? (ok ? 280 : 700) : ok ? 750 : 1700;
    next = setTimeout(advance, delay);
  }

  function chooseArticle(a: string) {
    resolve(a === w.article, fullWord(w), { picked: a });
  }
  function chooseOption(o: string) {
    resolve(o === w.translation, w.translation, { picked: o });
  }
  function checkTyped() {
    if (!input.trim() || feedback) return;
    const given = foldGerman(input);
    const full = foldGerman(fullWord(w));
    const bare = foldGerman(w.word);
    // another word of the list with exactly this meaning is a right answer too (only the meaning was shown)
    const other = app.words.some((x) => sameMeaning(x, w) && (given === foldGerman(x.word) || given === foldGerman(fullWord(x))));
    const ok = given === full || given === bare || other;
    const almost = !ok && bare.length >= 5 && Math.min(editDistance(given, bare, 2), editDistance(given, full, 2)) === 1;
    resolve(ok, fullWord(w), { almost });
  }
  function skip() {
    resolve(false, fullWord(w));
  }
  function insert(ch: string) {
    if (!inputEl) return;
    const s = inputEl.selectionStart ?? input.length;
    const e = inputEl.selectionEnd ?? input.length;
    input = input.slice(0, s) + ch + input.slice(e);
    tick().then(() => {
      inputEl?.focus();
      inputEl?.setSelectionRange(s + 1, s + 1);
    });
  }

  function keys(e: KeyboardEvent) {
    if (app.editor.open || app.paletteOpen) return;
    // the Enter that checked a typed answer must not also skip the feedback; a held key must not answer twice
    if (e.defaultPrevented || e.repeat) return;
    if (feedback) {
      if (e.key === "Enter" && mode !== "time_attack") {
        e.preventDefault();
        clearTimeout(next);
        advance();
      }
      return;
    }
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (kind === "article" && ["1", "2", "3"].includes(e.key)) chooseArticle(ARTS[Number(e.key) - 1]);
    else if (kind === "quiz" && ["1", "2", "3", "4"].includes(e.key)) options[Number(e.key) - 1] && chooseOption(options[Number(e.key) - 1]);
  }
</script>

<svelte:window onkeydown={keys} />

{#if mode === "time_attack"}
  <div class="clock" class:low={timeLeft <= 10}>
    <Timer /><span class="tabular">{t("pr.seconds", { s: timeLeft })}</span>
    <div class="bar"><i style="width:{(timeLeft / 60) * 100}%"></i></div>
  </div>
{:else}
  <div class="steps"><div class="bar"><i style="width:{(i / deck.length) * 100}%"></i></div><span class="tabular muted">{i + 1} / {deck.length}</span></div>
{/if}

{#if w}
  {#key i + ":" + deck.length}
    <div class="qcard card anim-up" class:ok={feedback?.ok} class:bad={feedback && !feedback.ok} class:shake={feedback && !feedback.ok}>
      {#if kind === "article"}
        <span class="ask">{t("pr.q.article")}</span>
        <div class="big">{w.word}</div>
        <div class="sub">{w.translation}</div>
      {:else if kind === "quiz"}
        <span class="ask">{t("pr.q.meaning")}</span>
        <div class="big">{#if w.article !== "none"}<span class="t-{w.article}">{w.article}</span>{" "}{/if}{w.word}</div>
      {:else}
        <span class="ask">{t("pr.q.type")}</span>
        <div class="big meaning">{w.translation}</div>
        {#if w.category.length}<div class="sub">{w.category.map(catName).join(" · ")}</div>{/if}
      {/if}
      <button class="icon-btn spk" aria-label={t("common.speak")} onclick={() => speak(fullWord(w))} disabled={kind === "type" && !feedback}><Volume2 /></button>
    </div>

    {#if kind === "article"}
      <div class="arts">
        {#each ARTS as a, k (a)}
          <button class="artb {a}" class:right={feedback && w.article === a} class:wrongp={feedback && !feedback.ok && feedback.picked === a} onclick={() => chooseArticle(a)} disabled={!!feedback}>
            {a}<span class="kbd">{k + 1}</span>
          </button>
        {/each}
      </div>
    {:else if kind === "quiz"}
      <div class="opts">
        {#each options as o, k (o)}
          <button class="opt" class:right={feedback && o === w.translation} class:wrongp={feedback && !feedback.ok && feedback.picked === o} onclick={() => chooseOption(o)} disabled={!!feedback}>
            <span class="kbd">{k + 1}</span><span class="grow">{o}</span>
          </button>
        {/each}
      </div>
    {:else}
      <div class="typer">
        <input class="input big" bind:this={inputEl} bind:value={input} placeholder={t("pr.typePh")} disabled={!!feedback} spellcheck="false" autocomplete="off"
          onkeydown={(e) => e.key === "Enter" && (e.preventDefault(), checkTyped())} />
        <div class="row">
          <div class="uml">{#each ["ä", "ö", "ü", "ß"] as ch (ch)}<button class="btn btn-sm" onclick={() => insert(ch)} disabled={!!feedback}>{ch}</button>{/each}</div>
          <span class="grow"></span>
          <button class="btn btn-ghost" onclick={skip} disabled={!!feedback}><SkipForward />{t("pr.skip")}</button>
          <button class="btn btn-primary" onclick={checkTyped} disabled={!!feedback || !input.trim()}><Check />{t("pr.check")}</button>
        </div>
      </div>
    {/if}

    {#if feedback}
      <div class="fb anim-pop" class:ok={feedback.ok}>
        {#if feedback.ok}<Check />{t("pr.correct")}{:else}<X />{feedback.almost ? t("pr.almost", { a: feedback.answer }) : t("pr.wrong", { a: feedback.answer })}{/if}
      </div>
    {:else if kind !== "type"}
      <div class="fb hint">{t("pr.keysChoice", { n: kind === "article" ? 3 : 4 })}</div>
    {/if}
  {/key}
{/if}

<style>
  .steps, .clock { display: flex; align-items: center; gap: 10px; margin-bottom: 16px; font-size: 12px; }
  .steps .bar, .clock .bar { flex: 1; }
  .clock { font-weight: 700; color: var(--amber); }
  .clock :global(svg) { width: 16px; height: 16px; }
  .clock .bar > i { background: var(--amber); transition: width 1s linear; }
  .clock.low { color: var(--danger); }
  .clock.low .bar > i { background: var(--danger); }
  .clock.low :global(svg) { animation: pulse 0.8s ease-in-out infinite; }
  .qcard { position: relative; min-height: 200px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 34px 28px; text-align: center; background: var(--card-face); border-radius: 10px; transition: border-color 0.2s, box-shadow 0.2s; }
  .qcard.ok { border-color: var(--sage); }
  .qcard.bad { border-color: var(--danger); }
  .ask { position: absolute; top: 16px; font-size: 11.5px; color: var(--text-muted); font-weight: 500; }
  .big { font-family: var(--font-display); font-size: 38px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.15; word-break: break-word; }
  .big.meaning { font-size: 28px; }
  .sub { color: var(--text-muted); font-size: 13px; }
  .spk { position: absolute; top: 12px; right: 12px; }
  .arts { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 14px; }
  .artb { position: relative; height: 64px; border-radius: 8px; font-size: 20px; font-weight: 700; cursor: default; border: 1px solid var(--border-strong); background: var(--btn-grad); box-shadow: var(--btn-inset); transition: all 0.15s var(--ease); }
  .artb .kbd { position: absolute; top: 6px; right: 6px; }
  .artb.der { color: var(--der); } .artb.die { color: var(--die); } .artb.das { color: var(--das); }
  .artb:hover:not(:disabled) { background: var(--bg-hover); }
  .artb.der:hover:not(:disabled), .artb.der.right { border-color: var(--der); background: var(--der-soft); }
  .artb.die:hover:not(:disabled), .artb.die.right { border-color: var(--die); background: var(--die-soft); }
  .artb.das:hover:not(:disabled), .artb.das.right { border-color: var(--das); background: var(--das-soft); }
  .artb.right { box-shadow: inset 0 0 0 1px currentColor; }
  .artb.wrongp { opacity: 0.45; text-decoration: line-through; }
  .artb:disabled { cursor: default; }
  .opts { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 14px; }
  .opt { display: flex; align-items: center; gap: 10px; min-height: 54px; padding: 10px 14px; border-radius: 8px; cursor: default; text-align: left; font-size: 13.5px; font-weight: 500; border: 1px solid var(--border-strong); background: var(--btn-grad); box-shadow: var(--btn-inset); transition: all 0.15s var(--ease); color: var(--text-primary); }
  .opt:hover:not(:disabled) { border-color: var(--accent); }
  .opt.right { border-color: var(--sage); background: var(--sage-soft); }
  .opt.wrongp { border-color: var(--danger); background: var(--danger-soft); }
  .opt:disabled { cursor: default; }
  .typer { display: flex; flex-direction: column; gap: 10px; margin-top: 14px; }
  .typer .input { text-align: center; font-weight: 600; font-size: 18px; height: 48px; }
  .uml { display: flex; gap: 4px; }
  .uml .btn { width: 32px; padding: 0; font-size: 14px; }
  .fb { display: flex; align-items: center; justify-content: center; gap: 8px; margin-top: 14px; min-height: 40px; padding: 0 14px; border-radius: 10px; font-weight: 600; font-size: 13.5px; background: var(--danger-soft); color: var(--danger); }
  .fb.ok { background: var(--sage-soft); color: var(--sage); }
  .fb.hint { background: none; color: var(--text-muted); font-weight: 500; font-size: 11.5px; }
  .fb :global(svg) { width: 17px; height: 17px; }
</style>
