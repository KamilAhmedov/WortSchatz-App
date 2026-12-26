<script lang="ts">
  import { Wifi, WifiOff, HardDrive, Layers } from "@lucide/svelte";
  import { app, go, openSettings } from "../lib/store.svelte";
  import { platform } from "../lib/platform";
  import { t, fmtNum } from "../lib/i18n/index.svelte";
</script>

<footer class="statusbar" data-tour="statusbar">
  <span class="tabular">{t("sb.words", { n: fmtNum(app.words.length) })}</span>
  <span class="sep"></span>
  <button class="link" onclick={() => go("review")}>
    <Layers />
    {app.due.length ? t("sb.due", { n: fmtNum(app.due.length) }) : t("sb.noDue")}
  </button>
  <span class="grow"></span>
  {#if platform.status}<platform.status />{:else}
    <button class="link" onclick={() => openSettings("data")}>
      <HardDrive />{t("sb.local")}
    </button>
  {/if}
  <!-- on the web the line before already says whether the server can be reached -->
  {#if !platform.status}
  <span class="sep"></span>
  <span class="net" class:off={!app.online}>
    {#if app.online}<Wifi />{t("sb.online")}{:else}<WifiOff />{t("sb.offline")}{/if}
  </span>
  {/if}
</footer>

<style>
  .statusbar {
    height: var(--statusbar-h); flex-shrink: 0; display: flex; align-items: center; gap: 10px; padding: 0 12px;
    border-top: 1px solid var(--border); background: var(--bg-surface); color: var(--text-muted); font-size: 12px;
  }
  .statusbar :global(svg) { width: 12px; height: 12px; }
  .sep { width: 1px; height: 12px; background: var(--border); }
  .link { display: inline-flex; align-items: center; gap: 5px; border: none; background: none; color: inherit; cursor: default; font-size: 12px; padding: 2px 4px; border-radius: 4px; }
  .link:hover { color: var(--text-primary); background: var(--bg-hover); }
  .net { display: inline-flex; align-items: center; gap: 5px; color: var(--sage); }
  .net.off { color: var(--amber); }
</style>
