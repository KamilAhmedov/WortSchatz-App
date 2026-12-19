<script lang="ts" module>
  import type { Actions } from "../lib/assistant";
  type Msg = {
    id: number; role: "user" | "assistant"; text: string; error?: boolean;
    actions?: Actions;
    /** which offered actions the user already took */
    added?: string[]; edited?: boolean; opened?: boolean;
  };
  // lives for the whole session, so closing the panel keeps the conversation
  const chat = $state<{ msgs: Msg[] }>({ msgs: [] });
  let seq = 0;
</script>

<script lang="ts">
  import { Bot, X, Send, Trash2, Sparkles, Plus, Pencil, Copy, Check, LoaderCircle, Volume2, SpellCheck, BookOpen, GraduationCap, MessagesSquare, Target, CircleHelp, Quote, Ellipsis } from "@lucide/svelte";
  import type { Component } from "svelte";
  import { fly } from "svelte/transition";
  import { tick } from "svelte";
  import AiGate from "./AiGate.svelte";
  import Select from "./Select.svelte";
  import { app, addWord, openEditor, toast, toastError, updateWord, go } from "../lib/store.svelte";
  import { t, i18n, LANGS, catName } from "../lib/i18n/index.svelte";
  import { askText, aiErrorText, taskRun, withFallback } from "../lib/ai";
  import { assistantSystem, quickTaskMessage, QUICK_TASKS, type QuickTask, type AddWordAction } from "../lib/prompts";
  import { listContext, readTools, runTools, readReply, hasActions, toolsPrompt, type EditAction, type OpenAction } from "../lib/assistant";
  import { ArrowRight, Wand2, Search as SearchIcon } from "@lucide/svelte";
  import { fullWord } from "../lib/util";
  import { speak } from "../lib/speech";

  let input = $state("");
  let busy = $state(false);
  let pending = $state<QuickTask | null>(null);
  let replyLang = $state<string>(i18n.lang);
  let listEl: HTMLDivElement | undefined = $state();
  let inputEl: HTMLTextAreaElement | undefined = $state();
  let copied = $state<number | null>(null);
  let status = $state("");

  const run = $derived(taskRun("chat"));

  // quick actions: as many chips as fit in one row, the rest behind "More"
  const QUICK_ICON: Record<QuickTask, Component> = { add: Plus, fix: SpellCheck, explain: BookOpen, grammar: GraduationCap, talk: MessagesSquare, weak: Target, quiz: CircleHelp, example: Quote };
  let quickEl: HTMLDivElement | undefined = $state();
  let measureEl: HTMLDivElement | undefined = $state();
  let fit = $state<number>(QUICK_TASKS.length);
  let moreOpen = $state(false);
  const extra = $derived(QUICK_TASKS.slice(fit));
  function layoutQuick() {
    if (!quickEl || !measureEl) return;
    const cs = getComputedStyle(quickEl);
    const room = quickEl.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const ws = [...measureEl.children].map((c) => (c as HTMLElement).offsetWidth);
    const more = ws.pop() ?? 0;
    const gap = 5;
    const total = ws.reduce((a, w) => a + w + gap, -gap);
    if (total <= room) { fit = ws.length; return; }
    let used = more;
    let n = 0;
    while (n < ws.length && used + gap + ws[n] <= room) { used += gap + ws[n]; n++; }
    fit = n;
  }
  $effect(() => {
    void i18n.lang;
    if (!quickEl) return;
    const ro = new ResizeObserver(() => layoutQuick());
    ro.observe(quickEl);
    tick().then(layoutQuick);
    return () => ro.disconnect();
  });
  $effect(() => {
    if (!moreOpen) return;
    const close = (e: Event) => { if (!(e.target as Element).closest?.(".more-wrap")) moreOpen = false; };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); moreOpen = false; } };
    window.addEventListener("mousedown", close, true);
    window.addEventListener("keydown", esc, true);
    return () => { window.removeEventListener("mousedown", close, true); window.removeEventListener("keydown", esc, true); };
  });

  /* Esc closes the panel when the keyboard is with it (inside it, on its title-bar button, or
     nowhere in particular); a dialog, a menu or a page's own Esc comes first */
  $effect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector(".backdrop, .sel-menu")) return;
      const ae = document.activeElement as HTMLElement | null;
      const ours = !ae || ae === document.body || !!ae.closest('[data-tour="assistant-panel"], [data-tour="assistant"]');
      if (!ours) return;
      e.preventDefault();
      app.assistantOpen = false;
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  });

  async function scrollDown() {
    await tick();
    listEl?.scrollTo({ top: listEl.scrollHeight, behavior: "smooth" });
  }

  async function send(textOverride?: string) {
    let text = (textOverride ?? input).trim();
    if (!text || busy) return;
    if (pending && !textOverride) {
      text = quickTaskMessage(pending, text, replyLang);
      pending = null;
    }
    input = "";
    chat.msgs.push({ id: ++seq, role: "user", text });
    busy = true;
    scrollDown();
    const history = chat.msgs.slice(-13, -1).filter((m) => !m.error).map((m) => ({ role: m.role, text: m.text }));
    try {
      const system = `${assistantSystem(replyLang)}\n${toolsPrompt(app.words)}\n\nTHE USER'S WORD LIST:\n${listContext(app.words, text)}`;
      // up to three look-ups: the model asks for data, the app answers, the model goes on
      let user = text;
      let raw = "";
      for (let round = 0; round < 4; round++) {
        const turn = user;
        raw = await withFallback("chat", (p, model) => askText(p, { system, user: turn, history, model, temperature: 0.5, maxTokens: 1600 }));
        const tools = readTools(raw);
        if (!tools.length || round === 3) break;
        status = t("as.looking");
        history.push({ role: "user", text: turn }, { role: "assistant", text: raw });
        user = `APP DATA (from the app, not written by the user):\n${runTools(tools, app.words, app.stats)}\n\nNow answer the user's last message with this. Do not ask for the same data again.`;
      }
      const { text: reply, actions } = readReply(raw, app.words);
      chat.msgs.push({ id: ++seq, role: "assistant", text: reply || (hasActions(actions) ? t("as.ready") : t("as.empty")), actions: hasActions(actions) ? actions : undefined });
    } catch (e) {
      chat.msgs.push({ id: ++seq, role: "assistant", text: aiErrorText(e), error: true });
    } finally {
      busy = false;
      status = "";
      scrollDown();
      inputEl?.focus();
    }
  }

  function quick(id: QuickTask, ask: boolean) {
    if (!ask) {
      send(quickTaskMessage(id, "", replyLang));
      return;
    }
    pending = id;
    inputEl?.focus();
  }

  async function addAction(m: Msg, a: AddWordAction) {
    try {
      const w = await addWord(a);
      m.added = [...(m.added ?? []), a.word];
      toast(t("as.added", { w: fullWord(w) }));
    } catch (e) {
      toastError(e);
    }
  }
  async function addAll(m: Msg) {
    for (const a of m.actions?.adds ?? []) if (!m.added?.includes(a.word)) await addAction(m, a);
  }
  async function applyEdits(m: Msg, edits: EditAction[]) {
    try {
      for (const e of edits) await updateWord(e.id, e.patch);
      m.edited = true;
      toast(t("as.edited", { n: edits.length }));
    } catch (e) {
      toastError(e);
    }
  }
  function openScreen(m: Msg, o: OpenAction) {
    if (o.target === "practice") {
      app.practiceFocus = o.ids?.length ? o.ids : null;
      if (o.mode) sessionStorage.setItem("ws-practice-mode", o.mode);
    } else if (o.target === "review") {
      app.practiceFocus = null;
    } else if (o.target === "words") {
      app.wordsFilter = o.filter ?? null;
    }
    m.opened = true;
    go(o.target);
    app.navKey++;
  }
  const FIELD: Record<EditAction["changes"][number]["field"], string> = { article: "ed.article", translation: "ed.meaning", sentence: "ed.sentence", grammarInfo: "ed.grammar", category: "ed.category" };
  function openLabel(o: OpenAction) {
    const parts = [t(`nav.${o.target}`)];
    if (o.mode) parts.push(t(`pr.m.${o.mode}`));
    if (o.ids?.length) parts.push(t("w.count", { n: o.ids.length }));
    if (o.filter?.status) { const st = o.filter.status; parts.push(st === "new" ? t("stat.new") : st === "learning" ? t("stat.learning") : st === "learned" ? t("stat.learned") : st === "due" ? t("w.s.due") : t("w.s.hard")); }
    if (o.filter?.cat) parts.push(catName(o.filter.cat));
    if (o.filter?.article) parts.push(o.filter.article === "none" ? "—" : o.filter.article);
    return parts.join(" · ");
  }

  function copy(m: Msg) {
    navigator.clipboard.writeText(m.text).catch(() => {});
    copied = m.id;
    setTimeout(() => (copied = null), 1400);
  }

  function key(e: KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    } else if (e.key === "Escape" && pending) {
      e.stopPropagation();
      pending = null;
    }
  }
  function autosize() {
    if (!inputEl) return;
    inputEl.style.height = "auto";
    inputEl.style.height = Math.min(140, inputEl.scrollHeight) + "px";
  }
</script>

<aside class="panel" data-tour="assistant-panel" transition:fly={{ x: 24, duration: 200 }}>
  <div class="head">
    <div class="ttl">
      <span class="ava"><Bot /></span>
      <div>
        <strong>{t("as.title")}</strong>
        <span class="sub">{run.provider === "groq" ? "Groq" : "Gemini"}{run.model ? ` · ${run.model.split("/").pop()}` : ""}</span>
      </div>
    </div>
    <div class="lang"><Select size="sm" bind:value={replyLang} title={t("as.replyLang")} minWidth={160}
      options={LANGS.map((l) => ({ value: l.id as string, label: l.flag, hint: l.name }))} /></div>
    <button class="icon-btn" data-tip={t("as.clear")} onclick={() => (chat.msgs = [])} disabled={!chat.msgs.length}><Trash2 /></button>
    <button class="icon-btn" aria-label={t("common.close")} onclick={() => (app.assistantOpen = false)}><X /></button>
  </div>

  <AiGate compact>
    <div class="list" bind:this={listEl}>
      {#if !chat.msgs.length}
        <div class="welcome anim-up">
          <div class="big"><Sparkles /></div>
          <p>{t("as.welcome")}</p>
        </div>
      {/if}
      {#each chat.msgs as m (m.id)}
        <div class="msg {m.role}" class:error={m.error} in:fly={{ y: 8, duration: 180 }}>
          {#if m.text}<div class="bubble selectable">{m.text}</div>{/if}
          {#if m.role === "assistant" && !m.error && m.text}
            <div class="tools">
              <button class="icon-btn" data-tip={t("as.copy")} onclick={() => copy(m)}>{#if copied === m.id}<Check />{:else}<Copy />{/if}</button>
            </div>
          {/if}
          {#if m.actions}
            {@const A = m.actions}
            {#each A.adds as a (a.word)}
              <div class="card add anim-pop">
                <div class="row">
                  <span class="art {a.article}">{a.article === "none" ? "—" : a.article}</span>
                  <strong class="grow">{a.word}</strong>
                  <button class="icon-btn" aria-label={t("common.speak")} onclick={() => speak(fullWord(a))}><Volume2 /></button>
                </div>
                <div class="tr">{a.translation}</div>
                {#if a.sentence}<div class="sn">„{a.sentence}“</div>{/if}
                {#if a.grammarInfo}<div class="gr">{a.grammarInfo}</div>{/if}
                <div class="row acts">
                  {#if m.added?.includes(a.word)}
                    <span class="badge ok"><Check />{t("common.saved")}</span>
                  {:else}
                    <button class="btn btn-sm btn-primary" onclick={() => addAction(m, a)}><Plus />{t("as.addOk")}</button>
                    <button class="btn btn-sm" onclick={() => openEditor(null, a)}><Pencil />{t("as.addEdit")}</button>
                  {/if}
                </div>
              </div>
            {/each}
            {#if A.adds.length > 1 && A.adds.some((a) => !m.added?.includes(a.word))}
              <button class="btn btn-sm btn-primary all" onclick={() => addAll(m)}><Plus />{t("as.addAll", { n: A.adds.filter((a) => !m.added?.includes(a.word)).length })}</button>
            {/if}
            {#if A.edits.length}
              <div class="card edit anim-pop">
                <div class="ch"><Wand2 />{t("as.editTitle", { n: A.edits.length })}</div>
                <div class="edits">
                  {#each A.edits as e (e.id)}
                    <div class="ed">
                      <strong>{fullWord(e)}</strong>
                      {#each e.changes as c (c.field)}
                        <div class="chg"><span class="f">{t(FIELD[c.field])}</span>{#if c.from}<s>{c.from}</s>{/if}<span class="to">{c.to}</span></div>
                      {/each}
                    </div>
                  {/each}
                </div>
                <div class="row acts">
                  {#if m.edited}
                    <span class="badge ok"><Check />{t("common.saved")}</span>
                  {:else}
                    <button class="btn btn-sm btn-primary" onclick={() => applyEdits(m, A.edits)}><Check />{t("as.apply")}</button>
                  {/if}
                </div>
              </div>
            {/if}
            {#if A.open}
              {@const o = A.open}
              <button class="card open anim-pop" onclick={() => openScreen(m, o)}>
                <span class="grow">{openLabel(o)}</span>
                <span class="go">{m.opened ? t("as.openAgain") : t("as.open")}<ArrowRight /></span>
              </button>
            {/if}
          {/if}
        </div>
      {/each}
      {#if busy}
        <div class="msg assistant"><div class="bubble typing">{#if status}<SearchIcon />{status}{:else}<LoaderCircle class="spin" />{t("as.thinking")}{/if}</div></div>
      {/if}
    </div>

    <div class="quick" bind:this={quickEl}>
      {#each QUICK_TASKS.slice(0, fit) as q (q.id)}
        <button class="chip" class:on={pending === q.id} onclick={() => quick(q.id, q.ask)} disabled={busy}>{t(`chat.task.${q.id}`)}</button>
      {/each}
      {#if extra.length}
        <div class="more-wrap">
          <button class="chip more" class:on={moreOpen || extra.some((q) => q.id === pending)} onclick={() => (moreOpen = !moreOpen)} disabled={busy} aria-haspopup="menu" aria-expanded={moreOpen}>
            <Ellipsis />{t("as.more")}
          </button>
          {#if moreOpen}
            <div class="more-menu" role="menu">
              {#each extra as q (q.id)}
                {@const Icon = QUICK_ICON[q.id]}
                <button class="mi" class:on={pending === q.id} role="menuitem" onclick={() => { moreOpen = false; quick(q.id, q.ask); }}>
                  <Icon /><span>{t(`chat.task.${q.id}`)}</span>
                </button>
              {/each}
            </div>
          {/if}
        </div>
      {/if}
      <!-- invisible copy used only to measure how many chips fit -->
      <div class="measure" bind:this={measureEl} aria-hidden="true">
        {#each QUICK_TASKS as q (q.id)}<span class="chip">{t(`chat.task.${q.id}`)}</span>{/each}
        <span class="chip more"><Ellipsis />{t("as.more")}</span>
      </div>
    </div>
    <div class="composer">
      {#if pending}
        <div class="pend">
          <span>{t(`chat.task.${pending}.q`)}</span>
          <button class="icon-btn" aria-label="×" onclick={() => (pending = null)}><X /></button>
        </div>
      {/if}
      <div class="box">
        <textarea bind:this={inputEl} bind:value={input} rows="1" placeholder={t("as.ph")} onkeydown={key} oninput={autosize}></textarea>
        <button class="btn btn-primary btn-icon" onclick={() => send()} disabled={busy || !input.trim()} aria-label={t("as.send")}><Send /></button>
      </div>
    </div>
  </AiGate>
</aside>

<style>
  .panel { width: 380px; flex-shrink: 0; display: flex; flex-direction: column; border-left: 1px solid var(--border); background: var(--bg-sidebar); min-height: 0; }
  .panel > :global(.gate) { margin: 14px; }
  .head { display: flex; align-items: center; gap: 4px; padding: 10px 10px 10px 14px; border-bottom: 1px solid var(--border); }
  .ttl { flex: 1; display: flex; align-items: center; gap: 10px; min-width: 0; }
  .ttl strong { display: block; font-size: 13px; }
  .sub { display: block; font-size: 11px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 170px; }
  .ava { width: 30px; height: 30px; border-radius: 9px; display: grid; place-items: center; background: var(--accent); color: #fff; }
  .ava :global(svg) { width: 16px; height: 16px; }
  .lang { width: 64px; flex-shrink: 0; }
  .list { flex: 1; overflow-y: auto; padding: 14px; display: flex; flex-direction: column; gap: 12px; min-height: 0; }
  .welcome { margin: auto 0; text-align: center; color: var(--text-secondary); font-size: 12.5px; line-height: 1.6; padding: 0 12px; }
  .big { width: 48px; height: 48px; margin: 0 auto 12px; border-radius: 14px; display: grid; place-items: center; background: var(--violet-soft); color: var(--violet); }
  .big :global(svg) { width: 22px; height: 22px; }
  .msg { display: flex; flex-direction: column; gap: 4px; max-width: 92%; }
  .msg.user { align-self: flex-end; align-items: flex-end; }
  .bubble { padding: 9px 12px; border-radius: 12px; font-size: 12.8px; line-height: 1.55; white-space: pre-wrap; word-break: break-word; }
  .user .bubble { background: var(--accent); color: #fff; border-bottom-right-radius: 4px; }
  .assistant .bubble { background: var(--bg-elevated); border: 1px solid var(--border); border-bottom-left-radius: 4px; }
  .error .bubble { background: var(--danger-soft); border-color: color-mix(in srgb, var(--danger) 30%, transparent); }
  .typing { display: inline-flex; align-items: center; gap: 8px; color: var(--text-muted); }
  .typing :global(svg) { width: 14px; height: 14px; }
  .tools { opacity: 0; transition: opacity 0.15s; }
  .msg:hover .tools { opacity: 1; }
  .tools .icon-btn { width: 24px; height: 24px; }
  .tools :global(svg) { width: 13px; height: 13px; }
  .add { padding: 12px; display: flex; flex-direction: column; gap: 6px; border-color: color-mix(in srgb, var(--accent) 35%, var(--border)); }
  .add strong { font-size: 14px; }
  .tr { font-size: 12.5px; color: var(--text-secondary); }
  .sn { font-size: 12px; font-style: italic; color: var(--text-secondary); }
  .gr { font-size: 11.5px; color: var(--text-muted); }
  .acts { margin-top: 4px; }
  .all { align-self: flex-start; }
  .edit { padding: 12px; display: flex; flex-direction: column; gap: 8px; }
  .ch { display: flex; align-items: center; gap: 7px; font-size: 13px; font-weight: 600; }
  .ch :global(svg) { width: 15px; height: 15px; color: var(--violet); }
  .edits { display: flex; flex-direction: column; gap: 8px; max-height: 260px; overflow-y: auto; }
  .ed { display: flex; flex-direction: column; gap: 2px; font-size: 12.5px; }
  .ed strong { font-size: 13px; }
  .chg { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; color: var(--text-secondary); }
  .chg .f { font-size: 11px; color: var(--text-muted); min-width: 70px; }
  .chg s { color: var(--text-muted); }
  .chg .to { color: var(--text-primary); }
  .open { display: flex; align-items: center; gap: 10px; width: 100%; padding: 10px 12px; text-align: left; font: inherit; font-size: 13px; color: var(--text-primary); cursor: default; }
  .open:hover { background: var(--bg-hover); }
  .open .go { display: inline-flex; align-items: center; gap: 4px; color: var(--accent-text); font-weight: 600; font-size: 12.5px; }
  .open .go :global(svg) { width: 14px; height: 14px; }
  .quick { position: relative; display: flex; gap: 5px; padding: 8px 12px 4px; min-width: 0; }
  .quick .chip { flex-shrink: 0; height: 24px; font-size: 11.5px; white-space: nowrap; }
  .chip.more { display: inline-flex; align-items: center; gap: 4px; }
  .chip.more :global(svg) { width: 13px; height: 13px; }
  .measure { position: absolute; left: 0; top: 0; display: flex; visibility: hidden; pointer-events: none; height: 0; overflow: hidden; }
  .more-wrap { position: relative; }
  .more-menu {
    position: absolute; bottom: calc(100% + 6px); right: 0; z-index: 30; min-width: 200px; padding: 4px;
    display: flex; flex-direction: column; gap: 1px; background: var(--bg-elevated); border-radius: 8px; box-shadow: var(--shadow-lg);
    animation: popIn 0.12s ease;
  }
  .mi { display: flex; align-items: center; gap: 9px; height: 30px; padding: 0 9px; border: none; border-radius: 5px; background: none; color: var(--text-primary); font: inherit; font-size: 13px; text-align: left; cursor: default; white-space: nowrap; }
  .mi:hover { background: var(--bg-hover); }
  .mi.on { color: var(--accent-text); font-weight: 600; }
  .mi :global(svg) { width: 15px; height: 15px; color: var(--text-muted); flex-shrink: 0; }
  .mi.on :global(svg) { color: var(--accent-text); }
  .composer { padding: 8px 14px 14px; }
  .pend { display: flex; align-items: center; gap: 6px; font-size: 11.5px; color: var(--accent-text); margin-bottom: 6px; }
  .pend span { flex: 1; }
  .pend .icon-btn { width: 20px; height: 20px; }
  .box { display: flex; align-items: flex-end; gap: 8px; padding: 6px 6px 6px 12px; border-radius: 10px; border: 1px solid var(--border-strong); background: var(--bg-input); transition: border-color 0.15s, box-shadow 0.15s; }
  .box:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-ring); }
  textarea { flex: 1; border: none; background: none; outline: none; resize: none; font: inherit; font-size: 12.8px; color: var(--text-primary); line-height: 1.5; padding: 5px 0; max-height: 140px; }
  textarea::placeholder { color: var(--text-muted); }
</style>
