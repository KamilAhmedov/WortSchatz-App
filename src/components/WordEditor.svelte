<script lang="ts">
  import { Sparkles, LoaderCircle, TriangleAlert, WifiOff, KeyRound, Volume2, Check, Plus, RefreshCw } from "@lucide/svelte";
  import Modal from "./Modal.svelte";
  import { app, addWord, closeEditor, updateWord, toast, toastError, setPrefs, openSettings, confirmDialog } from "../lib/store.svelte";
  import { isPhone } from "../lib/platform";
  import { t, i18n, catName } from "../lib/i18n/index.svelte";
  import { aiErrorText, askJson, withFallback } from "../lib/ai";
  import { addWordPrompt, readAddWord, sentencePrompt, sentenceLevel, SENTENCE_LEVELS, MEANING_LANGS, meaningLang, type SentenceLevel } from "../lib/prompts";
  import { CATEGORIES, fullWord } from "../lib/util";
  import { speak } from "../lib/speech";
  import type { Article, Word } from "../lib/types";

  const editing = app.editor.word;
  const d = app.editor.draft ?? {};

  let word = $state(editing?.word ?? d.word ?? "");
  let article = $state<Article>(editing?.article ?? d.article ?? "none");
  let translation = $state(editing?.translation ?? d.translation ?? "");
  let sentence = $state(editing?.sentence ?? d.sentence ?? "");
  let grammarInfo = $state(editing?.grammarInfo ?? d.grammarInfo ?? "");
  let category = $state<string[]>([...(editing?.category ?? d.category ?? ["Genel"])]);
  let newCat = $state("");
  let addingCat = $state(false);
  let aiBusy = $state(false);
  let aiFilled = $state(false);
  let saving = $state(false);
  let shake = $state(false);
  let wordEl: HTMLInputElement | undefined = $state();

  let mLang = $state(meaningLang(app.prefs.meaningLang, i18n.lang));
  let level = $state<SentenceLevel>(sentenceLevel(app.prefs.sentenceLevel));
  let sentBusy = $state(false);

  function pickLevel(l: SentenceLevel) {
    level = l;
    if (app.prefs.sentenceLevel !== l) setPrefs({ sentenceLevel: l });
  }

  /** Only a new example sentence, at the chosen level (the other fields stay as they are). */
  async function newSentence() {
    splitArticle();
    if (!word.trim()) {
      toast(t("ed.aiNeedWord"), "warn");
      wordEl?.focus();
      return;
    }
    sentBusy = true;
    const id = ++reqId;
    const asked = word.trim();
    try {
      const raw = await withFallback("addWord", (p, model) =>
        askJson(p, { user: sentencePrompt({ word: asked, article, translation: translation.trim() }, level, sentence.trim()), model, temperature: 0.7, maxTokens: 400 }),
      );
      if (stale(id, asked)) return;
      const s = String((raw as any)?.sentence ?? "").trim();
      if (!s) throw new Error(t("ai.err.empty"));
      sentence = s;
    } catch (e) {
      if (!stale(id, asked)) toast(aiErrorText(e), "bad");
    } finally {
      sentBusy = false;
    }
  }

  const ARTICLES: Article[] = ["der", "die", "das", "none"];
  const allCats = $derived([...new Set([...CATEGORIES, ...app.categories, ...category])]);

  /** "die Lampe" typed into the word field: take the article out. */
  function splitArticle() {
    const m = word.trim().match(/^(der|die|das)\s+(.+)$/i);
    if (m) {
      article = m[1].toLowerCase() as Article;
      word = m[2];
    }
  }

  const duplicate = $derived.by(() => {
    const w = word.trim().toLowerCase();
    if (!w) return null;
    return app.words.find((x) => x.id !== editing?.id && x.word.trim().toLowerCase() === w && (article === "none" || x.article === article || x.article === "none")) ?? null;
  });
  const needsCapital = $derived(article !== "none" && /^[a-zäöü]/.test(word.trim()));
  const aiReady = $derived(app.online && app.hasAiKey);

  function toggleCat(c: string) {
    if (category.includes(c)) {
      const rest = category.filter((x) => x !== c);
      category = rest.length ? rest : ["Genel"];
    } else category = [...category.filter((x) => !(x === "Genel" && c !== "Genel")), c];
  }
  function addCat() {
    const c = newCat.trim();
    if (c && !category.includes(c)) category = [...category.filter((x) => x !== "Genel"), c];
    newCat = "";
    addingCat = false;
  }

  /** An AI answer belongs to the word it was asked for: a newer request, another word or a saved form make it stale. */
  let reqId = 0;
  const stale = (id: number, asked: string) => id !== reqId || word.trim().toLowerCase() !== asked.toLowerCase();

  async function aiFill() {
    splitArticle();
    if (!word.trim()) {
      toast(t("ed.aiNeedWord"), "warn");
      wordEl?.focus();
      return;
    }
    aiBusy = true;
    const id = ++reqId;
    const asked = word.trim();
    try {
      const raw = await withFallback("addWord", (p, model) => askJson(p, { user: addWordPrompt(asked, mLang, level), model, temperature: 0.2, maxTokens: 1400 }));
      if (stale(id, asked)) return;
      const r = readAddWord(raw);
      if (r.word && r.word.toLowerCase() === word.trim().toLowerCase()) word = r.word;
      article = r.article;
      translation = r.translation || translation;
      sentence = r.sentence || sentence;
      grammarInfo = r.grammarInfo || grammarInfo;
      category = r.category;
      aiFilled = true;
      if (app.prefs.meaningLang !== mLang) setPrefs({ meaningLang: mLang });
    } catch (e) {
      if (!stale(id, asked)) toast(aiErrorText(e), "bad");
    } finally {
      aiBusy = false;
    }
  }

  async function save(next = false) {
    if (saving) return; // a second Ctrl+Enter while saving must not add the word twice
    splitArticle();
    if (!word.trim() || !translation.trim()) {
      toast(t("ed.required"), "warn");
      shake = true;
      setTimeout(() => (shake = false), 450);
      return;
    }
    saving = true;
    const input = { word: word.trim(), article, translation: translation.trim(), sentence: sentence.trim(), grammarInfo: grammarInfo.trim(), category };
    try {
      if (editing) {
        // only what was changed here: the rest may have been changed on another device meanwhile
        const was = editing as unknown as Record<string, unknown>;
        const patch = Object.fromEntries(Object.entries(input).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(was[k])));
        const w = await updateWord(editing.id, patch);
        toast(t("ed.updated", { w: fullWord(w) }));
        closeEditor();
      } else {
        const w = await addWord(input);
        toast(t("ed.saved", { w: fullWord(w) }));
        if (next) {
          word = ""; article = "none"; translation = ""; sentence = ""; grammarInfo = ""; category = ["Genel"]; aiFilled = false;
          // an AI answer still on its way belonged to the saved word
          reqId++;
          aiBusy = false;
          sentBusy = false;
          wordEl?.focus();
        } else closeEditor();
      }
    } catch (e) {
      toastError(e);
    } finally {
      saving = false;
    }
  }

  function keys(e: KeyboardEvent) {
    if (e.key === "Enter" && e.ctrlKey) {
      e.preventDefault();
      save(!editing && e.shiftKey);
    }
  }
  // A thumb hits the edge of the page easily: what was typed is not thrown away without asking.
  const content = () => JSON.stringify([word, article, translation, sentence, grammarInfo, category]);
  const untouched = content();
  async function leave() {
    if (isPhone() && content() !== untouched && !saving) {
      const ok = await confirmDialog({ title: t("web.discard.title"), text: t("web.discard.text"), ok: t("web.discard.ok"), danger: true });
      if (!ok) return;
    }
    closeEditor();
  }
  function openDup(w: Word) {
    app.editor = { open: true, word: w, draft: null };
  }
</script>

<Modal title={editing ? t("ed.editTitle") : t("ed.addTitle")} width={460} side onclose={leave}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="form" class:shake onkeydown={keys}>
    <div class="field">
      <label for="ew">{t("ed.word")}</label>
      <div class="with-btn">
        <input id="ew" class="input big" bind:this={wordEl} bind:value={word} onblur={splitArticle} placeholder={t("ed.wordPh")} autocomplete="off" spellcheck="false" />
        {#if word.trim()}
          <button class="icon-btn spk" data-tip={t("common.speak")} onclick={() => speak(fullWord({ article, word: word.trim() }))}><Volume2 /></button>
        {/if}
      </div>
    </div>

    <!-- AI fill: one quiet strip under the word -->
    <div class="ai-strip">
      <button class="btn ai-btn" class:filled={aiFilled} onclick={aiFill} disabled={aiBusy || sentBusy || !aiReady}
        data-tip={!app.online ? t("gate.offlineShort") : !app.hasAiKey ? t("gate.noKey.title") : null} data-tip-pos="top">
        {#if aiBusy}<LoaderCircle class="spin" />{t("ed.aiFilling")}{:else if aiFilled}<Check />{t("ed.aiFill")}{:else}<Sparkles />{t("ed.aiFill")}{/if}
      </button>
      {#if !aiReady}
        <button class="ai-note" onclick={() => !app.online || openSettings("ai")}>
          {#if !app.online}<WifiOff />{t("gate.offline.title")}{:else}<KeyRound />{t("gate.noKey.title")} →{/if}
        </button>
      {:else}
        <div class="seg mlang" role="radiogroup" aria-label={t("ed.meaningLang")} data-tip={t("ed.meaningLang")} data-tip-pos="top">
          {#each MEANING_LANGS as l (l.id)}
            <button class:on={mLang === l.id} role="radio" aria-checked={mLang === l.id} onclick={() => (mLang = l.id)}>{l.id.toUpperCase()}</button>
          {/each}
        </div>
      {/if}
    </div>

    {#if aiFilled}<div class="alert ok anim-pop"><Sparkles />{t("ed.aiDone")}</div>{/if}

    {#if duplicate}
      <div class="alert warn anim-pop">
        <TriangleAlert />
        <div class="grow">
          {t("ed.dup")} <b>{fullWord(duplicate)}</b> — {duplicate.translation}
        </div>
        <button class="btn btn-sm" onclick={() => openDup(duplicate)}>{t("ed.dupOpen")}</button>
      </div>
    {/if}

    <div class="field">
      <span class="label">{t("ed.article")}</span>
      <div class="arts">
        {#each ARTICLES as a (a)}
          <button class="artbtn {a}" class:on={article === a} onclick={() => (article = a)}>{a === "none" ? "—" : a}</button>
        {/each}
        {#if needsCapital}
          <span class="cap hint">
            {t("ed.capital")}
            <button class="btn btn-sm btn-ghost" onclick={() => (word = word.trim()[0].toUpperCase() + word.trim().slice(1))}>{t("ed.capitalFix")}</button>
          </span>
        {/if}
      </div>
    </div>

    <div class="field">
      <label for="em">{t("ed.meaning")}</label>
      <input id="em" class="input" bind:value={translation} placeholder={t("ed.meaningPh")} />
    </div>
    <div class="field">
      <div class="lblrow">
        <label for="es">{t("ed.sentence")}</label>
        <span class="grow"></span>
        <div class="seg lvl" role="radiogroup" aria-label={t("ed.level")} data-tip={t("ed.levelHint")} data-tip-pos="top">
          {#each SENTENCE_LEVELS as l (l)}
            <button class:on={level === l} role="radio" aria-checked={level === l} onclick={() => pickLevel(l)}>{l}</button>
          {/each}
        </div>
        <button class="icon-btn" onclick={newSentence} disabled={sentBusy || aiBusy || !aiReady} aria-label={t("ed.newSentence")}
          data-tip={!aiReady ? (!app.online ? t("gate.offlineShort") : t("gate.noKey.title")) : t("ed.newSentence")} data-tip-pos="top">
          {#if sentBusy}<LoaderCircle class="spin" />{:else}<RefreshCw />{/if}
        </button>
      </div>
      <textarea id="es" class="textarea" rows="2" bind:value={sentence} placeholder={t("ed.sentencePh")} spellcheck="false"></textarea>
    </div>
    <div class="field">
      <label for="eg">{t("ed.grammar")}</label>
      <input id="eg" class="input" bind:value={grammarInfo} placeholder={t("ed.grammarPh")} spellcheck="false" />
    </div>
    <div class="field">
      <span class="label">{t("ed.category")}</span>
      <div class="cats">
        {#each allCats as c (c)}
          <button class="chip" class:on={category.includes(c)} onclick={() => toggleCat(c)}>{catName(c)}</button>
        {/each}
        {#if addingCat}
          <!-- svelte-ignore a11y_autofocus -->
          <input class="input catin" bind:value={newCat} autofocus placeholder={t("ed.newCat")}
            onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCat(); } if (e.key === "Escape") { e.stopPropagation(); addingCat = false; } }} onblur={addCat} />
        {:else}
          <button class="chip" onclick={() => (addingCat = true)}><Plus />{t("ed.newCat")}</button>
        {/if}
      </div>
    </div>
  </div>

  {#snippet footer()}
    <button class="btn btn-ghost" onclick={leave}>{t("common.cancel")}</button>
    <span class="grow"></span>
    {#if !editing}
      <button class="btn" onclick={() => save(true)} disabled={saving} data-tip="Ctrl+Shift+Enter" data-tip-pos="top">{t("ed.saveNext")}</button>
    {/if}
    <button class="btn btn-primary" onclick={() => save(false)} disabled={saving} data-tip={t("ed.keys")} data-tip-pos="top"><Check />{t("ed.save")}</button>
  {/snippet}
</Modal>

<style>
  .form { display: flex; flex-direction: column; gap: 14px; }
  .with-btn { position: relative; }
  .with-btn .input { padding-right: 42px; font-weight: 600; }
  .spk { position: absolute; right: 6px; top: 6px; }
  .ai-strip { display: flex; align-items: center; gap: 8px; margin-top: -6px; flex-wrap: wrap; }
  .ai-btn { background: var(--violet-soft); border-color: color-mix(in srgb, var(--violet) 45%, transparent); }
  .ai-btn :global(svg) { color: var(--violet); }
  .ai-btn:hover:not(:disabled) { border-color: var(--violet); }
  .ai-btn.filled :global(svg) { color: var(--sage); }
  .ai-note { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; color: var(--amber); background: none; border: none; cursor: default; }
  .ai-note :global(svg) { width: 13px; height: 13px; }
  .mlang { margin-left: auto; }
  .lblrow { display: flex; align-items: center; gap: 6px; }
  .lvl button { min-width: 30px; height: 22px; font-size: 10.5px; font-weight: 600; padding: 0 6px; }
  .mlang button { min-width: 34px; font-size: 11.5px; font-weight: 600; }
  .arts { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; align-items: center; }
  .artbtn {
    min-width: 0; height: 30px; border-radius: 7px; border: 1px solid var(--border-strong); background: var(--btn-grad);
    font-weight: 700; font-size: 13px; cursor: default; color: var(--text-secondary); transition: all 0.15s var(--ease);
  }
  .artbtn:hover { background: var(--bg-hover); }
  .artbtn.der.on { color: var(--der); background: var(--der-soft); border-color: var(--der); }
  .artbtn.die.on { color: var(--die); background: var(--die-soft); border-color: var(--die); }
  .artbtn.das.on { color: var(--das); background: var(--das-soft); border-color: var(--das); }
  .artbtn.none.on { color: var(--text-primary); background: var(--bg-active); border-color: var(--text-muted); }
  .cap { grid-column: 1 / -1; display: inline-flex; align-items: center; gap: 4px; color: var(--amber); }
  .cats { display: flex; flex-wrap: wrap; gap: 6px; }
  .catin { width: 150px; height: 26px; border-radius: 999px; font-size: 12px; }
  .alert b { font-weight: 600; }
</style>
