<script lang="ts">
  import { Search, WifiOff, Bot, Sun, Moon, Minus, Square, Copy, X, RefreshCw } from "@lucide/svelte";
  import { onMount } from "svelte";
  import { app, checkNet, effectiveTheme, toggleTheme } from "../lib/store.svelte";
  import { t } from "../lib/i18n/index.svelte";
  import { win, inTauri } from "../lib/api";
  import { layer } from "../lib/layers.svelte";

  let maximized = $state(false);
  let netOpen = $state(false);
  layer(() => netOpen, () => (netOpen = false));

  onMount(() => {
    let off: (() => void) | undefined;
    win().then(async (w) => {
      if (!w) return;
      maximized = await w.isMaximized();
      off = await w.onResized(async () => (maximized = await w.isMaximized()));
    });
    return () => off?.();
  });

  async function minimize() {
    (await win())?.minimize();
  }
  async function toggleMax() {
    (await win())?.toggleMaximize();
  }
  async function close() {
    (await win())?.close();
  }
  function dbl(e: MouseEvent) {
    if ((e.target as HTMLElement).closest("button, input")) return;
    toggleMax();
  }
  async function retry() {
    const ok = await checkNet();
    if (ok) netOpen = false;
  }
</script>

<svelte:window onclick={(e) => netOpen && !(e.target as HTMLElement).closest(".net") && (netOpen = false)} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<header class="titlebar" data-tauri-drag-region ondblclick={dbl}>
  <div class="brand" data-tauri-drag-region>
    <img src="/logo.svg" alt="" width="20" height="20" draggable="false" />
    <span data-tauri-drag-region>WortSchatz</span>
  </div>

  <div class="center" data-tauri-drag-region>
    <button class="search" data-tour="search" onmousedown={(e) => e.preventDefault()} onclick={() => (app.paletteOpen = true)}>
      <Search />
      <span class="grow ellipsis">{t("tb.search")}</span>
      <span class="kbd">Ctrl K</span>
    </button>
  </div>

  <div class="right">
    {#if !app.online}
      <div class="net">
        <button class="offline anim-pop" onclick={() => (netOpen = !netOpen)}>
          <WifiOff />
          <span>{t("sb.offline")}</span>
        </button>
        {#if netOpen}
          <div class="pop anim-pop">
            <div class="pop-icon"><WifiOff /></div>
            <strong>{t("off.title")}</strong>
            <p>{t("off.body")}</p>
            <button class="btn btn-sm" onclick={retry} disabled={app.checkingNet}>
              <RefreshCw class={app.checkingNet ? "spin" : ""} />
              {app.checkingNet ? t("off.checking") : t("off.retry")}
            </button>
          </div>
        {/if}
      </div>
    {/if}
    <button class="icon-btn" class:on={app.assistantOpen} data-tour="assistant" data-tip={t("tb.assistant")} onclick={() => (app.assistantOpen = !app.assistantOpen)}>
      <Bot />
    </button>
    <button class="icon-btn" data-tour="theme" data-tip={t("tb.theme")} onclick={toggleTheme}>
      {#if effectiveTheme() === "dark"}<Sun />{:else}<Moon />{/if}
    </button>
    {#if inTauri || __WS_DEMO__}
      <div class="sep"></div>
      <button class="win-btn" aria-label={t("tb.minimize")} onclick={minimize}><Minus /></button>
      <button class="win-btn" aria-label={maximized ? t("tb.restore") : t("tb.maximize")} onclick={toggleMax}>
        {#if maximized}<Copy class="restore" />{:else}<Square />{/if}
      </button>
      <button class="win-btn close" aria-label={t("tb.close")} onclick={close}><X /></button>
    {/if}
  </div>
</header>

<style>
  .titlebar {
    height: var(--titlebar-h);
    flex-shrink: 0;
    display: grid;
    grid-template-columns: 1fr minmax(240px, 440px) 1fr;
    align-items: center;
    background: var(--bg-titlebar);
    border-bottom: 1px solid var(--border);
    padding-left: 12px;
    position: relative;
    z-index: 50;
  }
  .brand { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 14px; color: var(--text-primary); }
  .brand img { border-radius: 5px; }
  .center { display: flex; justify-content: center; }
  .search {
    width: 100%; height: 28px; display: flex; align-items: center; gap: 8px; padding: 0 6px 0 10px;
    border-radius: var(--r); border: none; background: var(--bg-hover); color: var(--text-muted);
    font-size: 13.5px; transition: background 0.12s ease;
  }
  .search:hover { background: var(--bg-active); color: var(--text-secondary); }
  .search .kbd { background: transparent; }
  .search :global(svg) { width: 14px; height: 14px; }
  .right { display: flex; align-items: center; justify-content: flex-end; gap: 2px; height: 100%; }
  .right > .icon-btn { width: 30px; height: 28px; }
  .sep { width: 1px; height: 16px; background: var(--border); margin: 0 6px 0 4px; }
  .win-btn {
    width: 46px; height: 100%; border: none; background: transparent; color: var(--text-secondary);
    display: inline-flex; align-items: center; justify-content: center; cursor: default; transition: background 0.12s;
  }
  .win-btn :global(svg) { width: 14px; height: 14px; stroke-width: 1.6; }
  .win-btn :global(svg.restore) { transform: scaleX(-1); width: 13px; height: 13px; }
  .win-btn:hover { background: var(--bg-hover); color: var(--text-primary); }
  .win-btn.close:hover { background: #e81123; color: #fff; }

  .net { position: relative; margin-right: 4px; }
  .offline {
    height: 26px; display: inline-flex; align-items: center; gap: 6px; padding: 0 8px; border-radius: var(--r);
    border: none; background: var(--amber-soft); color: var(--amber); font-size: 13px; font-weight: 500;
  }
  .offline :global(svg) { width: 14px; height: 14px; }
  .pop {
    position: absolute; right: 0; top: calc(100% + 6px); width: 300px; padding: 14px; border-radius: var(--r-lg);
    background: var(--bg-elevated); box-shadow: var(--shadow-lg);
    display: flex; flex-direction: column; gap: 8px; align-items: flex-start;
  }
  .pop strong { font-size: 13px; }
  .pop p { font-size: 12px; color: var(--text-secondary); line-height: 1.5; }
  .pop-icon { width: 34px; height: 34px; border-radius: 9px; display: grid; place-items: center; background: var(--amber-soft); color: var(--amber); }
  .pop-icon :global(svg) { width: 17px; height: 17px; }
</style>
