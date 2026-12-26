<script lang="ts">
  import { Bot, X, Send, Trash2, Sparkles, Plus, Pencil, Copy, Check, LoaderCircle, Volume2, SpellCheck, BookOpen, GraduationCap, MessagesSquare, Target, CircleHelp, Quote, Ellipsis, ScanText, Drama, Languages, Flag, BotMessageSquare } from "@lucide/svelte";
  import type { Component } from "svelte";
  import { fly } from "svelte/transition";
  import { tick } from "svelte";
  import AiGate from "./AiGate.svelte";
  import Select from "./Select.svelte";
  import { copyText, app, addWord, addedToast, openEditor, toast, toastError, updateWord, go } from "../lib/store.svelte";
  import { chat, push, byId, type Msg } from "../lib/chat.svelte";
  import {
    harvestPrompt, readHarvest, HARVEST_MAX_CHARS, fixPrompt, readFix, roleplaySystem, roleplayWords, readRoleplay, ROLEPLAY_OPEN, RP_HISTORY,
    WORD_ASKS, wordAskMessage, alternate, COMMANDS, matchCommands, parseCommand, type CommandId, type WordAsk,
  } from "../lib/assistantModes";
  import { meaningLang, sentenceLevel } from "../lib/prompts";
  import { normalize } from "../lib/search";
  import type { Word } from "../lib/types";
  import HarvestCard from "./assistant/HarvestCard.svelte";
  import FixCard from "./assistant/FixCard.svelte";
  import RolePlaySetup from "./assistant/RolePlaySetup.svelte";
  import { t, i18n, LANGS, catName } from "../lib/i18n/index.svelte";
  import { isPhone } from "../lib/platform";
  import { layer } from "../lib/layers.svelte";
  import { askText, askJson, aiErrorText, taskRun, withFallback } from "../lib/ai";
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
  const QUICK_ICON: Record<QuickTask, Component> = { text: ScanText, roleplay: Drama, add: Plus, fix: SpellCheck, explain: BookOpen, grammar: GraduationCap, talk: MessagesSquare, weak: Target, quiz: CircleHelp, example: Quote };
  let quickEl: HTMLDivElement | undefined = $state();
  let measureEl: HTMLDivElement | undefined = $state();
  let fit = $state<number>(QUICK_TASKS.length);
  let moreOpen = $state(false);
  const extra = $derived(QUICK_TASKS.slice(fit));
  layer(() => true, () => (app.assistantOpen = false));
  layer(() => moreOpen, () => (moreOpen = false));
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

  /* ---------------------------------------------------------------- slash commands (offline) */
  const cmdName = (id: CommandId) => t(`cmd.${id}`);
  let cmdIdx = $state(0);
  let cmdClosed = $state(false);
  const cmds = $derived(cmdClosed ? [] : matchCommands(input, cmdName));
  const slashHint = $derived(t("as.slashHint").split("/"));
  function pickCmd(id: CommandId) {
    input = "";
    cmdClosed = false;
    tick().then(autosize);
    quick(id, COMMANDS.find((c) => c.id === id)?.input ?? false);
  }

  /** the ordinary conversation, without the cards of the special modes */
  function chatHistory() {
    return alternate(chat.msgs.filter((m) => !m.error && !m.side && m.rp == null && m.text).slice(-12));
  }

  /** runs one request of a special mode, with the panel's busy state and an error bubble */
  async function guarded(fn: () => Promise<void>) {
    busy = true;
    scrollDown();
    try {
      await fn();
    } catch (e) {
      push({ role: "assistant", text: aiErrorText(e), error: true, side: true });
    } finally {
      busy = false;
      status = "";
      scrollDown();
      inputEl?.focus();
    }
  }

  function clearInput() {
    input = "";
    tick().then(autosize);
  }

  async function send(textOverride?: string, shown?: string) {
    let text = (textOverride ?? input).trim();
    if (!text || busy) return;
    if (textOverride == null) {
      const c = parseCommand(text, cmdName);
      if (c) {
        clearInput();
        const needs = COMMANDS.find((x) => x.id === c.id)?.input;
        if (needs && c.rest) {
          pending = c.id;
          input = c.rest;
          return send();
        }
        return quick(c.id, !!needs);
      }
      if (pending === "text" || pending === "fix") {
        const mode = pending;
        pending = null;
        clearInput();
        return mode === "text" ? harvest(text) : fixText(text);
      }
      if (pending) {
        shown = `${t(`chat.task.${pending}`)} · ${text}`;
        text = quickTaskMessage(pending, text, replyLang);
        pending = null;
      } else if (chat.rp) {
        clearInput();
        return rpTurn(text);
      } else if (aboutWord) {
        shown = text;
        text = wordAskMessage("free", aboutWord, text, replyLang);
      }
    }
    const history = chatHistory();
    clearInput();
    push({ role: "user", text, shown });
    busy = true;
    scrollDown();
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
      push({ role: "assistant", text: reply || (hasActions(actions) ? t("as.ready") : t("as.empty")), actions: hasActions(actions) ? actions : undefined });
    } catch (e) {
      push({ role: "assistant", text: aiErrorText(e), error: true });
    } finally {
      busy = false;
      status = "";
      scrollDown();
      inputEl?.focus();
    }
  }

  function quick(id: QuickTask, ask: boolean) {
    if (id === "roleplay") return rpSetup();
    if (!ask) {
      send(quickTaskMessage(id, "", replyLang), t(`chat.task.${id}`));
      return;
    }
    pending = id;
    inputEl?.focus();
  }

  /* ---------------------------------------------------------------- words from a text: 1 request */
  function harvest(raw: string) {
    const cut = raw.length > HARVEST_MAX_CHARS;
    const text = cut ? raw.slice(0, HARVEST_MAX_CHARS).replace(/\s+\S*$/, "") : raw;
    push({ role: "user", text, side: true });
    status = t("hv.reading");
    return guarded(async () => {
      const lang = meaningLang(app.prefs.meaningLang, i18n.lang);
      const res = await withFallback("addWord", (p, model) => askJson(p, { user: harvestPrompt(text, lang), model, temperature: 0.2, maxTokens: 4000 }));
      push({
        role: "assistant", text: "", side: true,
        harvest: { candidates: readHarvest(res), sel: [], filled: {}, added: [], dropped: [], filling: false, keepSentence: true, level: sentenceLevel(app.prefs.sentenceLevel), levelFilter: "", cut },
      });
    });
  }

  /* ---------------------------------------------------------------- text correction: 1 request */
  function fixText(raw: string) {
    // a long text is cut at a word; the user is told, or the end would seem to vanish from the correction
    const cut = raw.length > HARVEST_MAX_CHARS;
    const text = cut ? raw.slice(0, HARVEST_MAX_CHARS).replace(/\s+\S*$/, "") : raw;
    if (cut) toast(t("hv.cut"), "warn", { ms: 9000 });
    push({ role: "user", text, side: true });
    status = t("fx.checking");
    return guarded(async () => {
      const res = await withFallback("chat", (p, model) => askJson(p, { user: fixPrompt(text, replyLang), model, temperature: 0.1, maxTokens: 3000 }));
      push({ role: "assistant", text: "", side: true, fix: readFix(res, text) });
    });
  }

  /* ---------------------------------------------------------------- role play: 1 request per turn */
  function rpSetup() {
    push({ role: "assistant", text: "", side: true, rpSetup: { scenario: "bakery", level: sentenceLevel(app.prefs.sentenceLevel), words: roleplayWords(app.words).map((w) => w.id) } });
    scrollDown();
  }
  const rpTargets = (ids: string[]) => ids.map((id) => app.words.find((w) => w.id === id)).filter((w): w is Word => !!w);
  function rpStart(id: number) {
    const s = byId(id)?.rpSetup;
    if (!s || busy) return;
    rpEnd();
    s.started = true;
    chat.rp = { run: Date.now(), scenario: s.scenario, level: s.level, words: [...s.words] };
    rpAsk(null);
  }
  function rpTurn(text: string) {
    if (!chat.rp) return;
    push({ role: "user", text, rp: chat.rp.run });
    return rpAsk(text);
  }
  const sameText = (a: string, b: string) => a.replace(/[\s.!?]+$/, "").trim() === b.replace(/[\s.!?]+$/, "").trim();
  function rpAsk(text: string | null) {
    const rp = chat.rp;
    if (!rp) return;
    const system = roleplaySystem(rp.scenario, rp.level, rpTargets(rp.words), replyLang);
    // only the last turns go back, starting with the model's line after the opening request
    let turns = chat.msgs.filter((m) => m.rp === rp.run && !m.error).map((m) => ({ role: m.role, text: m.text }));
    if (text != null) turns = turns.slice(0, -1);
    turns = turns.slice(-RP_HISTORY);
    while (turns.length && turns[0].role === "user") turns.shift();
    const history = turns.length ? alternate([{ role: "user" as const, text: ROLEPLAY_OPEN }, ...turns]) : [];
    const mine = text != null ? [...chat.msgs].reverse().find((m) => m.rp === rp.run && m.role === "user") : undefined;
    return guarded(async () => {
      const raw = await withFallback("chat", (p, model) => askText(p, { system, user: text ?? ROLEPLAY_OPEN, history, model, temperature: 0.8, maxTokens: 1200 }));
      if (chat.rp?.run !== rp.run) return;
      const r = readRoleplay(raw);
      if (mine && r.fix && !sameText(r.fix.corrected, mine.text)) mine.correction = r.fix;
      push({ role: "assistant", text: r.text || "…", tr: r.tr, rp: rp.run });
    });
  }
  /** ends the scene; a short summary is made here, without a request */
  function rpEnd() {
    const rp = chat.rp;
    if (!rp) return;
    chat.rp = null;
    const mine = chat.msgs.filter((m) => m.rp === rp.run && !m.error);
    const users = mine.filter((m) => m.role === "user");
    if (!users.length) return;
    const all = normalize(mine.map((m) => m.text).join(" "));
    const seen = (w: Word) => {
      const n = normalize(w.word);
      return all.includes(n.length > 5 ? n.slice(0, n.length - 2) : n);
    };
    const targets = rpTargets(rp.words);
    push({
      role: "assistant", text: "", side: true,
      rpSummary: {
        scenario: rp.scenario, level: rp.level, turns: users.length,
        fixes: users.filter((m) => m.correction).map((m) => ({ said: m.text, corrected: m.correction!.corrected, why: m.correction!.why })),
        used: targets.filter(seen).map(fullWord),
        unused: targets.filter((w) => !seen(w)).map(fullWord),
      },
    });
    scrollDown();
  }

  /* ---------------------------------------------------------------- ask about a word */
  const aboutWord = $derived(app.assistantWord ? (app.words.find((w) => w.id === app.assistantWord) ?? null) : null);
  function askWord(kind: WordAsk) {
    const w = aboutWord;
    if (!w) return;
    send(wordAskMessage(kind, w, "", replyLang), `${fullWord(w)} · ${t(`wa.${kind}`)}`);
  }
  $effect(() => {
    if (app.assistantWord) tick().then(() => inputEl?.focus());
  });

  /** adds one offered word; the toast (with Undo) is the caller's */
  async function addOne(m: Msg, a: AddWordAction) {
    try {
      const w = await addWord(a);
      m.added = [...(m.added ?? []), a.word];
      return w;
    } catch (e) {
      toastError(e);
      return null;
    }
  }
  const undoAdds = (m: Msg, names: string[]) => () => (m.added = (m.added ?? []).filter((x) => !names.includes(x)));
  async function addAction(m: Msg, a: AddWordAction) {
    const w = await addOne(m, a);
    if (w) addedToast([w], undoAdds(m, [a.word]));
  }
  async function addAll(m: Msg) {
    const done: Word[] = [];
    const names: string[] = [];
    for (const a of m.actions?.adds ?? []) {
      if (m.added?.includes(a.word)) continue;
      const w = await addOne(m, a);
      if (w) { done.push(w); names.push(a.word); }
    }
    addedToast(done, undoAdds(m, names));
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
      // a review of given words: those that are due; when none is, they are practised instead
      const due = o.ids ? app.due.filter((w) => o.ids!.includes(w.id)).map((w) => w.id) : [];
      app.reviewFocus = due.length ? due : null;
      if (o.ids?.length && !due.length) {
        app.practiceFocus = o.ids;
        m.opened = true;
        go("practice");
        app.navKey++;
        return;
      }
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

  async function copy(m: Msg) {
    if (!(await copyText(m.text, false))) return;
    copied = m.id;
    setTimeout(() => (copied = null), 1400);
  }

  function key(e: KeyboardEvent) {
    if (cmds.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        cmdIdx = (cmdIdx + (e.key === "ArrowDown" ? 1 : cmds.length - 1)) % cmds.length;
        return;
      }
      if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
        e.preventDefault();
        pickCmd(cmds[Math.min(cmdIdx, cmds.length - 1)]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        cmdClosed = true;
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    } else if (e.key === "Escape" && pending) {
      e.stopPropagation();
      pending = null;
    }
  }
  function typed() {
    cmdIdx = 0;
    cmdClosed = false;
    autosize();
  }
  function autosize() {
    if (!inputEl) return;
    inputEl.style.height = "auto";
    inputEl.style.height = Math.min(140, inputEl.scrollHeight) + "px";
  }

  const placeholder = $derived.by(() => {
    const p = pending === "text" ? t("hv.ph") : chat.rp ? t("rp.ph") : t("as.ph");
    return isPhone() ? p.replace(/\s*\([^)]*\)$/, "") : p; // the keys in brackets mean nothing on a phone
  });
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
    <button class="icon-btn" data-tip={t("as.clear")} onclick={() => { chat.msgs = []; chat.rp = null; }} disabled={busy || !chat.msgs.length}><Trash2 /></button>
    <button class="icon-btn" aria-label={t("common.close")} onclick={() => (app.assistantOpen = false)}><X /></button>
  </div>

  <AiGate compact>
    <div class="list" bind:this={listEl}>
      {#if !chat.msgs.length}
        <div class="welcome anim-up">
          <div class="big"><Sparkles /></div>
          <p>{t("as.welcome")}</p>
          <p class="slash-hint">{slashHint[0]}<kbd>/</kbd>{slashHint.slice(1).join("/")}</p>
        </div>
      {/if}
      {#each chat.msgs as m (m.id)}
        <div class="msg {m.role}" class:error={m.error} class:wide={!!(m.harvest || m.fix || m.rpSetup || m.rpSummary)} in:fly={{ y: 8, duration: 180 }}>
          {#if m.text}<div class="bubble selectable" class:long={m.side && m.role === "user"} lang={m.rp != null || m.side ? "de" : undefined}>{m.shown ?? m.text}</div>{/if}
          {#if m.correction}
            <div class="corr"><Wand2 /><span class="c" lang="de">{m.correction.corrected}</span>{#if m.correction.why}<span class="why">{m.correction.why}</span>{/if}</div>
          {/if}
          {#if m.rp != null && m.role === "assistant" && m.showTr && m.tr}<div class="trtext">{m.tr}</div>{/if}
          {#if m.role === "assistant" && !m.error && m.text}
            <div class="tools" class:keep={m.rp != null}>
              {#if m.rp != null}
                <button class="icon-btn" data-tip={t("common.speak")} aria-label={t("common.speak")} onclick={() => speak(m.text)}><Volume2 /></button>
                {#if m.tr}<button class="icon-btn" class:on={m.showTr} data-tip={m.showTr ? t("rp.hideTr") : t("rp.showTr")} aria-label={t("rp.showTr")} onclick={() => (m.showTr = !m.showTr)}><Languages /></button>{/if}
              {/if}
              <button class="icon-btn" data-tip={t("as.copy")} onclick={() => copy(m)}>{#if copied === m.id}<Check />{:else}<Copy />{/if}</button>
            </div>
          {/if}
          {#if m.harvest}<HarvestCard id={m.id} />{/if}
          {#if m.fix}<FixCard fix={m.fix} />{/if}
          {#if m.rpSetup}<RolePlaySetup id={m.id} onstart={rpStart} disabled={busy} />{/if}
          {#if m.rpSummary}
            {@const S = m.rpSummary}
            <div class="card sum anim-pop">
              <div class="ch"><Flag />{t("rp.sumTitle")}<span class="muted">· {t(`rp.s.${S.scenario}`)} · {S.level}</span></div>
              <div class="sline">{t("rp.sumTurns", { n: S.turns })} · {t("rp.sumFixes", { n: S.fixes.length })}</div>
              {#if S.fixes.length}
                <div class="edits">
                  {#each S.fixes as f, i (i)}
                    <div class="ed" lang="de"><s>{f.said}</s><span class="to">{f.corrected}</span>{#if f.why}<span class="why" lang="">{f.why}</span>{/if}</div>
                  {/each}
                </div>
              {:else}
                <div class="sline ok-t">{t("rp.sumClean")}</div>
              {/if}
              {#if S.used.length}<div class="sline"><span class="muted">{t("rp.sumUsed")}</span> <span lang="de">{S.used.join(", ")}</span></div>{/if}
              {#if S.unused.length}<div class="sline"><span class="muted">{t("rp.sumUnused")}</span> <span lang="de">{S.unused.join(", ")}</span></div>{/if}
              <button class="btn btn-sm acts" onclick={rpSetup} disabled={busy}><Drama />{t("rp.again")}</button>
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
        <div class="msg assistant"><div class="bubble typing">{#if status === t("as.looking")}<SearchIcon />{status}{:else}<LoaderCircle class="spin" />{status || t("as.thinking")}{/if}</div></div>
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
      {#if cmds.length}
        <div class="cmd-menu" role="listbox" aria-label={t("as.commands")}>
          {#each cmds as id, i (id)}
            {@const Icon = QUICK_ICON[id]}
            <button class="mi" class:act={i === cmdIdx} role="option" aria-selected={i === cmdIdx} onmousedown={(e) => e.preventDefault()} onmouseenter={() => (cmdIdx = i)} onclick={() => pickCmd(id)}>
              <Icon /><span class="nm">/{cmdName(id)}</span><span class="ds">{t(`chat.task.${id}`)}</span>
            </button>
          {/each}
        </div>
      {/if}
      {#if chat.rp}
        {@const R = chat.rp}
        <div class="mbar rpbar">
          <Drama /><span class="grow">{t("rp.on", { s: t(`rp.s.${R.scenario}`), l: R.level })}</span>
          <button class="btn btn-sm" onclick={rpEnd} disabled={busy}><Flag />{t("rp.end")}</button>
        </div>
      {:else if aboutWord}
        {@const W = aboutWord}
        <div class="mbar about">
          <div class="row">
            <BotMessageSquare /><span class="grow">{t("wa.about")} <strong lang="de">{fullWord(W)}</strong></span>
            <button class="icon-btn" aria-label={t("common.close")} onclick={() => (app.assistantWord = null)}><X /></button>
          </div>
          <div class="asks">
            {#each WORD_ASKS as k (k)}<button class="chip" onclick={() => askWord(k)} disabled={busy}>{t(`wa.${k}`)}</button>{/each}
          </div>
        </div>
      {/if}
      {#if pending}
        <div class="pend">
          <span>{t(`chat.task.${pending}.q`)}</span>
          <button class="icon-btn" aria-label="×" onclick={() => (pending = null)}><X /></button>
        </div>
      {/if}
      <div class="box">
        <textarea bind:this={inputEl} bind:value={input} rows="1" placeholder={placeholder} onkeydown={key} oninput={typed}></textarea>
        <button class="btn btn-primary btn-icon" onclick={() => send()} disabled={busy || !input.trim()} aria-label={t("as.send")}><Send /></button>
      </div>
    </div>
  </AiGate>
</aside>

<style>
  .panel { width: 380px; flex-shrink: 0; display: flex; flex-direction: column; border-left: 1px solid var(--border); background: var(--bg-sidebar); min-height: 0; }
  .panel > :global(.gate) { margin: 14px; }
  /* a narrow window has no room for the page and the panel side by side: the panel floats over the page */
  @media (max-width: 1239px) {
    .panel { position: absolute; top: 0; right: 0; bottom: 0; z-index: 60; box-shadow: -14px 0 36px rgba(0, 0, 0, 0.38); }
  }
  .head { display: flex; align-items: center; gap: 4px; padding: 10px 10px 10px 14px; border-bottom: 1px solid var(--border); }
  .ttl { flex: 1; display: flex; align-items: center; gap: 10px; min-width: 0; }
  .ttl strong { display: block; font-size: 13px; }
  .sub { display: block; font-size: 11px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 170px; }
  .ava { width: 30px; height: 30px; border-radius: 9px; display: grid; place-items: center; background: var(--accent); color: #fff; }
  .ava :global(svg) { width: 16px; height: 16px; }
  .lang { width: 64px; flex-shrink: 0; }
  .list { flex: 1; overflow-y: auto; padding: 14px; display: flex; flex-direction: column; gap: 12px; min-height: 0; }
  .slash-hint { margin-top: 8px; font-size: 11.5px; color: var(--text-muted); }
  .slash-hint :global(kbd) { font: inherit; font-weight: 700; padding: 0 5px; border-radius: 4px; background: var(--bg-hover); color: var(--text-secondary); }
  .msg.wide { max-width: 100%; width: 100%; }
  .bubble.long { max-height: 180px; overflow-y: auto; font-size: 12.3px; }
  .corr { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 6px; max-width: 100%; font-size: 12px; padding: 5px 9px; border-radius: 8px; background: color-mix(in srgb, var(--sage) 12%, transparent); }
  .corr :global(svg) { width: 12px; height: 12px; color: var(--sage); align-self: center; }
  .corr .c { color: var(--sage); font-weight: 600; }
  .corr .why { flex-basis: 100%; color: var(--text-secondary); font-size: 11.5px; }
  .trtext { font-size: 12px; color: var(--text-secondary); padding: 0 4px; font-style: italic; }
  .tools.keep { opacity: 0.75; display: flex; gap: 2px; }
  .tools .icon-btn.on { color: var(--accent-text); }
  .sum { padding: 12px; display: flex; flex-direction: column; gap: 7px; }
  .sum .muted, .sline .muted { color: var(--text-muted); font-weight: 500; }
  .sline { font-size: 12.3px; color: var(--text-secondary); }
  .ok-t { color: var(--sage); }
  .ed .why { font-size: 11.5px; color: var(--text-muted); flex-basis: 100%; }
  .sum .ed { flex-direction: row; flex-wrap: wrap; gap: 2px 8px; }
  .sum .ed s { color: var(--text-muted); }
  .sum .ed .to { color: var(--sage); font-weight: 600; }
  .sum .acts { align-self: flex-start; }
  .cmd-menu {
    display: flex; flex-direction: column; gap: 1px; padding: 4px; margin-bottom: 6px; max-height: 260px; overflow-y: auto;
    background: var(--bg-elevated); border-radius: 8px; box-shadow: var(--shadow-lg); animation: popIn 0.12s ease;
  }
  .cmd-menu .mi.act { background: var(--bg-hover); }
  .cmd-menu .nm { font-weight: 600; min-width: 92px; }
  .cmd-menu .ds { color: var(--text-muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; }
  .mbar { display: flex; flex-direction: column; gap: 6px; margin-bottom: 6px; padding: 7px 9px; border-radius: 8px; background: var(--bg-elevated); border: 1px solid var(--border); font-size: 12px; }
  .mbar.rpbar { flex-direction: row; align-items: center; gap: 8px; }
  .mbar > :global(svg), .mbar .row > :global(svg) { width: 14px; height: 14px; color: var(--violet); flex-shrink: 0; }
  .mbar .row { gap: 7px; }
  .mbar .icon-btn { width: 20px; height: 20px; }
  .mbar .btn-sm { height: 24px; font-size: 11.5px; }
  .asks { display: flex; flex-wrap: wrap; gap: 4px; }
  .asks .chip { height: 22px; font-size: 11px; }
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
