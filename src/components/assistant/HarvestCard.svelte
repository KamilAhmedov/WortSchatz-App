<script lang="ts">
  /* Words from a text: pick candidates, let AI fill the picked ones, then add each with a click.
     The card stays in the conversation, so more words can be picked and added later. */
  import { Plus, Pencil, Check, LoaderCircle, Volume2, X, Sparkles, ListChecks } from "@lucide/svelte";
  import { tick } from "svelte";
  import { app, addWord, addedToast, openEditor, setPrefs, toastError } from "../../lib/store.svelte";
  import type { Word } from "../../lib/types";
  import { t, i18n } from "../../lib/i18n/index.svelte";
  import { aiErrorText, askJson, withFallback } from "../../lib/ai";
  import { fillBatchPrompt, readFillBatch, inList, FILL_BATCH, type FillItem } from "../../lib/assistantModes";
  import { meaningLang, SENTENCE_LEVELS, type SentenceLevel } from "../../lib/prompts";
  import { byId } from "../../lib/chat.svelte";
  import { fullWord } from "../../lib/util";
  import { speak } from "../../lib/speech";

  let { id }: { id: number } = $props();
  const h = $derived(byId(id)?.harvest);

  /** a word saved meanwhile (here, from the editor, anywhere) counts as in the list */
  const have = $derived(new Set((h?.candidates ?? []).filter((c) => inList(app.words, c)).map((c) => c.key)));
  const levels = $derived([...new Set((h?.candidates ?? []).map((c) => c.level).filter(Boolean))].sort());
  const shown = $derived((h?.candidates ?? []).filter((c) => !h?.levelFilter || c.level === h.levelFilter));
  const free = (key: string) => !!h && !have.has(key) && !h.added.includes(key);
  /** ticked, not in the list, not filled yet: what "Fill" would send */
  const toFill = $derived(h ? h.sel.filter((k) => free(k) && !h.filled[k]) : []);
  const ready = $derived(h ? h.candidates.filter((c) => h.filled[c.key] && free(c.key) && !h.dropped.includes(c.key)) : []);
  const pickable = $derived(shown.filter((c) => free(c.key)));
  /** a filled word is ticked while its card waits below; an unfilled one while it is chosen for filling */
  const on = (key: string) => !!h && free(key) && (h.filled[key] ? !h.dropped.includes(key) : h.sel.includes(key));
  const allOn = $derived(pickable.length > 0 && pickable.every((c) => on(c.key)));
  let readyEl: HTMLDivElement | undefined = $state();

  function setOn(key: string, v: boolean) {
    if (!h || !free(key) || on(key) === v) return;
    if (h.filled[key]) h.dropped = v ? h.dropped.filter((k) => k !== key) : [...h.dropped, key];
    else h.sel = v ? [...h.sel, key] : h.sel.filter((k) => k !== key);
  }
  function toggle(key: string) {
    setOn(key, !on(key));
  }
  function toggleAll() {
    const v = !allOn;
    for (const c of pickable) setOn(c.key, v);
  }
  function setLevel(l: SentenceLevel) {
    if (!h) return;
    h.level = l;
    if (app.prefs.sentenceLevel !== l) setPrefs({ sentenceLevel: l });
  }

  async function fill() {
    const h = byId(id)?.harvest;
    if (!h || h.filling || !toFill.length) return;
    h.filling = true;
    h.error = undefined;
    const lang = meaningLang(app.prefs.meaningLang, i18n.lang);
    const items: FillItem[] = h.candidates.filter((c) => toFill.includes(c.key)).map((c) => ({ word: c.word, article: c.article, sentence: c.sentence }));
    try {
      for (let i = 0; i < items.length; i += FILL_BATCH) {
        const chunk = items.slice(i, i + FILL_BATCH);
        const raw = await withFallback("addWord", (p, model) =>
          askJson(p, { user: fillBatchPrompt(chunk, lang, h.level, h.keepSentence), model, temperature: 0.3, maxTokens: 4000 }),
        );
        const got = readFillBatch(raw, chunk);
        h.filled = { ...h.filled, ...got };
        h.dropped = h.dropped.filter((k) => !got[k]);
        h.sel = h.sel.filter((k) => !got[k]);
      }
      tick().then(() => readyEl?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
    } catch (e) {
      h.error = aiErrorText(e);
    } finally {
      h.filling = false;
    }
  }

  /** adds one ready word; the toast (with Undo) is the caller's */
  async function addOne(key: string) {
    const h = byId(id)?.harvest;
    const a = h?.filled[key];
    if (!h || !a || !free(key)) return null;
    try {
      const w = await addWord(a);
      h.added = [...h.added, key];
      return w;
    } catch (e) {
      toastError(e);
      return null;
    }
  }
  /** Undo deletes the words again and gives their cards back */
  const undoAdds = (keys: string[]) => () => {
    const h = byId(id)?.harvest;
    if (h) h.added = h.added.filter((k) => !keys.includes(k));
  };
  async function add(key: string) {
    const w = await addOne(key);
    if (w) addedToast([w], undoAdds([key]));
  }
  async function addAll() {
    const done: Word[] = [];
    const keys: string[] = [];
    for (const c of [...ready]) {
      const w = await addOne(c.key);
      if (w) { done.push(w); keys.push(c.key); }
    }
    addedToast(done, undoAdds(keys));
  }
  const drop = (key: string) => setOn(key, false);
</script>

{#if h}
  <div class="card hv anim-pop">
    <div class="hd">
      <ListChecks />
      <strong class="grow">{t("hv.title")}</strong>
      <span class="muted">{t("hv.found", { n: h.candidates.length })}</span>
    </div>
    {#if h.cut}<div class="note">{t("hv.cut")}</div>{/if}

    {#if !h.candidates.length}
      <p class="muted small">{t("hv.none")}</p>
    {:else}
      <div class="filters">
        <button class="chip" class:on={!h.levelFilter} onclick={() => (h.levelFilter = "")}>{t("common.all")}</button>
        {#each levels as l (l)}<button class="chip" class:on={h.levelFilter === l} onclick={() => (h.levelFilter = l)}>{l}</button>{/each}
        <span class="grow"></span>
        {#if pickable.length}<button class="link" onclick={toggleAll}>{allOn ? t("w.sel.none") : t("w.sel.all")}</button>{/if}
      </div>

      <div class="cands">
        {#each shown as c (c.key)}
          {@const inL = have.has(c.key) || h.added.includes(c.key)}
          <button class="cand" class:dim={inL} class:on={on(c.key)} disabled={inL} onclick={() => toggle(c.key)} title={c.sentence}>
            {#if inL}<Check class="ok" />{:else}<span class="box" class:on={on(c.key)}>{#if on(c.key)}<Check />{/if}</span>{/if}
            <span class="w"><span class="t-{c.article}">{c.article !== "none" ? c.article + " " : ""}</span>{c.word}</span>
            <span class="m ellipsis">{c.meaning}</span>
            {#if inL}<span class="badge">{h.added.includes(c.key) ? t("common.saved") : t("hv.inList")}</span>{:else if c.level}<span class="lv">{c.level}</span>{/if}
          </button>
        {/each}
      </div>

      <div class="opts">
        <label class="row tog">
          <span class="switch"><input type="checkbox" bind:checked={h.keepSentence} /><span class="track"></span></span>
          <span>{t("hv.textSentence")}</span>
        </label>
        {#if !h.keepSentence}
          <div class="seg lvl" data-tip={t("ed.levelHint")} data-tip-pos="top">
            {#each SENTENCE_LEVELS as l (l)}<button class:on={h.level === l} onclick={() => setLevel(l)}>{l}</button>{/each}
          </div>
        {/if}
      </div>

      <button class="btn btn-sm btn-primary fill" onclick={fill} disabled={h.filling || !toFill.length || !app.online || !app.hasAiKey}>
        {#if h.filling}<LoaderCircle class="spin" />{t("hv.filling")}{:else}<Sparkles />{t("hv.fill", { n: toFill.length })}{/if}
        {#if toFill.length && !h.filling}<span class="cost">≈ {t("hv.requests", { n: Math.ceil(toFill.length / FILL_BATCH) })}</span>{/if}
      </button>
      {#if h.error}<div class="alert bad small">{h.error}</div>{/if}
    {/if}
  </div>

  <div class="ready" bind:this={readyEl}>
  {#each ready as c (c.key)}
    {@const a = h.filled[c.key]}
    <div class="card add anim-pop">
      <div class="row">
        <span class="art {a.article}">{a.article === "none" ? "—" : a.article}</span>
        <strong class="grow">{a.word}</strong>
        <button class="icon-btn" aria-label={t("common.speak")} onclick={() => speak(fullWord(a))}><Volume2 /></button>
        <button class="icon-btn" aria-label={t("hv.remove")} data-tip={t("hv.remove")} onclick={() => drop(c.key)}><X /></button>
      </div>
      <div class="tr">{a.translation}</div>
      {#if a.sentence}<div class="sn">„{a.sentence}“</div>{/if}
      {#if a.grammarInfo}<div class="gr">{a.grammarInfo}</div>{/if}
      <div class="row acts">
        <button class="btn btn-sm btn-primary" onclick={() => add(c.key)}><Plus />{t("as.addOk")}</button>
        <button class="btn btn-sm" onclick={() => openEditor(null, a)}><Pencil />{t("as.addEdit")}</button>
      </div>
    </div>
  {/each}
  {#if ready.length > 1}
    <button class="btn btn-sm btn-primary all" onclick={addAll}><Plus />{t("as.addAll", { n: ready.length })}</button>
  {/if}
  </div>
{/if}

<style>
  .hv { padding: 12px; display: flex; flex-direction: column; gap: 9px; }
  .hd { display: flex; align-items: center; gap: 7px; font-size: 13px; }
  .hd :global(svg) { width: 15px; height: 15px; color: var(--violet); }
  .muted { color: var(--text-muted); font-size: 11.5px; }
  .small { font-size: 12px; margin: 0; }
  .note { font-size: 11.5px; color: var(--amber); }
  .filters { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
  .filters .chip { height: 22px; font-size: 11px; padding: 0 8px; }
  .link { background: none; border: none; color: var(--accent-text); font: inherit; font-size: 11.5px; cursor: default; padding: 0; }
  .cands { display: flex; flex-direction: column; gap: 2px; max-height: 260px; overflow-y: auto; margin: 0 -4px; padding: 0 4px; }
  .cand {
    display: flex; align-items: center; gap: 8px; width: 100%; min-height: 30px; padding: 4px 6px; border: none; border-radius: 6px;
    background: none; color: var(--text-primary); font: inherit; font-size: 12.5px; text-align: left; cursor: default;
  }
  .cand:hover:not(:disabled) { background: var(--bg-hover); }
  .cand.on { background: var(--accent-soft); }
  .cand.dim { opacity: 0.55; }
  .cand :global(svg.ok) { width: 14px; height: 14px; color: var(--sage); flex-shrink: 0; }
  .box { width: 15px; height: 15px; border-radius: 4px; border: 1.5px solid var(--border-strong); display: grid; place-items: center; flex-shrink: 0; }
  .box.on { background: var(--accent); border-color: var(--accent); color: #fff; }
  .box :global(svg) { width: 11px; height: 11px; }
  .w { font-weight: 600; white-space: nowrap; flex-shrink: 0; }
  .m { flex: 1; min-width: 0; color: var(--text-secondary); font-size: 12px; }
  .lv { font-size: 10.5px; font-weight: 700; color: var(--text-muted); flex-shrink: 0; }
  .opts { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; font-size: 12px; }
  .tog { gap: 8px; color: var(--text-secondary); }
  .lvl button { min-width: 28px; height: 22px; font-size: 10.5px; font-weight: 600; padding: 0 5px; }
  .fill { align-self: flex-start; }
  .cost { font-weight: 500; opacity: 0.8; font-size: 11px; margin-left: 2px; }
  .ready { display: flex; flex-direction: column; gap: 8px; }
  .ready:empty { display: none; }
  .add { padding: 12px; display: flex; flex-direction: column; gap: 6px; border-color: color-mix(in srgb, var(--accent) 35%, var(--border)); }
  .add strong { font-size: 14px; }
  .tr { font-size: 12.5px; color: var(--text-secondary); }
  .sn { font-size: 12px; font-style: italic; color: var(--text-secondary); }
  .gr { font-size: 11.5px; color: var(--text-muted); }
  .acts { margin-top: 4px; }
  .all { align-self: flex-start; }
</style>
