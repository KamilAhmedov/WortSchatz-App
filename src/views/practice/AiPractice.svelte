<script lang="ts">
  /* Translate sentences built from your own words; sentences arrive in chunks of five. */
  import { Lightbulb, Eye, Sparkles, ArrowRight, LoaderCircle, CircleCheck, CircleX, CircleAlert, RefreshCw, GitCompare, Volume2, Flag } from "@lucide/svelte";
  import { onDestroy, tick, untrack } from "svelte";
  import AiGate from "../../components/AiGate.svelte";
  import { app } from "../../lib/store.svelte";
  import { t, i18n } from "../../lib/i18n/index.svelte";
  import { aiErrorText, askJson, withFallback } from "../../lib/ai";
  import { autoHints, evalPrompt, meaningLang, pairPractice, practicePrompt, PRACTICE_SYSTEM, readPractice, wordDiff, type DiffPart, type PracticeItem } from "../../lib/prompts";
  import { speak } from "../../lib/speech";
  import type { Word } from "../../lib/types";

  let { words, level, onanswer, onend }: { words: Word[]; level: string; onanswer: (w: Word, ok: boolean) => void; onend: () => void } = $props();

  const lang = meaningLang(app.prefs.meaningLang, i18n.lang);
  let items = $state<(PracticeItem & { word: Word })[]>([]);
  let loading = $state(true);
  let more = $state(false);
  let error = $state("");
  let i = $state(0);
  let answer = $state("");
  let hintN = $state(0);
  let evaluating = $state(false);
  let fb = $state<null | { status: "correct" | "partial" | "wrong"; failed?: boolean; message: string; correctVersion: string }>(null);
  let diff = $state<DiffPart[] | null>(null);
  let revealed = $state(false);
  let attempt = $state(0);
  let alive = true;
  let inputEl: HTMLTextAreaElement | undefined = $state();

  const cur = $derived(items[i]);
  // a word the AI wrote no sentence for is not counted once everything has arrived
  const totalN = $derived(more ? Math.max(words.length, items.length) : items.length);
  const hints = $derived(cur ? [...cur.hints, ...autoHints(cur.sentenceDe, t)] : []);

  async function load() {
    loading = true;
    error = "";
    items = [];
    i = 0;
    const chunks: Word[][] = [];
    for (let k = 0; k < words.length; k += 5) chunks.push(words.slice(k, k + 5));
    for (let c = 0; c < chunks.length; c++) {
      if (!alive) return;
      try {
        const raw = await withFallback("practice", (p, model) =>
          askJson(p, { system: PRACTICE_SYSTEM, user: practicePrompt(chunks[c], level, lang), model, temperature: 0.5, maxTokens: 3000 }),
        );
        if (!alive) return;
        const got = pairPractice(readPractice(raw), chunks[c]);
        if (c === 0 && !got.length) {
          error = t("aip.badResult");
          loading = false;
          return;
        }
        items = [...items, ...got];
        if (c === 0) {
          loading = false;
          more = chunks.length > 1;
          tick().then(() => inputEl?.focus());
        }
      } catch (e) {
        if (c === 0) {
          error = aiErrorText(e);
          loading = false;
          return;
        }
        break; // keep playing with what arrived
      }
    }
    more = false;
  }

  // starts as soon as AI can be used: opened offline, it begins when the connection is back
  let started = false;
  $effect(() => {
    if (started || !app.online || !app.hasAiKey) return;
    started = true;
    untrack(load);
  });
  onDestroy(() => (alive = false));

  async function evaluate() {
    if (!answer.trim() || !cur || evaluating || fb || revealed) return;
    evaluating = true;
    let graded = false;
    try {
      const r = await withFallback("practice", (p, model) =>
        askJson(p, { system: PRACTICE_SYSTEM, user: evalPrompt(cur, answer, lang), model, temperature: 0.1, maxTokens: 700 }),
      );
      if (!alive) return;
      graded = true;
      const status = ["correct", "partial", "wrong"].includes(r?.status) ? r.status : "partial";
      fb = { status, message: typeof r?.message === "string" ? r.message : "", correctVersion: typeof r?.correctVersion === "string" && r.correctVersion ? r.correctVersion : cur.sentenceDe };
    } catch (e) {
      fb = { status: "partial", failed: true, message: t("aip.evalFailed", { err: aiErrorText(e) }), correctVersion: cur.sentenceDe };
    } finally {
      evaluating = false;
    }
    if (!alive) return;
    // no connection or no quota is not the learner's mistake: such an answer is not counted
    if (graded) onanswer(cur.word, fb!.status === "correct");
    diff = wordDiff(answer, fb!.correctVersion);
  }

  function selfCheck() {
    if (!cur) return;
    diff = wordDiff(answer, cur.sentenceDe);
  }

  function reveal() {
    if (!cur || evaluating) return;
    revealed = true;
    if (!fb) onanswer(cur.word, false);
  }

  function nextItem() {
    if (i + 1 >= items.length) {
      if (!more) onend();
      return;
    }
    i++;
    answer = "";
    hintN = 0;
    fb = null;
    diff = null;
    revealed = false;
    tick().then(() => inputEl?.focus());
  }

  function key(e: KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (fb || revealed) nextItem();
      else evaluate();
    }
  }

  const done = $derived(!!fb || revealed);
</script>

<AiGate>
  {#if loading}
    <div class="card card-pad loading anim-up">
      <div class="spark"><Sparkles /></div>
      <p>{t("aip.loading")}</p>
      <div class="skel" style="height:22px;width:70%"></div>
      <div class="skel" style="height:14px;width:45%"></div>
    </div>
  {:else if error}
    <div class="alert bad anim-pop">
      <CircleAlert /><span class="grow">{error}</span>
      <button class="btn btn-sm" onclick={() => { attempt++; load(); }}><RefreshCw />{t("common.retry")}</button>
    </div>
  {:else if cur}
    <div class="steps">
      <div class="bar"><i style="width:{(i / Math.max(1, totalN)) * 100}%"></i></div>
      <span class="muted tabular">{t("aip.sentence", { i: i + 1, n: totalN })}</span>
    </div>
    {#key i}
      <div class="card sent anim-up">
        <span class="ask">{t("aip.translate")}</span>
        <p class="l1 selectable">
          {#if cur.words.length}
            {#each cur.words as wd, k (k)}<span class="wd" data-tip={wd.de} data-tip-pos="top">{wd.l1}</span>{" "}{/each}
          {:else}{cur.sentenceL1}{/if}
        </p>
        {#if cur.words.length}<span class="hint">{t("aip.hoverHint")}</span>{/if}
        <span class="target badge info">{cur.word.article !== "none" ? cur.word.article + " " : ""}{cur.word.word}</span>
      </div>
    {/key}

    <div class="answer">
      <textarea class="textarea" bind:this={inputEl} bind:value={answer} rows="2" placeholder={t("aip.answerPh")} disabled={done} readonly={evaluating} onkeydown={key} spellcheck="false"></textarea>
    </div>

    {#if hintN > 0}
      <div class="hints anim-pop">
        {#each hints.slice(0, hintN) as h, k (k)}<div class="h"><Lightbulb />{h}</div>{/each}
      </div>
    {/if}

    {#if fb}
      <div class="fb {fb.status} anim-pop">
        {#if fb.status === "correct"}<CircleCheck />{:else if fb.status === "partial"}<CircleAlert />{:else}<CircleX />{/if}
        <div class="grow">
          {#if !fb.failed}<strong>{t(`aip.${fb.status}`)}</strong>{/if}
          {#if fb.message}<p class="selectable">{fb.message}</p>{/if}
        </div>
      </div>
    {/if}
    {#if fb || revealed}
      <div class="right card anim-pop">
        <span class="label">{t("aip.expected")}</span>
        <div class="row">
          <p class="selectable grow de">{fb?.correctVersion ?? cur.sentenceDe}</p>
          <button class="icon-btn" aria-label={t("common.speak")} onclick={() => speak(fb?.correctVersion ?? cur.sentenceDe)}><Volume2 /></button>
        </div>
      </div>
    {/if}
    {#if diff}
      <div class="diff anim-pop">
        {#each diff as d, k (k)}
          <span class="dp {d.kind}" data-tip-pos="top" data-tip={d.kind === "case" ? `${t("aip.diff.case")}: ${d.right}` : t(`aip.diff.${d.kind === "ok" ? "ok" : d.kind}`)}>{d.kind === "case" ? d.right : d.word}</span>
        {/each}
        <div class="legend hint"><span class="dp ok">{t("aip.diff.ok")}</span><span class="dp case">{t("aip.diff.case")}</span><span class="dp missing">{t("aip.diff.missing")}</span><span class="dp extra">{t("aip.diff.extra")}</span></div>
      </div>
    {/if}

    <div class="acts">
      {#if !done}
        <button class="btn" onclick={() => (hintN = Math.min(hints.length, hintN + 1))} disabled={hintN >= hints.length}>
          <Lightbulb />{hintN ? t("aip.hintN", { i: hintN, n: hints.length }) : t("aip.hint")}
        </button>
        <button class="btn btn-ghost" onclick={reveal} disabled={evaluating}><Eye />{t("aip.reveal")}</button>
        <span class="grow"></span>
        <button class="btn" onclick={selfCheck} disabled={!answer.trim()}><GitCompare />{t("aip.selfCheck")}</button>
        <button class="btn btn-primary" onclick={evaluate} disabled={!answer.trim() || evaluating || !app.online}>
          {#if evaluating}<LoaderCircle class="spin" />{:else}<Sparkles />{/if}{t("aip.check")}
        </button>
      {:else}
        {#if more && i + 1 >= items.length}<span class="hint row"><LoaderCircle class="spin" />{t("aip.more")}</span>{/if}
        <span class="grow"></span>
        {#if i + 1 < items.length}
          <button class="btn btn-primary" onclick={nextItem}>{t("aip.next")}<ArrowRight /></button>
        {:else if !more}
          <button class="btn btn-primary" onclick={onend}><Flag />{t("aip.finish")}</button>
        {/if}
      {/if}
    </div>
  {/if}
</AiGate>

<style>
  .loading { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 40px; text-align: center; color: var(--text-secondary); }
  .spark { width: 48px; height: 48px; border-radius: 14px; display: grid; place-items: center; background: var(--violet-soft); color: var(--violet); animation: pulse 1.8s ease-in-out infinite; }
  .spark :global(svg) { width: 22px; height: 22px; }
  .steps { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; font-size: 12px; }
  .steps .bar { flex: 1; }
  .sent { position: relative; padding: 34px 26px 22px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 8px; background: var(--card-face); border-radius: 10px; }
  .ask { position: absolute; top: 12px; font-size: 11.5px; color: var(--text-muted); font-weight: 500; }
  .target { position: absolute; top: 10px; right: 12px; }
  .l1 { font-size: 21px; font-weight: 600; line-height: 1.5; }
  .wd { border-bottom: 1px dashed var(--border-strong); cursor: help; }
  .wd:hover { color: var(--accent-text); border-color: var(--accent); }
  .answer { margin-top: 14px; }
  .answer .textarea { font-size: 15px; min-height: 64px; }
  .hints { display: flex; flex-direction: column; gap: 6px; margin-top: 10px; }
  .h { display: flex; gap: 8px; align-items: flex-start; font-size: 12.5px; padding: 8px 11px; border-radius: 8px; background: var(--amber-soft); }
  .h :global(svg) { width: 14px; height: 14px; color: var(--amber); margin-top: 2px; }
  .fb { display: flex; gap: 10px; align-items: flex-start; margin-top: 12px; padding: 12px 14px; border-radius: 10px; }
  .fb :global(svg) { width: 19px; height: 19px; margin-top: 1px; }
  .fb p { font-size: 12.8px; margin-top: 2px; color: var(--text-secondary); line-height: 1.5; }
  .fb.correct { background: var(--sage-soft); } .fb.correct :global(svg) { color: var(--sage); }
  .fb.partial { background: var(--amber-soft); } .fb.partial :global(svg) { color: var(--amber); }
  .fb.wrong { background: var(--danger-soft); } .fb.wrong :global(svg) { color: var(--danger); }
  .right { margin-top: 10px; padding: 10px 14px; display: flex; flex-direction: column; gap: 4px; }
  .de { font-size: 15px; font-weight: 600; }
  .diff { margin-top: 10px; display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
  .dp { padding: 2px 7px; border-radius: 5px; font-size: 13px; font-weight: 500; }
  .dp.ok { background: var(--sage-soft); color: var(--sage); }
  .dp.case { background: var(--amber-soft); color: var(--amber); }
  .dp.missing { background: var(--accent-soft); color: var(--accent-text); border: 1px dashed var(--accent); }
  .dp.extra { background: var(--danger-soft); color: var(--danger); text-decoration: line-through; }
  .legend { width: 100%; display: flex; gap: 6px; margin-top: 4px; }
  .legend .dp { font-size: 10.5px; }
  .acts { display: flex; align-items: center; gap: 8px; margin-top: 14px; }
  .acts .hint :global(svg) { width: 13px; height: 13px; }
</style>
