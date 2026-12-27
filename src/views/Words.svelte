<script lang="ts">
  import { Search, X, Plus, Upload, Download, Pencil, Trash2, Volume2, Copy, Tags, GraduationCap, RotateCcw, CalendarClock, ChevronDown, SearchX, BookOpen, Check, Rows3, Rows2, Info, BotMessageSquare } from "@lucide/svelte";
  import { onMount, tick } from "svelte";
  import { copyText, app, deleteWords, openEditor, askAssistant, openExport, updateWord, updateWords, confirmDialog, toast, toastError, setPrefs } from "../lib/store.svelte";
  import { t, fmtNum, fmtDate, fmtDateTime, relDay, catName } from "../lib/i18n/index.svelte";
  import { searchWords, hasExactMatch } from "../lib/search";
  import { isDue, isLearned, isNew, learnPercent } from "../lib/srs";
  import { fullWord, lastSeen, localDay } from "../lib/util";
  import { isPhone } from "../lib/platform";
  import { layer } from "../lib/layers.svelte";
  import { speak } from "../lib/speech";
  import type { Article, Word } from "../lib/types";
  import Select from "../components/Select.svelte";

  type Sort = "newest" | "oldest" | "az" | "za" | "progress" | "mistakes" | "next";
  type Status = "" | "new" | "learning" | "learned" | "due" | "hard";

  let q = $state("");
  const preset = app.wordsFilter;
  app.wordsFilter = null;
  let fArticle = $state<"" | Article>(preset?.article ?? "");
  let fCat = $state(preset?.cat ?? "");
  let fStatus = $state<Status>(preset?.status ?? "");
  let sort = $state<Sort>("newest");
  let selected = $state<Set<string>>(new Set());
  let activeId = $state<string | null>(app.wordsFocus);
  let anchor = $state<string | null>(null);
  let menu = $state<{ x: number; y: number; id: string } | null>(null);
  let bulkCat = $state(false);
  let scrollEl: HTMLDivElement | undefined = $state();
  let scrollTop = $state(0);
  let viewH = $state(600);
  let searchEl: HTMLInputElement | undefined = $state();

  const compact = $derived((app.prefs.listDensity ?? "compact") === "compact");
  // a finger needs more room than a mouse
  const ROW = $derived(isPhone() ? 56 : compact ? 34 : 44);

  const filtered = $derived.by(() => {
    const now = app.now;
    let list = q.trim() ? searchWords(app.words, q) : app.words;
    if (fArticle) list = list.filter((w) => w.article === fArticle);
    if (fCat) list = list.filter((w) => w.category.includes(fCat));
    if (fStatus === "new") list = list.filter(isNew);
    else if (fStatus === "learned") list = list.filter(isLearned);
    else if (fStatus === "learning") list = list.filter((w) => !isNew(w) && !isLearned(w));
    else if (fStatus === "due") list = list.filter((w) => isDue(w, now));
    else if (fStatus === "hard") list = list.filter((w) => w.mistakes > 0);
    if (q.trim()) return list; // search keeps its relevance order
    const s = [...list];
    const cmp = (a: string, b: string) => a.localeCompare(b, "de", { sensitivity: "base" });
    switch (sort) {
      case "newest": s.sort((a, b) => b.createdAt.localeCompare(a.createdAt)); break;
      case "oldest": s.sort((a, b) => a.createdAt.localeCompare(b.createdAt)); break;
      case "az": s.sort((a, b) => cmp(a.word, b.word)); break;
      case "za": s.sort((a, b) => cmp(b.word, a.word)); break;
      case "progress": s.sort((a, b) => learnPercent(a) - learnPercent(b) || lastSeen(a) - lastSeen(b)); break;
      case "mistakes": s.sort((a, b) => b.mistakes - a.mistakes); break;
      case "next": s.sort((a, b) => a.nextReview.localeCompare(b.nextReview)); break;
    }
    return s;
  });

  const noExact = $derived(q.trim().length > 2 && filtered.length > 0 && !hasExactMatch(app.words, q));
  const anyFilter = $derived(!!(q || fArticle || fCat || fStatus));
  const active = $derived(activeId ? app.words.find((w) => w.id === activeId) ?? null : null);
  // only what is on the list now: words hidden by a search or filter are never deleted or changed unseen
  const shownIds = $derived(new Set(filtered.map((w) => w.id)));
  const selIds = $derived([...selected].filter((id) => shownIds.has(id)));
  $effect(() => {
    // a search or filter hid some ticked words: untick them, so the counts and the "all" box stay true
    if ([...selected].some((id) => !shownIds.has(id))) selected = new Set(selIds);
  });

  // virtual window
  const start = $derived(Math.max(0, Math.floor(scrollTop / ROW) - 8));
  const end = $derived(Math.min(filtered.length, Math.ceil((scrollTop + viewH) / ROW) + 8));
  const visible = $derived(filtered.slice(start, end));

  onMount(() => {
    const ro = new ResizeObserver(() => (viewH = scrollEl?.clientHeight ?? 600));
    if (scrollEl) ro.observe(scrollEl);
    if (app.wordsFocus) {
      const i = filtered.findIndex((w) => w.id === app.wordsFocus);
      app.wordsFocus = null;
      if (i >= 0) tick().then(() => scrollTo(i));
    }
    return () => ro.disconnect();
  });

  function scrollTo(i: number) {
    if (!scrollEl) return;
    const top = i * ROW;
    if (top < scrollEl.scrollTop) scrollEl.scrollTop = top;
    else if (top + ROW > scrollEl.scrollTop + scrollEl.clientHeight - ROW) scrollEl.scrollTop = top - scrollEl.clientHeight + ROW * 2;
  }

  function clickRow(e: MouseEvent, w: Word) {
    if (held) { held = false; return; } // the finger that ticked it goes up
    if (isPhone() && selected.size) { toggle(w.id); return; }
    if (e.ctrlKey) {
      toggle(w.id);
      anchor = w.id;
    } else if (e.shiftKey && anchor && filtered.some((x) => x.id === anchor)) {
      const a = filtered.findIndex((x) => x.id === anchor);
      const b = filtered.findIndex((x) => x.id === w.id);
      const [lo, hi] = a < b ? [a, b] : [b, a];
      selected = new Set(filtered.slice(lo, hi + 1).map((x) => x.id));
    } else {
      // while ticking, a plain click on a row ticks/unticks it instead of throwing the ticks away
      if (selected.size) toggle(w.id);
      anchor = w.id;
    }
    activeId = w.id;
  }
  /* Phone: holding a word ticks it, and while words are ticked a tap ticks the next one.
     "Back" first unticks, then closes the word that is open. */
  let hold: ReturnType<typeof setTimeout> | undefined;
  let held = false, downAt = { x: 0, y: 0 };
  function press(e: PointerEvent, w: Word) {
    clearTimeout(hold);
    held = false;
    if (!isPhone() || e.button) return;
    downAt = { x: e.clientX, y: e.clientY };
    hold = setTimeout(() => { held = true; toggle(w.id); navigator.vibrate?.(12); }, 430);
  }
  function moved(e: PointerEvent) {
    if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 10) clearTimeout(hold);
  }
  function release() { clearTimeout(hold); }
  layer(() => isPhone() && selected.size > 0, () => (selected = new Set()));
  layer(() => isPhone() && !!active, () => (activeId = null));
  layer(() => bulkCat, () => (bulkCat = false));
  layer(() => !!menu, () => (menu = null));

  function toggle(id: string) {
    const s = new Set(selected);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    selected = s;
  }
  function selectAll() {
    selected = selected.size === filtered.length ? new Set() : new Set(filtered.map((w) => w.id));
  }

  function clear() {
    q = ""; fArticle = ""; fCat = ""; fStatus = "";
  }

  async function del(ids: string[]) {
    if (!ids.length) return;
    const one = ids.length === 1 ? app.words.find((w) => w.id === ids[0]) : null;
    const ok = await confirmDialog({
      title: one ? t("w.del.one", { w: fullWord(one) }) : t("w.del.title", { n: ids.length }),
      text: t("w.del.text"), ok: t("common.delete"), danger: true,
    });
    if (!ok) return;
    try {
      const n = await deleteWords(ids);
      selected = new Set();
      if (activeId && ids.includes(activeId)) activeId = null;
      toast(t("w.deleted", { n }));
    } catch (e) {
      toastError(e);
    }
  }

  async function bulk(kind: "learned" | "reset" | "due") {
    const ids = selIds.length ? selIds : active ? [active.id] : [];
    if (!ids.length) return;
    const now = new Date();
    const patch =
      kind === "learned"
        ? { repetition: 5, interval: 14, nextReview: new Date(now.getTime() + 14 * 86_400_000).toISOString() }
        : kind === "reset"
          ? { repetition: 0, interval: 1, easeFactor: 2.5, nextReview: now.toISOString(), mistakes: 0, lapses: 0, difficultyLevel: 0 }
          : { nextReview: now.toISOString() };
    try {
      await updateWords(ids, patch);
      toast(t(kind === "learned" ? "w.markedLearned" : kind === "reset" ? "w.resetDone" : "w.dueNowDone", { n: ids.length }));
    } catch (e) {
      toastError(e);
    }
  }

  async function setCat(c: string, add: boolean) {
    bulkCat = false;
    const ids = selIds;
    try {
      if (add) {
        // add to each word's own list: one call per distinct category set
        const groups = new Map<string, string[]>();
        for (const w of app.words.filter((x) => ids.includes(x.id))) {
          const next = [...new Set([...w.category.filter((x) => x !== "Genel" || c === "Genel"), c])];
          const k = JSON.stringify(next);
          groups.set(k, [...(groups.get(k) ?? []), w.id]);
        }
        for (const [k, g] of groups) await updateWords(g, { category: JSON.parse(k) });
      } else await updateWords(ids, { category: [c] });
      toast(t("w.catDone", { n: ids.length }));
    } catch (e) {
      toastError(e);
    }
  }

  function copyWord(w: Word) {
    copyText(`${fullWord(w)} — ${w.translation}`);
  }

  function keys(e: KeyboardEvent) {
    if (app.editor.open || app.paletteOpen || app.confirmReq || app.importOpen || app.exportReq.open) return;
    const tag = (e.target as HTMLElement).tagName;
    if (e.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA") { e.preventDefault(); searchEl?.focus(); return; }
    if (tag === "TEXTAREA" || (tag === "INPUT" && e.target !== searchEl) || tag === "SELECT") return;
    const i = active ? filtered.findIndex((w) => w.id === active.id) : -1;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = Math.max(0, Math.min(filtered.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)));
      if (filtered[n]) { activeId = filtered[n].id; anchor = activeId; scrollTo(n); }
    } else if (e.key === "Enter" && active && e.target !== searchEl) { e.preventDefault(); openEditor(active); }
    else if (e.key === "Delete" && e.target !== searchEl) { e.preventDefault(); del(selIds.length ? selIds : active ? [active.id] : []); }
    else if (e.ctrlKey && e.key.toLowerCase() === "a" && e.target !== searchEl) { e.preventDefault(); selected = new Set(filtered.map((w) => w.id)); }
    else if (e.key === "Escape") { if (menu) menu = null; else if (selected.size) selected = new Set(); else if (q && e.target === searchEl) q = ""; }
  }

  // advanced schedule editing in the detail panel
  let srsInterval = $state(0);
  let srsNext = $state("");
  // only when the word or its date is another one: what is being typed here survives a synchronisation
  const srsOf = $derived(active ? JSON.stringify([active.id, active.interval, active.nextReview]) : "");
  $effect(() => {
    if (!srsOf) return;
    const [, interval, next] = JSON.parse(srsOf) as [string, number, string];
    srsInterval = interval;
    // the local day: the stored time is UTC, which is the day before for a review due early in the morning
    srsNext = localDay(new Date(next));
  });
  async function saveSrs() {
    if (!active) return;
    const d = new Date(srsNext + "T08:00:00");
    if (isNaN(d.getTime())) return;
    try {
      await updateWord(active.id, { interval: Math.max(1, Math.round(srsInterval)), nextReview: d.toISOString() });
      toast(t("common.saved"));
    } catch (e) {
      toastError(e);
    }
  }

  const SORTS: Sort[] = ["newest", "oldest", "az", "za", "progress", "mistakes", "next"];
  const STATUSES: Status[] = ["new", "learning", "learned", "due", "hard"];
  const statusLabel = (s: Status) => (s === "new" ? t("stat.new") : s === "learning" ? t("stat.learning") : s === "learned" ? t("stat.learned") : s === "due" ? t("w.s.due") : t("w.s.hard"));
  const diffLabel = (w: Word) => (!w.reviews ? t("sx.diff.none") : w.difficultyLevel < 25 ? t("sx.diff.easy") : w.difficultyLevel < 55 ? t("sx.diff.medium") : t("sx.diff.hard"));
</script>

<svelte:window onkeydown={keys} onclick={() => { menu = null; bulkCat = false; }} />

<div class="words">
  <div class="main-col">
    <div class="head">
      <div>
        <div class="page-title">{t("w.title")}</div>
        <div class="page-sub">{anyFilter ? t("w.shown", { n: fmtNum(filtered.length), t: fmtNum(app.words.length) }) : t("w.count", { n: fmtNum(app.words.length) })}</div>
      </div>
      <div class="row" data-tour="words-io">
        <button class="btn" data-tip={t("w.import")} onclick={() => (app.importOpen = true)}><Upload /><span class="lbl">{t("w.import")}</span></button>
        <button class="btn" onclick={() => openExport(selIds.length ? selIds : null, anyFilter ? filtered.map((w) => w.id) : null)} data-tip={t("w.export")}><Download /><span class="lbl">{t("w.export")}</span></button>
        <button class="btn btn-primary" onclick={() => openEditor()}><Plus />{t("w.add")}</button>
      </div>
    </div>

    <div class="toolbar" data-tour="words-toolbar">
      <div class="with-icon search">
        <Search />
        <input class="input" bind:this={searchEl} bind:value={q} placeholder={t("w.search")} spellcheck="false" />
        {#if q}<button class="icon-btn clr" aria-label="×" onclick={() => { q = ""; searchEl?.focus(); }}><X /></button>{:else}<span class="kbd slash">/</span>{/if}
      </div>
      <div class="fsel"><Select size="sm" class={fArticle ? "set" : ""} prefix="{t("w.article")}:" bind:value={fArticle}
        options={[{ value: "", label: t("common.all") }, { value: "der", label: "der" }, { value: "die", label: "die" }, { value: "das", label: "das" }, { value: "none", label: t("w.none") }]} /></div>
      <div class="fsel"><Select size="sm" class={fCat ? "set" : ""} prefix="{t("w.category")}:" bind:value={fCat} minWidth={220}
        options={[{ value: "", label: t("common.all") }, ...app.categories.map((c) => ({ value: c, label: catName(c) }))]} /></div>
      <div class="fsel"><Select size="sm" class={fStatus ? "set" : ""} prefix="{t("w.status")}:" bind:value={fStatus}
        options={[{ value: "", label: t("common.all") }, ...STATUSES.map((x) => ({ value: x, label: statusLabel(x) }))]} /></div>
      <div class="fsel" data-tip={q.trim() ? t("w.sortSearch") : null}><Select size="sm" prefix="{t("w.sortBy")}:" bind:value={sort} disabled={!!q.trim()}
        options={SORTS.map((x) => ({ value: x, label: t(`w.sort.${x}`) }))} /></div>
      {#if anyFilter}<button class="btn btn-ghost btn-sm" onclick={clear}><X />{t("w.clear")}</button>{/if}
      <span class="grow"></span>
      <div class="seg dens">
        <button class:on={compact} aria-label={t("se.density.compact")} data-tip={t("se.density.compact")} onclick={() => setPrefs({ listDensity: "compact" })}><Rows3 /></button>
        <button class:on={!compact} aria-label={t("se.density.comfortable")} data-tip={t("se.density.comfortable")} onclick={() => setPrefs({ listDensity: "comfortable" })}><Rows2 /></button>
      </div>
    </div>

    {#if noExact}<div class="alert info note"><Info />{t("w.noExact", { q })}</div>{/if}

    {#if selIds.length}
      <div class="bulkwrap"><div class="bulk anim-pop">
        <strong>{t("w.selected", { n: selIds.length })}</strong>
        <div class="catwrap">
          <button class="btn btn-sm" data-tip={t("w.sel.category")} onclick={(e) => { e.stopPropagation(); bulkCat = !bulkCat; }}><Tags /><span class="lbl">{t("w.sel.category")}</span><ChevronDown /></button>
          {#if bulkCat}
            {#if isPhone()}<div class="page-shade over"></div>{/if}
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div class="dd anim-pop" onclick={(e) => e.stopPropagation()}>
              <div class="ddh">{t("w.sel.category")}</div>
              {#each app.categories as c (c)}
                <div class="ddr"><button class="ddi" onclick={() => setCat(c, false)}>{catName(c)}</button><button class="ddp" data-tip={t("w.sel.addCategory")} onclick={() => setCat(c, true)}><Plus /></button></div>
              {/each}
            </div>
          {/if}
        </div>
        <button class="btn btn-sm" data-tip={t("w.sel.learned")} onclick={() => bulk("learned")}><GraduationCap /><span class="lbl">{t("w.sel.learned")}</span></button>
        <button class="btn btn-sm" data-tip={t("w.sel.dueNow")} onclick={() => bulk("due")}><CalendarClock /><span class="lbl">{t("w.sel.dueNow")}</span></button>
        <button class="btn btn-sm" data-tip={t("w.sel.reset")} onclick={() => bulk("reset")}><RotateCcw /><span class="lbl">{t("w.sel.reset")}</span></button>
        <button class="btn btn-sm" data-tip={t("w.sel.export")} onclick={() => openExport(selIds, null)}><Download /><span class="lbl">{t("w.sel.export")}</span></button>
        <button class="btn btn-sm btn-danger" data-tip={t("common.delete")} onclick={() => del(selIds)}><Trash2 /><span class="lbl">{t("common.delete")}</span></button>
        <span class="grow"></span>
        <button class="btn btn-sm btn-ghost" data-tip={t("w.sel.none")} onclick={() => (selected = new Set())}><X /><span class="lbl">{t("w.sel.none")}</span></button>
      </div></div>
    {/if}

    <div class="table" data-tour="words-table" class:compact>
      <div class="tr th">
        <span class="c-chk"><button class="chk" class:on={selected.size > 0 && selected.size === filtered.length} class:part={selected.size > 0 && selected.size < filtered.length} onclick={selectAll} aria-label={t("w.sel.all")}><Check /></button></span>
        <span class="c-art"></span>
        <span class="c-word">{t("w.col.word")}</span>
        <span class="c-mean">{t("w.col.meaning")}</span>
        <span class="c-cat">{t("w.col.category")}</span>
        <span class="c-prog">{t("w.col.progress")}</span>
        <span class="c-next">{t("w.col.next")}</span>
        <span class="c-mis">{t("w.col.mistakes")}</span>
      </div>
      <div class="scroll" bind:this={scrollEl} onscroll={() => (scrollTop = scrollEl?.scrollTop ?? 0)}>
        {#if !filtered.length}
          <div class="empty">
            <div class="empty-icon">{#if app.words.length}<SearchX />{:else}<BookOpen />{/if}</div>
            <h3>{app.words.length ? t("w.empty.title") : t("today.empty.title")}</h3>
            <p>{app.words.length ? t("w.empty.text") : t("today.empty.text")}</p>
            {#if anyFilter}<button class="btn" onclick={clear}>{t("w.clear")}</button>{:else}<button class="btn btn-primary" onclick={() => openEditor()}><Plus />{t("w.add")}</button>{/if}
          </div>
        {:else}
          <div style="height:{filtered.length * ROW}px;position:relative">
            {#each visible as w, k (w.id)}
              {@const due = isDue(w, app.now)}
              {@const pct = learnPercent(w)}
              <!-- svelte-ignore a11y_click_events_have_key_events -->
              <!-- svelte-ignore a11y_no_static_element_interactions -->
              <div
                class="tr row-i" class:active={activeId === w.id} class:picked={selected.has(w.id)}
                style="top:{(start + k) * ROW}px;height:{ROW}px"
                onclick={(e) => clickRow(e, w)}
                ondblclick={() => !isPhone() && openEditor(w)}
                onpointerdown={(e) => press(e, w)} onpointermove={moved} onpointerup={release} onpointercancel={release}
                oncontextmenu={(e) => { e.preventDefault(); if (isPhone()) return; activeId = w.id; menu = { x: e.clientX, y: e.clientY, id: w.id }; }}
              >
                <span class="c-chk"><button class="chk" class:on={selected.has(w.id)} onclick={(e) => { e.stopPropagation(); toggle(w.id); anchor = w.id; }} aria-label="✓"><Check /></button></span>
                <span class="c-art"><span class="art {w.article}">{w.article === "none" ? "—" : w.article}</span></span>
                <span class="c-word ellipsis"><b>{w.word}</b></span>
                <span class="c-mean ellipsis">{w.translation}</span>
                <span class="c-cat ellipsis">{w.category.map(catName).join(", ")}</span>
                <span class="c-prog"><span class="pbar"><i style="width:{pct}%;background:{pct >= 100 ? 'var(--sage)' : 'var(--accent)'}"></i></span><span class="tabular pn">{pct}%</span></span>
                <span class="c-next" class:due>{due ? t("time.now") : relDay(w.nextReview)}</span>
                <span class="c-mis tabular" class:bad={w.mistakes > 0}>{w.mistakes || "·"}</span>
              </div>
            {/each}
          </div>
        {/if}
      </div>
    </div>
    <div class="foot hint">{t("w.keys")}</div>
  </div>

  {#if active && isPhone()}
    <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
    <div class="page-shade" onclick={() => (activeId = null)}></div>
  {/if}
  <aside class="detail" class:open={!!active}>
    <button class="icon-btn d-close" aria-label={t("common.close")} onclick={() => (activeId = null)}><X /></button>
    {#if active}
      {#key active.id}
        <div class="d-in anim-pop">
          <div class="d-head">
            <span class="art {active.article}">{active.article === "none" ? "—" : active.article}</span>
            <h2 class="selectable">{active.word}</h2>
          </div>
          <p class="d-mean selectable">{active.translation}</p>
          <div class="row" style="gap:6px">
            <button class="btn btn-sm btn-primary" onclick={() => openEditor(active)}><Pencil />{t("common.edit")}</button>
            <button class="btn btn-sm" onclick={() => speak(fullWord(active))}><Volume2 />{t("common.speak")}</button>
            <button class="btn btn-sm btn-icon" data-tip={t("wa.ask")} aria-label={t("wa.ask")} onclick={() => askAssistant(active)}><BotMessageSquare /></button>
            <button class="btn btn-sm btn-icon" data-tip={t("common.copy")} onclick={() => copyWord(active)}><Copy /></button>
            <button class="btn btn-sm btn-icon" data-tip={t("common.delete")} onclick={() => del([active.id])}><Trash2 /></button>
          </div>
          {#if active.sentence}<div class="blk"><span class="label">{t("rv.example")}</span><p class="selectable it">„{active.sentence}“</p></div>{/if}
          {#if active.grammarInfo}<div class="blk"><span class="label">{t("rv.grammar")}</span><p class="selectable">{active.grammarInfo}</p></div>{/if}
          <div class="cats">{#each active.category as c (c)}<span class="badge">{catName(c)}</span>{/each}</div>

          <div class="divider"></div>
          <div class="kv">
            <span>{t("w.col.progress")}</span><b>{learnPercent(active)}%</b>
            <span>{t("w.d.next")}</span><b class:due={isDue(active, app.now)}>{isDue(active, app.now) ? t("time.now") : relDay(active.nextReview)}</b>
            <span>{t("w.d.interval")}</span><b>{t("time.days", { n: active.interval })}</b>
            <span>{t("w.d.reviews")}</span><b>{active.reviews}</b>
            <span>{t("w.col.mistakes")}</span><b>{active.mistakes}</b>
            <span>{t("w.d.difficulty")}</span><b>{diffLabel(active)}{active.reviews ? ` · ${active.difficultyLevel}` : ""}</b>
            <span>{t("w.d.ease")}</span><b>{active.easeFactor.toFixed(2)}</b>
            <span>{t("w.d.last")}</span><b>{active.lastReview ? fmtDateTime(active.lastReview) : t("w.d.never")}</b>
            <span>{t("w.d.added")}</span><b>{fmtDate(active.createdAt)}</b>
          </div>

          <details class="srs">
            <summary>{t("w.d.srs")}</summary>
            <p class="hint">{t("w.d.srsHint")}</p>
            <div class="row" style="margin-top:8px">
              <div class="field grow"><label for="si">{t("w.d.interval")}</label><input id="si" class="input" type="number" min="1" max="365" bind:value={srsInterval} /></div>
              <div class="field grow"><label for="sn">{t("w.d.next")}</label><input id="sn" class="input" type="date" bind:value={srsNext} /></div>
            </div>
            <button class="btn btn-sm" style="margin-top:8px" onclick={saveSrs}><Check />{t("common.save")}</button>
          </details>
        </div>
      {/key}
    {:else}
      <div class="empty d-empty">
        <div class="empty-icon"><BookOpen /></div>
        <h3>{t("w.d.none")}</h3>
        <p>{t("w.d.noneText")}</p>
      </div>
    {/if}
  </aside>
</div>

{#if menu}
  {@const w = app.words.find((x) => x.id === menu?.id)}
  {#if w}
    <div class="ctx anim-pop" style="left:{Math.min(menu.x, innerWidth - 210)}px;top:{Math.min(menu.y, innerHeight - 240)}px">
      <button onclick={() => openEditor(w)}><Pencil />{t("w.ctx.edit")}<span class="kbd">Enter</span></button>
      <button onclick={() => speak(fullWord(w))}><Volume2 />{t("w.ctx.speak")}</button>
      <button onclick={() => copyWord(w)}><Copy />{t("w.ctx.copy")}</button>
      <button onclick={() => askAssistant(w)}><BotMessageSquare />{t("wa.ask")}</button>
      <div class="sepl"></div>
      <button onclick={() => updateWords([w.id], { nextReview: new Date().toISOString() }).then(() => toast(t("w.dueNowDone", { n: 1 })))}><CalendarClock />{t("w.sel.dueNow")}</button>
      <button onclick={() => { selected = new Set([w.id]); bulk("reset"); }}><RotateCcw />{t("w.sel.reset")}</button>
      <div class="sepl"></div>
      <button class="danger" onclick={() => del(selIds.includes(w.id) ? selIds : [w.id])}><Trash2 />{t("common.delete")}<span class="kbd">Del</span></button>
    </div>
  {/if}
{/if}

<style>
  .words { height: 100%; display: flex; min-height: 0; }
  .main-col { flex: 1; min-width: 0; display: flex; flex-direction: column; padding: 20px 0 0 24px; }
  .head { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; padding-right: 20px; margin-bottom: 14px; container-type: inline-size; }
  .head > div:first-child { min-width: 0; }
  .head .btn:not(.btn-primary)[data-tip]:hover::after { display: none; }
  @container (max-width: 520px) { .head .lbl { display: none; } .head .btn:not(.btn-primary) { width: 30px; padding: 0; } .head .btn:not(.btn-primary)[data-tip]:hover::after { display: block; } }
  .toolbar { display: flex; align-items: center; gap: 8px; padding-right: 20px; margin-bottom: 10px; flex-wrap: wrap; }
  .search { width: 280px; }
  .search .input { height: 32px; padding-right: 30px; }
  .clr { position: absolute; right: 3px; top: 3px; width: 26px; height: 26px; }
  .slash { position: absolute; right: 8px; top: 7px; pointer-events: none; }
  .fsel { width: auto; max-width: 230px; min-width: 0; }
  .fsel :global(.sel-trigger.set) { background: var(--accent-soft); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 45%, transparent); }
  .dens button { padding: 0 7px; }
  .note { margin: 0 20px 10px 0; }
  .bulkwrap { container-type: inline-size; margin: 0 20px 10px 0; }
  .bulk { display: flex; align-items: center; gap: 6px; padding: 6px 8px 6px 12px; border-radius: 8px; background: var(--accent-soft); white-space: nowrap; }
  /* labels show while they fit; otherwise icons only, with the name as a tooltip */
  .bulk .btn[data-tip]:hover::after { display: none; }
  @container (max-width: 760px) { .bulk .lbl { display: none; } .bulk .btn { padding: 0 7px; } .bulk .btn[data-tip]:hover::after { display: block; } }
  .bulk strong { font-size: 12.5px; margin-right: 6px; color: var(--accent-text); }
  .catwrap { position: relative; }
  .dd { position: absolute; top: calc(100% + 6px); left: 0; z-index: 60; min-width: 220px; max-height: 300px; overflow-y: auto; padding: 5px; border-radius: 9px; background: var(--bg-elevated); border: 1px solid var(--border-strong); box-shadow: var(--shadow-lg); }
  .ddh { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted); font-weight: 700; padding: 6px 8px; }
  .ddr { display: flex; gap: 2px; }
  .ddi, .ddp { border: none; background: none; height: 30px; border-radius: 6px; cursor: default; color: var(--text-primary); font-size: 12.5px; }
  .ddi { flex: 1; text-align: left; padding: 0 8px; }
  .ddp { width: 30px; display: grid; place-items: center; color: var(--text-muted); }
  .ddp :global(svg) { width: 14px; height: 14px; }
  .ddi:hover, .ddp:hover { background: var(--bg-hover); }
  .table { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; border-top: 1px solid var(--border); container-type: inline-size; container-name: words; }
  /* the gutter is always reserved, so rows line up with the header whether or not the list scrolls */
  .scroll { flex: 1; overflow-y: auto; overflow-x: hidden; min-height: 0; scrollbar-gutter: stable; }
  .tr { display: grid; grid-template-columns: 34px 46px minmax(110px, 1.1fr) minmax(120px, 1.6fr) minmax(90px, 1fr) 104px 96px 50px; align-items: center; gap: 8px; padding-right: 16px; font-size: 13.5px; }
  .th { padding-right: 28px; height: 32px; font-size: 12px; font-weight: 500; color: var(--text-muted); border-bottom: 1px solid var(--border); }
  .row-i { position: absolute; left: 0; right: 0; border-bottom: 1px solid color-mix(in srgb, var(--border) 60%, transparent); cursor: default; }
  .row-i:hover { background: var(--bg-hover); }
  .row-i.picked { background: var(--accent-soft); }
  .row-i.active { background: var(--bg-active); }
  .row-i.picked.active { background: color-mix(in srgb, var(--accent) 22%, transparent); }
  .c-word b { font-weight: 600; }
  .c-mean { color: var(--text-secondary); }
  .c-cat { color: var(--text-muted); font-size: 12px; }
  .c-prog { display: flex; align-items: center; gap: 7px; }
  .pbar { flex: 1; height: 5px; border-radius: 5px; background: var(--bg-hover); overflow: hidden; max-width: 60px; }
  .pbar i { display: block; height: 100%; border-radius: 5px; }
  .pn { font-size: 11px; color: var(--text-muted); width: 32px; }
  .c-next { font-size: 12px; color: var(--text-muted); }
  .c-next.due { color: var(--accent-text); font-weight: 600; }
  .c-mis { text-align: center; color: var(--text-muted); }
  .c-mis.bad { color: var(--danger); font-weight: 600; }
  .c-chk { display: flex; justify-content: center; }
  .chk { width: 16px; height: 16px; border-radius: 4px; border: 1.5px solid var(--border-strong); background: transparent; display: grid; place-items: center; cursor: default; color: transparent; padding: 0; transition: all 0.12s; }
  .chk :global(svg) { width: 11px; height: 11px; stroke-width: 3; }
  .row-i:not(:hover) .chk:not(.on), .th .chk:not(.on):not(.part) { opacity: 0.55; }
  .chk.on { background: var(--accent); border-color: var(--accent); color: #fff; }
  .chk.part { background: var(--accent-soft); border-color: var(--accent); }
  .compact .art { height: 19px; }
  .foot { padding: 7px 0; border-top: 1px solid var(--border); }
  .detail { width: 320px; flex-shrink: 0; border-left: 1px solid var(--border); background: var(--bg-sidebar); overflow-y: auto; scrollbar-gutter: stable; }
  .d-close { display: none; }
  .d-in { padding: 20px 6px 20px 18px; display: flex; flex-direction: column; gap: 12px; }
  .d-head { display: flex; align-items: center; gap: 10px; }
  .d-head h2 { font-family: var(--font-display); font-size: 24px; font-weight: 700; letter-spacing: -0.02em; word-break: break-word; }
  .d-mean { font-size: 14.5px; color: var(--text-primary); font-weight: 500; }
  .blk { display: flex; flex-direction: column; gap: 3px; padding: 9px 11px; border-radius: 8px; background: var(--bg-elevated); border: 1px solid var(--border); }
  .blk p { font-size: 12.8px; line-height: 1.5; }
  .it { font-style: italic; }
  .cats { display: flex; gap: 5px; flex-wrap: wrap; }
  .kv { display: grid; grid-template-columns: auto 1fr; gap: 7px 14px; font-size: 12px; }
  .kv span { color: var(--text-muted); }
  .kv b { font-weight: 500; text-align: right; }
  .kv b.due { color: var(--accent-text); }
  .srs summary { cursor: default; font-size: 12px; font-weight: 600; color: var(--text-secondary); }
  .srs .input { height: 30px; }
  .d-empty { height: 100%; }
  .ctx { position: fixed; z-index: 1150; min-width: 200px; padding: 5px; border-radius: 9px; background: var(--bg-elevated); border: 1px solid var(--border-strong); box-shadow: var(--shadow-lg); }
  .ctx button { width: 100%; display: flex; align-items: center; gap: 9px; height: 30px; padding: 0 9px; border: none; background: none; border-radius: 6px; cursor: default; font-size: 12.5px; color: var(--text-primary); text-align: left; }
  .ctx button :global(svg) { width: 14px; height: 14px; color: var(--text-muted); }
  .ctx button .kbd { margin-left: auto; }
  .ctx button:hover { background: var(--bg-hover); }
  .ctx .danger { color: var(--danger); }
  .ctx .danger :global(svg) { color: var(--danger); }
  .sepl { height: 1px; background: var(--border); margin: 4px 2px; }
  @media (max-width: 1180px) { .detail { width: 280px; } }
  /* the table follows its own width (the detail panel takes room too): drop the least needed columns first */
  @container words (max-width: 820px) { .tr { grid-template-columns: 34px 46px minmax(100px, 1.1fr) minmax(110px, 1.6fr) 104px 96px 50px; } .c-cat { display: none; } }
  @container words (max-width: 640px) { .tr { grid-template-columns: 34px 46px minmax(90px, 1fr) minmax(90px, 1.3fr) 96px 44px; } .c-next { display: none; } }
  @container words (max-width: 500px) { .tr { grid-template-columns: 30px 44px minmax(80px, 1fr) minmax(80px, 1.2fr) 40px; } .c-prog { display: none; } }
</style>
