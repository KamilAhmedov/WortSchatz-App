<script lang="ts">
  import { Settings2, GraduationCap, Sparkles, Volume2, Bell, HardDrive, Info, CircleUser, RefreshCw } from "@lucide/svelte";
  import type { Component } from "svelte";
  import { app, type SettingsTab } from "../lib/store.svelte";
  import { platform } from "../lib/platform";
  import { t } from "../lib/i18n/index.svelte";
  import General from "./settings/General.svelte";
  import Study from "./settings/Study.svelte";
  import Ai from "./settings/Ai.svelte";
  import Voice from "./settings/Voice.svelte";
  import Reminders from "./settings/Reminders.svelte";
  import Data from "./settings/Data.svelte";
  import Sync from "./settings/Sync.svelte";
  import About from "./settings/About.svelte";

  const TABS = ([
    ...(platform.account ? [{ id: "account", icon: CircleUser }] : []),
    { id: "general", icon: Settings2 },
    { id: "study", icon: GraduationCap },
    { id: "ai", icon: Sparkles },
    { id: "voice", icon: Volume2 },
    { id: "reminders", icon: Bell },
    { id: "data", icon: HardDrive },
    ...(__WS_WEB__ ? [] : [{ id: "sync", icon: RefreshCw }]),
    { id: "about", icon: Info },
  ] as { id: SettingsTab; icon: Component }[]).filter((x) => !platform.web || x.id !== "reminders");

  // where the tabs are a sideways strip (phone), the open one is brought into view
  $effect(() => {
    document.querySelector(`[data-set-tab="${app.settingsTab}"]`)?.scrollIntoView({ block: "nearest", inline: "center" });
  });
</script>

<div class="settings">
  <nav class="tabs">
    <div class="ttl">{t("se.title")}</div>
    {#each TABS as tb (tb.id)}
      {@const Icon = tb.icon}
      <button class:on={app.settingsTab === tb.id} data-set-tab={tb.id} onclick={() => (app.settingsTab = tb.id)}><Icon />{t(`se.tab.${tb.id}`)}</button>
    {/each}
  </nav>
  <div class="content" data-tour="settings-content">
    <div class="inner">
      {#key app.settingsTab}
        <div class="anim-up">
          <h1>{t(`se.tab.${app.settingsTab}`)}</h1>
          {#if app.settingsTab === "general"}<General />
          {:else if app.settingsTab === "study"}<Study />
          {:else if app.settingsTab === "ai"}<Ai />
          {:else if app.settingsTab === "voice"}<Voice />
          {:else if app.settingsTab === "reminders"}<Reminders />
          {:else if app.settingsTab === "data"}{#if platform.data}<platform.data />{:else}<Data />{/if}
          {:else if !__WS_WEB__ && app.settingsTab === "sync"}<Sync />
          {:else if app.settingsTab === "account" && platform.account}<platform.account />
          {:else}<About />{/if}
        </div>
      {/key}
    </div>
  </div>
</div>

<style>
  .settings { height: 100%; display: flex; min-height: 0; }
  .tabs { width: 220px; flex-shrink: 0; padding: 20px 10px; border-right: 1px solid var(--border); display: flex; flex-direction: column; gap: 1px; }
  .ttl { font-family: var(--font-display); font-size: 18px; font-weight: 700; padding: 0 10px 12px; }
  .tabs button { display: flex; align-items: center; gap: 9px; height: 30px; padding: 0 8px; border: none; background: none; border-radius: var(--r); cursor: default; font-size: 14px; color: var(--text-secondary); text-align: left; }
  .tabs button :global(svg) { width: 16px; height: 16px; }
  .tabs button:hover { background: var(--bg-hover); color: var(--text-primary); }
  .tabs button.on { background: var(--bg-active); color: var(--text-primary); }
  .content { flex: 1; overflow-y: auto; min-width: 0; }
  .inner { max-width: 780px; padding: 24px 34px 50px; }
  h1 { font-family: var(--font-display); font-size: 21px; font-weight: 700; letter-spacing: -0.015em; margin-bottom: 18px; }

  /* shared by every tab */
  .content :global(.sgroup) { margin-bottom: 22px; }
  .content :global(.sgroup > h3) { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); margin: 0 0 8px 2px; }
  .content :global(.sbox) { border: 1px solid var(--border); border-radius: 11px; background: var(--bg-card); }
  .content :global(.srow) { display: flex; align-items: center; gap: 16px; padding: 13px 16px; border-bottom: 1px solid var(--border); }
  .content :global(.srow:last-child) { border-bottom: none; }
  .content :global(.srow .st) { flex: 1; min-width: 0; }
  .content :global(.srow .st strong) { display: block; font-size: 14px; font-weight: 500; }
  .content :global(.srow .st .hint) { display: block; margin-top: 2px; }
  .content :global(.srow.col) { flex-direction: column; align-items: stretch; }
  .content :global(.srow .sel-trigger) { width: auto; min-width: 200px; max-width: 320px; }
</style>
