<script lang="ts">
  import { Search, House, Layers, BookOpen, Dumbbell, Feather, ChartColumn, Settings, Plus, SunMoon, Archive, Upload, Download, Bot, CornerDownLeft, GraduationCap, X } from "@lucide/svelte";
  import type { Component } from "svelte";
  import { fade, scale } from "svelte/transition";
  import { app, go, openEditor, openExport, toggleTheme, toast, toastError, type Route } from "../lib/store.svelte";
  import { t } from "../lib/i18n/index.svelte";
  import { searchWords } from "../lib/search";
  import { fullWord } from "../lib/util";
  import { api } from "../lib/api";
  import { isPhone } from "../lib/platform";
  import { layer } from "../lib/layers.svelte";
  import { resumeTour, startTour, tourInfo } from "../lib/tour/index.svelte";

  type Item = { id: string; icon: Component; label: string; hint?: string; group: string; run: () => void; art?: string };

  let q = $state("");
  let sel = $state(0);
  let listEl: HTMLDivElement | undefined = $state();
  let inputEl: HTMLInputElement | undefined = $state();

  // Typing goes straight into the box, however the palette was opened. A mouse click on the title
  // bar ends after the palette mounts and the window (a drag region) can take the focus back, so
  // the box is focused again once that click is over.
  $effect(() => {
    const el = inputEl;
    if (!el) return;
    const focus = () => document.activeElement !== el && el.focus({ preventScroll: true });
    focus();
    const raf = requestAnimationFrame(focus);
    const t1 = setTimeout(focus, 60);
    const t2 = setTimeout(focus, 180);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t1);
      clearTimeout(t2);
    };
  });

  const close = () => (app.paletteOpen = false);
  layer(() => true, close);
  const nav = (r: Route) => () => go(r);

  const base = $derived<Item[]>([
    { id: "n-today", icon: House, label: t("nav.today"), group: t("cmd.go"), run: nav("today"), hint: "Ctrl 1" },
    { id: "n-review", icon: Layers, label: t("nav.review"), group: t("cmd.go"), run: nav("review"), hint: "Ctrl 2" },
    { id: "n-words", icon: BookOpen, label: t("nav.words"), group: t("cmd.go"), run: nav("words"), hint: "Ctrl 3" },
    { id: "n-practice", icon: Dumbbell, label: t("nav.practice"), group: t("cmd.go"), run: nav("practice"), hint: "Ctrl 4" },
    { id: "n-story", icon: Feather, label: t("nav.story"), group: t("cmd.go"), run: nav("story"), hint: "Ctrl 5" },
    { id: "n-stats", icon: ChartColumn, label: t("nav.stats"), group: t("cmd.go"), run: nav("stats"), hint: "Ctrl 6" },
    { id: "n-settings", icon: Settings, label: t("nav.settings"), group: t("cmd.go"), run: nav("settings"), hint: "Ctrl ," },
    { id: "a-add", icon: Plus, label: t("nav.add"), group: t("cmd.actions"), run: () => openEditor(), hint: "Ctrl N" },
    { id: "a-assist", icon: Bot, label: t("nav.assistant"), group: t("cmd.actions"), run: () => (app.assistantOpen = true), hint: "Ctrl J" },
    ...(isPhone() ? [] : [{ id: "a-tour", icon: GraduationCap, label: t("cmd.tour"), group: t("cmd.actions"), run: () => (tourInfo().paused ? resumeTour() : startTour()) }]), // it points at parts a phone does not show
    { id: "a-theme", icon: SunMoon, label: t("cmd.theme"), group: t("cmd.actions"), run: toggleTheme },
    { id: "a-import", icon: Upload, label: t("cmd.import"), group: t("cmd.actions"), run: () => (app.importOpen = true) },
    { id: "a-export", icon: Download, label: t("cmd.export"), group: t("cmd.actions"), run: () => openExport() },
    {
      id: "a-backup", icon: Archive, label: t("cmd.backup"), group: t("cmd.actions"),
      run: () => api.backupNow().then(() => toast(t("se.d.backedUp"))).catch(toastError),
    },
  ]);

  const items = $derived.by<Item[]>(() => {
    const s = q.trim().toLocaleLowerCase();
    const cmds = s ? base.filter((i) => i.label.toLocaleLowerCase().includes(s)) : base;
    const words: Item[] = s
      ? searchWords(app.words, q).slice(0, 8).map((w) => ({
          id: "w-" + w.id, icon: BookOpen, label: fullWord(w), hint: w.translation, group: t("cmd.words"), art: w.article,
          run: () => {
            app.wordsFocus = w.id;
            go("words");
          },
        }))
      : [];
    return s ? [...words, ...cmds] : cmds;
  });

  $effect(() => {
    q;
    sel = 0;
  });

  function key(e: KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); sel = (sel + 1) % Math.max(1, items.length); scrollSel(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); sel = (sel - 1 + items.length) % Math.max(1, items.length); scrollSel(); }
    else if (e.key === "Enter") { e.preventDefault(); pick(items[sel]); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
  }
  function scrollSel() {
    requestAnimationFrame(() => listEl?.querySelector(".on")?.scrollIntoView({ block: "nearest" }));
  }
  function pick(i?: Item) {
    if (!i) return;
    close();
    i.run();
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="backdrop" transition:fade={{ duration: 110 }} onmousedown={(e) => e.target === e.currentTarget && close()}>
  <div class="pal" transition:scale={{ start: 0.98, duration: 140 }}>
    <div class="top">
      <Search />
      <input bind:this={inputEl} bind:value={q} placeholder={t("cmd.ph")} onkeydown={key} spellcheck="false" />
      {#if isPhone()}<button class="icon-btn" aria-label={t("common.close")} onclick={close}><X /></button>{:else}<span class="kbd">Esc</span>{/if}
    </div>
    <div class="list" bind:this={listEl}>
      {#each items as it, i (it.id)}
        {@const Icon = it.icon}
        {#if i === 0 || items[i - 1].group !== it.group}<div class="group">{it.group}</div>{/if}
        <button class="it" class:on={i === sel} onmousemove={() => (sel = i)} onclick={() => pick(it)}>
          {#if it.art}<span class="art {it.art}">{it.art === "none" ? "—" : it.art}</span>{:else}<span class="ic"><Icon /></span>{/if}
          <span class="lbl ellipsis">{it.label}</span>
          {#if it.hint && !(isPhone() && it.hint.startsWith("Ctrl"))}<span class="h ellipsis">{it.hint}</span>{/if}
          {#if i === sel}<CornerDownLeft class="enter" />{/if}
        </button>
      {:else}
        <div class="empty">{t("cmd.none")}</div>
      {/each}
    </div>
    <div class="foot">{t("cmd.hint")}</div>
  </div>
</div>

<style>
  .backdrop { position: fixed; inset: 0; z-index: 1100; background: rgba(0, 0, 0, 0.42); display: flex; justify-content: center; align-items: flex-start; padding-top: 12vh; }
  :global(:root[data-theme="light"]) .backdrop { background: rgba(20, 24, 32, 0.22); }
  .pal { width: min(620px, calc(100vw - 48px)); background: var(--bg-elevated); border: 1px solid var(--border-strong); border-radius: 12px; box-shadow: var(--shadow-lg); overflow: hidden; display: flex; flex-direction: column; }
  .top { display: flex; align-items: center; gap: 10px; padding: 0 14px; height: 50px; border-bottom: 1px solid var(--border); }
  .top :global(svg) { width: 18px; height: 18px; color: var(--text-muted); }
  .top input { flex: 1; border: none; background: none; outline: none; font: inherit; font-size: 15px; color: var(--text-primary); }
  .top input::placeholder { color: var(--text-muted); }
  .list { max-height: 380px; overflow-y: auto; padding: 6px; }
  .group { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); padding: 10px 10px 4px; }
  .it { width: 100%; display: flex; align-items: center; gap: 10px; height: 36px; padding: 0 10px; border: none; background: none; border-radius: 7px; cursor: default; text-align: left; color: var(--text-primary); font-size: 13px; }
  .it :global(svg) { width: 16px; height: 16px; color: var(--text-muted); }
  .it.on { background: var(--bg-active); }
  .it.on :global(svg) { color: var(--accent-text); }
  .lbl { flex-shrink: 0; max-width: 55%; font-weight: 500; }
  .h { flex: 1; color: var(--text-muted); font-size: 12px; text-align: right; }
  .it :global(.enter) { width: 14px; height: 14px; }
  .empty { padding: 26px; text-align: center; color: var(--text-muted); }
  .it .art { width: 30px; min-width: 30px; padding: 0; height: 18px; font-size: 10.5px; flex-shrink: 0; }
  .ic { width: 30px; flex-shrink: 0; display: grid; place-items: center; }
  .foot { padding: 7px 14px; border-top: 1px solid var(--border); font-size: 11px; color: var(--text-muted); background: var(--bg-card); }
</style>
