<script lang="ts">
  /* The bar at the bottom of a phone: the pages used every day, and the rest behind "More". */
  import { House, Layers, BookOpen, Plus, Menu, Dumbbell, Feather, ChartColumn, Settings, Bot, Flame } from "@lucide/svelte";
  import { fade, fly } from "svelte/transition";
  import { app, go, openEditor, type Route } from "../lib/store.svelte";
  import { t } from "../lib/i18n/index.svelte";
  import SyncStatus from "./SyncStatus.svelte";

  let more = $state(false);
  const inMore = $derived(!["today", "review", "words"].includes(app.route));
  const pct = $derived(Math.min(100, Math.round((app.todayAnswers / app.goal) * 100)));
  const MORE = [
    { id: "practice", icon: Dumbbell }, { id: "story", icon: Feather }, { id: "stats", icon: ChartColumn }, { id: "settings", icon: Settings },
  ] as const;

  // the phone's "back" gesture closes what is open or goes to the first page, instead of leaving the app
  let depth = $state(0);
  const open = $derived(more || app.assistantOpen || app.paletteOpen || app.editor.open || app.route !== "today");
  $effect(() => {
    if (open && !depth) { history.pushState({ ws: 1 }, ""); depth = 1; }
  });
  function back() {
    depth = 0;
    if (more) more = false;
    else if (app.confirmReq) { const r = app.confirmReq; app.confirmReq = null; r.resolve(false); }
    else if (app.paletteOpen) app.paletteOpen = false;
    else if (app.editor.open) document.querySelector<HTMLElement>(".backdrop .head .icon-btn")?.click();
    else if (app.importOpen || app.exportReq.open) document.querySelector<HTMLElement>(".backdrop .head .icon-btn")?.click();
    else if (app.assistantOpen) app.assistantOpen = false;
    else if (document.querySelector(".detail.open")) document.querySelector<HTMLElement>(".detail .d-close")?.click();
    else if (app.route !== "today") go("today");
    // still something open: the next "back" has to come here too
    setTimeout(() => { if (open && !depth) { history.pushState({ ws: 1 }, ""); depth = 1; } }, 0);
  }

  function to(r: Route) {
    more = false;
    app.assistantOpen = false;
    // a second tap on the page's own button starts it afresh (top of the page, no word open)
    if (app.route === r && r !== "review") app.navKey++;
    go(r);
  }
</script>

<svelte:window onpopstate={back} />

{#if more}
  <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
  <div class="shade" transition:fade={{ duration: 120 }} onclick={() => (more = false)}></div>
  <div class="sheet" transition:fly={{ y: 260, duration: 200 }}>
    <div class="goal"><Flame /><span>{pct >= 100 ? t("nav.goalDone") : t("nav.goal")}</span><b class="tabular">{app.todayAnswers}/{app.goal}</b></div>
    <div class="bar"><i style="width:{pct}%"></i></div>
    <div class="grid">
      {#each MORE as m (m.id)}
        {@const Icon = m.icon}
        <button class:on={app.route === m.id} onclick={() => to(m.id)}><Icon />{t(`nav.${m.id}`)}</button>
      {/each}
      <button onclick={() => { more = false; app.assistantOpen = true; }}><Bot />{t("nav.assistant")}</button>
    </div>
    <div class="state"><SyncStatus /></div>
  </div>
{/if}

<nav class="phonebar">
  <button class:on={app.route === "today" && !more} onclick={() => to("today")}><House /><span>{t("nav.today")}</span></button>
  <button class:on={app.route === "review" && !more} onclick={() => to("review")}>
    <span class="wrap"><Layers />{#if app.due.length}<em class="tabular">{app.due.length > 99 ? "99+" : app.due.length}</em>{/if}</span><span>{t("nav.review")}</span>
  </button>
  <button class="add" aria-label={t("nav.add")} onclick={() => { more = false; openEditor(); }}><i><Plus /></i></button>
  <button class:on={app.route === "words" && !more} onclick={() => to("words")}><BookOpen /><span>{t("nav.words")}</span></button>
  <button class:on={inMore || more} aria-expanded={more} onclick={() => (more = !more)}><Menu /><span>{t("web.more")}</span></button>
</nav>

<style>
  .phonebar, .sheet, .shade { display: none; }
  :global(html.phone) .phonebar {
    display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); flex-shrink: 0; position: relative; z-index: 210;
    background: var(--bg-sidebar); border-top: 1px solid var(--border); padding: 0 max(4px, env(safe-area-inset-right)) env(safe-area-inset-bottom) max(4px, env(safe-area-inset-left));
  }
  :global(html.phone.typing) .phonebar { display: none; }
  .phonebar button { height: 56px; min-width: 0; border: none; background: none; color: var(--text-muted); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; font-size: 11px; font-weight: 500; }
  .phonebar button > span:last-child { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .phonebar button :global(svg) { width: 22px; height: 22px; stroke-width: 1.8; }
  .phonebar button.on { color: var(--accent-text); }
  .wrap { position: relative; display: inline-flex; }
  .wrap em { position: absolute; left: 13px; top: -5px; min-width: 17px; height: 17px; padding: 0 4px; border-radius: 9px; background: var(--accent); color: #fff; font-size: 10.5px; font-weight: 700; line-height: 17px; text-align: center; font-style: normal; }
  .add i { width: 44px; height: 44px; border-radius: 14px; background: var(--accent); color: #fff; display: grid; place-items: center; }
  :global(html.phone) .shade { display: block; position: fixed; inset: 0; z-index: 200; background: rgba(0, 0, 0, 0.5); }
  :global(html.phone) .sheet {
    display: block; position: fixed; left: 0; right: 0; bottom: calc(56px + env(safe-area-inset-bottom)); z-index: 205; padding: 18px 16px 12px;
    background: var(--bg-elevated); border-radius: 18px 18px 0 0; border-top: 1px solid var(--border-strong);
  }
  .goal { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; color: var(--text-secondary); }
  .goal span { flex: 1; }
  .goal :global(svg) { width: 17px; height: 17px; color: var(--amber); }
  .bar > i { background: var(--amber); }
  .grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin: 16px 0 10px; }
  .grid button { height: 76px; border-radius: 12px; border: 1px solid var(--border); background: var(--bg-hover); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 7px; font-size: 13px; font-weight: 500; }
  .grid button.on { background: var(--accent-soft); color: var(--accent-text); border-color: transparent; }
  .grid button :global(svg) { width: 22px; height: 22px; }
  .state { display: flex; justify-content: center; color: var(--text-muted); font-size: 12.5px; min-height: 32px; }
  .state :global(svg) { width: 15px; height: 15px; }
</style>
