<script lang="ts">
  import { onMount } from "svelte";
  import TitleBar from "./components/TitleBar.svelte";
  import Sidebar from "./components/Sidebar.svelte";
  import StatusBar from "./components/StatusBar.svelte";
  import Toasts from "./components/Toasts.svelte";
  import ConfirmDialog from "./components/ConfirmDialog.svelte";
  import CommandPalette from "./components/CommandPalette.svelte";
  import WordEditor from "./components/WordEditor.svelte";
  import AssistantPanel from "./components/AssistantPanel.svelte";
  import ImportDialog from "./components/ImportDialog.svelte";
  import ExportDialog from "./components/ExportDialog.svelte";
  import PrintView from "./components/PrintView.svelte";
  import Welcome from "./components/Welcome.svelte";
  import TourBridge from "./components/TourBridge.svelte";
  import Today from "./views/Today.svelte";
  import Review from "./views/Review.svelte";
  import Words from "./views/Words.svelte";
  import Practice from "./views/Practice.svelte";
  import Story from "./views/Story.svelte";
  import Stats from "./views/Stats.svelte";
  import Settings from "./views/Settings.svelte";
  import { app, boot, go, openEditor, setPrefs, toggleTheme, type Route } from "./lib/store.svelte";
  import { api, onEvent, win } from "./lib/api";
  import { initSync } from "./lib/sync.svelte";

  const ROUTES: Route[] = ["today", "review", "words", "practice", "story", "stats"];

  function handleLink(link: string | null | undefined) {
    if (!link) return;
    if (/tekrar|review/i.test(link)) go("review");
  }

  onMount(() => {
    let off: (() => void) | undefined;
    boot().then(async () => {
      // the window was created hidden with the theme colour: show it once painted
      requestAnimationFrame(() => win().then((w) => w && w.show().then(() => w.setFocus())));
      handleLink(await api.startupLink().catch(() => null));
      off = await onEvent<string>("open-link", handleLink);
      if (!__WS_WEB__) await initSync();
    });
    return () => off?.();
  });

  const modalOpen = $derived(app.editor.open || app.importOpen || app.exportReq.open || app.paletteOpen || !!app.confirmReq || app.welcomeOpen);

  // the word the assistant was opened for belongs to that opening: closing the panel forgets it
  $effect(() => {
    if (!app.assistantOpen) app.assistantWord = null;
  });

  function keys(e: KeyboardEvent) {
    // no reload, print, save-page or view-source in a desktop app (Ctrl+P is the palette below)
    if (e.key === "F5" || ((e.ctrlKey || e.metaKey) && ["r", "p", "s", "u", "g"].includes(e.key.toLowerCase()))) e.preventDefault();
    if (!e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (app.paletteOpen && (k === "k" || k === "p")) { e.preventDefault(); app.paletteOpen = false; return; }
    if (modalOpen) return; // a dialog is open: it owns the keyboard
    if (k === "k" || k === "p") { e.preventDefault(); app.paletteOpen = !app.paletteOpen; return; }
    if (k === "n") { e.preventDefault(); openEditor(); }
    else if (k === "j") { e.preventDefault(); app.assistantOpen = !app.assistantOpen; }
    else if (k === "b") { e.preventDefault(); setPrefs({ sidebarCollapsed: !app.prefs.sidebarCollapsed }); }
    else if (k === ",") { e.preventDefault(); go("settings"); }
    else if (k === "l" && e.shiftKey) { e.preventDefault(); toggleTheme(); }
    else if (/^[1-6]$/.test(k)) { e.preventDefault(); go(ROUTES[Number(k) - 1]); }
  }
</script>

<svelte:window onkeydown={keys} />

<div class="app-shell">
  <TitleBar />
  <div class="body">
    <Sidebar />
    <main class="main">
      {#if !app.ready}
        <div class="loading"><div class="skel" style="width:40%;height:28px"></div><div class="skel" style="width:100%;height:140px"></div><div class="skel" style="width:70%;height:90px"></div></div>
      {:else}{#key app.navKey}{#if app.route === "today"}<Today />
      {:else if app.route === "review"}<Review />
      {:else if app.route === "words"}<Words />
      {:else if app.route === "practice"}<Practice />
      {:else if app.route === "story"}<Story />
      {:else if app.route === "stats"}<Stats />
      {:else}<Settings />{/if}{/key}{/if}
    </main>
    {#if app.assistantOpen}<AssistantPanel />{/if}
  </div>
  <StatusBar />
</div>

<PrintView />

{#if app.editor.open}{#key app.editor.word?.id ?? "new"}<WordEditor />{/key}{/if}
{#if app.importOpen}<ImportDialog />{/if}
{#if app.exportReq.open}<ExportDialog />{/if}
{#if app.welcomeOpen && app.ready}<Welcome />{/if}
{#if app.paletteOpen}<CommandPalette />{/if}
<ConfirmDialog />
<Toasts />
<TourBridge />

<style>
  .app-shell { height: 100vh; display: flex; flex-direction: column; overflow: hidden; }
  .body { flex: 1; display: flex; min-height: 0; position: relative; }
  .main { flex: 1; min-width: 0; min-height: 0; position: relative; background: var(--bg-surface); }
  .loading { max-width: 900px; margin: 40px auto; display: flex; flex-direction: column; gap: 16px; padding: 0 28px; }
</style>
