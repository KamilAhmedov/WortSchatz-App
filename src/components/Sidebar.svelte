<script lang="ts">
  import { House, Layers, BookOpen, Dumbbell, Feather, ChartColumn, Settings, Plus, PanelLeftClose, PanelLeftOpen, Flame } from "@lucide/svelte";
  import type { Component } from "svelte";
  import { app, go, openEditor, setPrefs, type Route } from "../lib/store.svelte";
  import { t } from "../lib/i18n/index.svelte";
  import { tourUi } from "../lib/tour/index.svelte";

  const NAV: { id: Route; icon: Component; key: string; kbd: string }[] = [
    { id: "today", icon: House, key: "nav.today", kbd: "1" },
    { id: "review", icon: Layers, key: "nav.review", kbd: "2" },
    { id: "words", icon: BookOpen, key: "nav.words", kbd: "3" },
    { id: "practice", icon: Dumbbell, key: "nav.practice", kbd: "4" },
    { id: "story", icon: Feather, key: "nav.story", kbd: "5" },
    { id: "stats", icon: ChartColumn, key: "nav.stats", kbd: "6" },
  ];

  const collapsed = $derived(!!app.prefs.sidebarCollapsed);
  /** chapters an update added to the tour after it was finished: a small dot on Settings */
  const tourNew = $derived(tourUi.newCount);
  const goalPct = $derived(Math.min(100, Math.round((app.todayAnswers / app.goal) * 100)));
</script>

<!-- Labels stay in the DOM and fade while the bar narrows; every icon keeps its x position,
     so opening and closing is one smooth slide instead of a jump. -->
<nav class="sidebar" class:collapsed>
  <div class="items" data-tour="nav">
    <button class="item add" data-tour="add" onclick={() => openEditor()} data-tip={collapsed ? t("nav.add") + "  ·  Ctrl+N" : null} data-tip-pos="right" aria-label={t("nav.add")}>
      <span class="ic"><span class="plus"><Plus /></span></span>
      <span class="lbl">{t("nav.add")}</span><span class="k">Ctrl N</span>
    </button>
    <div class="gap"></div>
    {#each NAV as n, i (n.id)}
      {#if i === 3 || i === 5}<div class="gap"></div>{/if}
      {@const Icon = n.icon}
      <button class="item" class:on={app.route === n.id} onclick={() => go(n.id)} data-tip={collapsed ? t(n.key) : null} data-tip-pos="right" aria-label={t(n.key)}>
        <span class="ic"><Icon /></span>
        <span class="lbl">{t(n.key)}</span>
        {#if n.id === "review" && app.due.length}
          <span class="count">{app.due.length > 999 ? "999+" : app.due.length}</span><span class="dot"></span>
        {:else}
          <span class="k">Ctrl {n.kbd}</span>
        {/if}
      </button>
    {/each}
  </div>

  <div class="bottom">
    <div class="goal" data-tour="goal" class:done={goalPct >= 100} data-tip={collapsed ? `${t("nav.goal")} · ${app.todayAnswers}/${app.goal}` : null} data-tip-pos="right">
      <div class="row">
        <span class="ic"><Flame /></span>
        <span class="lbl">{goalPct >= 100 ? t("nav.goalDone") : t("nav.goal")}</span>
        <span class="tabular muted num">{app.todayAnswers}/{app.goal}</span>
      </div>
      <div class="bar"><i style="width:{goalPct}%"></i></div>
    </div>
    <button class="item" class:on={app.route === "settings"} class:has-new={tourNew > 0} data-tour="settings" onclick={() => go("settings")} data-tip={collapsed ? t("nav.settings") : null} data-tip-pos="right" aria-label={t("nav.settings")}>
      <span class="ic"><Settings /></span>
      <span class="lbl">{t("nav.settings")}</span><span class="k">Ctrl ,</span>
    </button>
    <button
      class="item collapse"
      onclick={() => setPrefs({ sidebarCollapsed: !collapsed })}
      data-tip={collapsed ? t("nav.expand") : null}
      data-tip-pos="right"
      aria-label={collapsed ? t("nav.expand") : t("nav.collapse")}
    >
      <span class="ic">{#if collapsed}<PanelLeftOpen />{:else}<PanelLeftClose />{/if}</span>
      <span class="lbl">{t("nav.collapse")}</span>
    </button>
  </div>
</nav>

<style>
  .sidebar {
    width: var(--sidebar-w); flex-shrink: 0; display: flex; flex-direction: column;
    background: var(--bg-sidebar); border-right: 1px solid var(--border); padding: 8px 6px 6px;
    transition: width 0.18s var(--ease);
  }
  .sidebar.collapsed { width: 52px; }
  .items { display: flex; flex-direction: column; gap: 1px; }
  .gap { height: 10px; flex-shrink: 0; }
  .item {
    position: relative; height: 30px; flex-shrink: 0; display: flex; align-items: center; gap: 9px; padding: 0 8px 0 0; width: 100%; min-width: 0;
    border: none; border-radius: var(--r); background: transparent; color: var(--text-secondary);
    font-size: 14px; font-weight: 500; text-align: left; white-space: nowrap; transition: background 0.12s ease, color 0.12s ease;
  }
  /* a 40px slot (the collapsed bar's inner width) centres each icon in both states */
  .ic { width: 40px; margin-right: -9px; flex-shrink: 0; display: grid; place-items: center; }
  .item :global(svg) { width: 18px; height: 18px; stroke-width: 1.8; }
  .lbl { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; transition: opacity 0.14s ease; }
  .k, .count, .num { flex-shrink: 0; transition: opacity 0.14s ease; }
  .collapsed .lbl { opacity: 0; pointer-events: none; }
  .collapsed .k, .collapsed .count, .collapsed .num { display: none; }
  .item:hover { background: var(--bg-hover); color: var(--text-primary); }
  .item.on { background: var(--bg-active); color: var(--text-primary); }
  .item.has-new .ic { position: relative; }
  .item.has-new .ic::after { content: ""; position: absolute; top: -1px; right: 11px; width: 6px; height: 6px; border-radius: 50%; background: var(--accent); }
  .add { color: var(--text-primary); }
  .plus { width: 18px; height: 18px; border-radius: 4px; display: grid; place-items: center; background: var(--accent); color: #fff; }
  .plus :global(svg) { width: 13px; height: 13px; stroke-width: 2.5; }
  .item .k { font-size: 11px; color: var(--text-muted); opacity: 0; font-weight: 400; }
  .item:hover .k { opacity: 1; }
  .collapsed .item:hover .k { opacity: 0; }
  .count { font-size: 12px; color: var(--text-muted); font-weight: 500; font-variant-numeric: tabular-nums; }
  .item.on .count { color: var(--text-secondary); }
  .dot { position: absolute; top: 6px; left: 26px; width: 6px; height: 6px; border-radius: 50%; background: var(--accent); opacity: 0; transition: opacity 0.14s ease; }
  .collapsed .dot { opacity: 1; }
  .bottom { margin-top: auto; display: flex; flex-direction: column; gap: 1px; }
  .collapse { color: var(--text-muted); }
  .goal { padding: 8px 8px 12px 0; margin-bottom: 4px; border-bottom: 1px solid var(--border); display: flex; flex-direction: column; gap: 7px; font-size: 13px; color: var(--text-secondary); white-space: nowrap; }
  .goal .row { gap: 9px; min-width: 0; }
  .goal :global(svg) { width: 14px; height: 14px; color: var(--amber); }
  .goal .bar { margin-left: 10px; transition: margin 0.18s var(--ease), width 0.18s var(--ease); }
  /* collapsed: the goal shrinks to its flame and a short bar under it */
  .collapsed .goal .bar { margin-left: 9px; width: 22px; }
  .goal.done .bar > i { background: var(--sage); }
  .goal .bar > i { background: var(--amber); }
</style>
