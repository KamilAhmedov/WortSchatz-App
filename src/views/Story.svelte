<script lang="ts">
  import { Feather, Sparkles, LoaderCircle, Languages, Volume2, Square, Copy, Trash2, History, BookOpenText, CircleAlert, Plus } from "@lucide/svelte";
  import { onMount } from "svelte";
  import AiGate from "../components/AiGate.svelte";
  import Select from "../components/Select.svelte";
  import { app, confirmDialog, dismissToast, setPrefs, toast, toastError } from "../lib/store.svelte";
  import { t, i18n, fmtDateTime } from "../lib/i18n/index.svelte";
  import { api } from "../lib/api";
  import { aiErrorText, askJson, withFallback } from "../lib/ai";
  import { GENRES, LENGTHS, LEVELS, MEANING_LANGS, STORY_MODES, meaningLang, pickStoryWords, storyPrompt, storySystem, type Genre, type Length, type Level, type StoryMode } from "../lib/prompts";
  import { shuffle, fullWord } from "../lib/util";
  import { isPhone } from "../lib/platform";
  import { speak, stop } from "../lib/speech";
  import type { Story, StoryData, Word } from "../lib/types";

  const saved = (app.prefs.storyCfg ?? {}) as Partial<{ level: Level; genre: Genre; length: Length; mode: StoryMode; count: number; glossary: boolean; lang: string }>;
  let level = $state<Level>(saved.level ?? "A2");
  let genre = $state<Genre>(saved.genre ?? "daily");
  let length = $state<Length>(saved.length ?? "medium");
  let mode = $state<StoryMode>(saved.mode ?? "AUTO");
  let count = $state(saved.count ?? 6);
  let glossary = $state(saved.glossary ?? true);
  // the language of the translation and the glossary: its own choice, else the meaning language
  let trLang = $state<string>(meaningLang(saved.lang ?? app.prefs.meaningLang, i18n.lang));

  let stories = $state<Story[]>([]);
  let current = $state<Story | null>(null);
  let reader: HTMLElement | undefined = $state();
  /** on a phone the story is below the settings: go to it */
  const toReader = () => isPhone() && setTimeout(() => reader?.scrollIntoView({ behavior: "smooth" }), 60);
  let busy = $state(false);
  let error = $state("");
  let showTr = $state(false);
  /** a finger cannot hover: there a tap on a marked word says what it means */
  let shown = 0;
  function meaning(tk: { hit?: string }) {
    if (!matchMedia("(hover: none)").matches && !isPhone()) return;
    dismissToast(shown);
    shown = toast(tk.hit ?? "", "info");
  }
  let reading = $state(false);

  const poolSize = $derived(pickStoryWords(app.words, mode).length);

  onMount(() => {
    api.storiesList().then((s) => {
      // a record that cannot be read is left out instead of breaking the page
      stories = s.filter((x) => typeof x.data?.story === "string" && typeof x.data.translation === "string" && Array.isArray(x.data.targetWords));
      current = stories[0] ?? null;
    }).catch(() => {});
    return () => stop();
  });

  async function generate() {
    const pool = pickStoryWords(app.words, mode);
    if (pool.length < 3) {
      error = t("st.notEnough", { n: pool.length });
      return;
    }
    error = "";
    busy = true;
    setPrefs({ storyCfg: { level, genre, length, mode, count, glossary, lang: trLang } });
    const lang = trLang;
    const targets: Word[] = (mode === "HARD" ? pool.slice(0, count * 2) : shuffle(pool)).slice(0, count);
    try {
      const raw = await withFallback("story", (p, model) =>
        askJson(p, {
          system: storySystem(lang),
          user: storyPrompt({ words: targets, level, genre, genreName: t(`st.g.${genre}`), length, glossary, lang }),
          model, temperature: 0.8, maxTokens: 4096,
        }),
      );
      if (!raw?.story) throw new Error(t("ai.err.badJson"));
      const data: StoryData = {
        title: String(raw.title || t("st.title")),
        story: String(raw.story),
        translation: String(raw.translation || ""),
        usedWords: Array.isArray(raw.usedWords) ? raw.usedWords.map(String) : [],
        glossary: Array.isArray(raw.glossary) ? raw.glossary.filter((g: any) => g?.word && g?.meaning).map((g: any) => ({ word: String(g.word), meaning: String(g.meaning) })) : [],
        level, genre, lang,
        targetWords: targets.map((w) => fullWord(w) + " — " + w.translation),
      };
      const s = await api.storySave(data);
      stories = [s, ...stories].slice(0, 50);
      current = s;
      toReader();
      showTr = false;
    } catch (e) {
      error = aiErrorText(e);
    } finally {
      busy = false;
    }
  }

  async function remove(s: Story) {
    const ok = await confirmDialog({ title: s.data.title, text: t("w.del.text").split(".")[0] + ".", ok: t("common.delete"), danger: true });
    if (!ok) return;
    try {
      await api.storyDelete(s.id);
      stories = stories.filter((x) => x.id !== s.id);
      if (current?.id === s.id) current = stories[0] ?? null;
    } catch (e) {
      toastError(e);
    }
  }

  function read() {
    if (!current) return;
    if (reading) {
      stop();
      reading = false;
      return;
    }
    reading = true;
    speak(current.data.story.replace(/\n+/g, " "), { long: true, onEnd: () => (reading = false) });
  }

  /** Words to highlight: the target words, matched by their stem (inflection allowed). */
  const stems = $derived.by(() => {
    if (!current) return [] as { stem: string; meaning: string }[];
    const tw = current.data.targetWords.map((x) => {
      const [de, meaning = ""] = x.split(" — ");
      const bare = de.replace(/^(der|die|das)\s+/i, "").trim().toLowerCase();
      return { stem: bare.slice(0, Math.max(3, bare.length - (bare.length > 5 ? 2 : 1))), meaning: `${de} — ${meaning}` };
    });
    return tw.filter((x) => x.stem.length >= 3);
  });

  function tokens(text: string) {
    return text.split(/(\s+|[.,!?;:„“"«»()–—-])/).map((tok) => {
      const low = tok.toLowerCase();
      const hit = /\p{L}/u.test(tok) ? stems.find((s) => low.startsWith(s.stem)) : undefined;
      return { tok, hit: hit?.meaning };
    });
  }
  const paras = $derived(current ? current.data.story.split(/\n+/).filter(Boolean) : []);
  const trParas = $derived(current ? current.data.translation.split(/\n+/).filter(Boolean) : []);
</script>

<div class="story">
  <aside class="side" data-tour="story-side">
    <div class="sh"><Feather /><strong>{t("st.title")}</strong></div>
    <p class="hint">{t("st.sub")}</p>

    <div class="field">
      <span class="label">{t("st.level")}</span>
      <div class="seg full">{#each LEVELS as l (l.id)}<button class:on={level === l.id} onclick={() => (level = l.id)} data-tip={t(`st.lv.${l.id}`)}>{l.id}</button>{/each}</div>
    </div>
    <div class="field">
      <label for="sg">{t("st.genre")}</label>
      <Select id="sg" bind:value={genre} options={GENRES.map((g) => ({ value: g.id, label: t(`st.g.${g.id}`) }))} />
    </div>
    <div class="field">
      <label for="sl">{t("st.length")}</label>
      <Select id="sl" bind:value={length} options={LENGTHS.map((l) => ({ value: l.id, label: t(`st.len.${l.id}`) }))} />
    </div>
    <div class="field">
      <label for="stl">{t("st.trLang")}</label>
      <Select id="stl" bind:value={trLang} options={MEANING_LANGS.map((l) => ({ value: l.id, label: l.name }))} />
    </div>
    <div class="field">
      <label for="sm">{t("st.words")}</label>
      <Select id="sm" bind:value={mode} minWidth={300} options={STORY_MODES.map((m) => ({ value: m, label: t(`st.m.${m}`), hint: t(`st.m.${m}.desc`) }))} />
      <span class="hint">{t("w.count", { n: poolSize })}</span>
    </div>
    <div class="field">
      <span class="label">{t("st.count")}: <b class="tabular">{count}</b></span>
      <input type="range" min="3" max="12" bind:value={count} style="--p:{((count - 3) / 9) * 100}%" />
    </div>
    <label class="row hint tog">
      <span class="switch"><input type="checkbox" bind:checked={glossary} /><span class="track"></span></span>{t("st.glossary")}
    </label>
    <button class="btn btn-primary btn-lg gen" onclick={generate} disabled={busy || !app.online || !app.hasAiKey}>
      {#if busy}<LoaderCircle class="spin" />{t("st.generating")}{:else if current}<Plus />{t("st.new")}{:else}<Sparkles />{t("st.generate")}{/if}
    </button>

    <div class="hist">
      <div class="label row"><History />{t("st.history")}</div>
      {#each stories as s (s.id)}
        <div class="hi" class:on={current?.id === s.id}>
          <button class="ht" onclick={() => { current = s; showTr = false; stop(); reading = false; toReader(); }}>
            <span class="ellipsis">{s.data.title}</span>
            <span class="hint">{s.data.level} · {fmtDateTime(s.createdAt)}</span>
          </button>
          <button class="icon-btn" aria-label={t("common.delete")} onclick={() => remove(s)}><Trash2 /></button>
        </div>
      {:else}
        <p class="hint">{t("st.noHistory")}</p>
      {/each}
    </div>
  </aside>

  <div class="reader" bind:this={reader}>
    <div class="rin">
      {#if error}<div class="alert bad anim-pop" style="margin-bottom:14px"><CircleAlert />{error}</div>{/if}
      {#if !current && !busy}
        <AiGate>
          <div class="empty">
            <div class="empty-icon"><BookOpenText /></div>
            <h3>{t("st.title")}</h3>
            <p>{t("st.empty")}</p>
            <button class="btn btn-primary btn-lg" onclick={generate} disabled={busy}><Sparkles />{t("st.generate")}</button>
          </div>
        </AiGate>
      {:else if busy && !current}
        <div class="col" style="gap:12px">
          <div class="skel" style="height:32px;width:55%"></div>
          {#each [1, 2, 3, 4, 5] as k (k)}<div class="skel" style="height:15px;width:{90 - k * 6}%"></div>{/each}
        </div>
      {:else if current}
        {#key current.id}
          <article class="anim-up" class:busy>
            <div class="meta">
              <span class="badge info">{current.data.level}</span>
              <span class="badge">{t(`st.g.${current.data.genre}`)}</span>
              <span class="grow"></span>
              <button class="btn btn-sm" class:btn-soft={reading} onclick={read}>{#if reading}<Square />{t("st.stop")}{:else}<Volume2 />{t("st.read")}{/if}</button>
              <button class="btn btn-sm" class:btn-soft={showTr} onclick={() => (showTr = !showTr)}><Languages />{showTr ? t("st.hideTr") : t("st.showTr")}</button>
              <button class="btn btn-sm btn-icon" data-tip={t("st.copy")} onclick={() => navigator.clipboard.writeText(`${current?.data.title}\n\n${current?.data.story}`).then(() => toast(t("common.copied"), "info"))}><Copy /></button>
            </div>
            <h1 class="selectable">{current.data.title}</h1>
            <div class="text" class:split={showTr}>
              <div class="de selectable">
                {#each paras as p, k (k)}
                  <p>{#each tokens(p) as tk, j (j)}{#if tk.hit}<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions --><mark data-tip={tk.hit} data-tip-pos="top" onclick={() => meaning(tk)}>{tk.tok}</mark>{:else}{tk.tok}{/if}{/each}</p>
                {/each}
              </div>
              {#if showTr}
                <div class="tr selectable anim-pop">
                  {#each trParas as p, k (k)}<p>{p}</p>{/each}
                </div>
              {/if}
            </div>

            <div class="bottom">
              <div class="card card-pad">
                <div class="card-title" style="margin-bottom:8px">{t("st.used")}</div>
                <div class="chips">{#each current.data.targetWords as w, k (k)}<span class="badge">{w.split(" — ")[0]}</span>{/each}</div>
              </div>
              {#if current.data.glossary?.length}
                <div class="card card-pad">
                  <div class="card-title" style="margin-bottom:8px">{t("st.glossaryTitle")}</div>
                  <dl>{#each current.data.glossary as g, k (k)}<dt>{g.word}</dt><dd>{g.meaning}</dd>{/each}</dl>
                </div>
              {/if}
            </div>
          </article>
        {/key}
      {/if}
    </div>
  </div>
</div>

<style>
  .story { height: 100%; display: flex; min-height: 0; }
  .side { width: 290px; flex-shrink: 0; border-right: 1px solid var(--border); background: var(--bg-sidebar); padding: 18px 4px 18px 16px; overflow-y: auto; scrollbar-gutter: stable; display: flex; flex-direction: column; gap: 13px; }
  .sh { display: flex; align-items: center; gap: 8px; font-size: 15px; }
  .sh :global(svg) { width: 18px; height: 18px; color: var(--violet); }
  .side .hint { margin-top: -8px; }
  .field .hint { margin-top: 0; }
  .seg.full { display: flex; }
  .seg.full button { flex: 1; justify-content: center; padding: 0; }
  input[type="range"] { width: 100%; }
  .tog { cursor: default; gap: 10px; margin-top: 0 !important; }
  .gen { width: 100%; }
  .hist { margin-top: 6px; display: flex; flex-direction: column; gap: 2px; }
  .hist .label { margin-bottom: 4px; }
  .hist .label :global(svg) { width: 13px; height: 13px; }
  .hi { display: flex; align-items: center; border-radius: 7px; }
  .hi:hover, .hi.on { background: var(--bg-hover); }
  .hi.on { background: var(--bg-active); }
  .ht { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 1px; padding: 6px 8px; border: none; background: none; cursor: default; text-align: left; color: var(--text-primary); font-size: 12.5px; font-weight: 500; }
  .ht .hint { font-weight: 400; font-size: 11px; margin: 0; }
  .hi .icon-btn { opacity: 0; width: 24px; height: 24px; margin-right: 4px; }
  .hi:hover .icon-btn { opacity: 1; }
  .hi .icon-btn :global(svg) { width: 13px; height: 13px; }
  .reader { flex: 1; min-width: 0; overflow-y: auto; }
  .rin { max-width: 980px; margin: 0 auto; padding: 26px 34px 40px; }
  article.busy { opacity: 0.55; pointer-events: none; }
  .meta { display: flex; align-items: center; gap: 6px; margin-bottom: 14px; }
  h1 { font-family: var(--font-display); font-size: 28px; font-weight: 700; letter-spacing: -0.02em; margin-bottom: 18px; }
  .text { display: grid; grid-template-columns: 1fr; gap: 28px; }
  .text.split { grid-template-columns: 1fr 1fr; }
  .text p { font-size: 16px; line-height: 1.85; margin-bottom: 14px; }
  .tr p { color: var(--text-secondary); font-size: 14.5px; }
  .tr { border-left: 2px solid var(--border); padding-left: 22px; }
  mark { background: var(--accent-soft); color: var(--accent-text); border-radius: 4px; padding: 0 2px; font-weight: 600; cursor: help; }
  .bottom { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 20px; }
  .chips { display: flex; flex-wrap: wrap; gap: 5px; }
  dl { display: grid; grid-template-columns: auto 1fr; gap: 5px 12px; font-size: 12.5px; }
  dt { font-weight: 600; }
  dd { color: var(--text-secondary); }
</style>
