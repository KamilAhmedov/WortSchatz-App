<script lang="ts">
  /* Wraps any AI feature: shows a friendly panel when offline or without a key. */
  import { WifiOff, KeyRound, RefreshCw, Settings } from "@lucide/svelte";
  import type { Snippet } from "svelte";
  import { app, checkNet, openSettings } from "../lib/store.svelte";
  import { t } from "../lib/i18n/index.svelte";

  let { children, compact = false }: { children: Snippet; compact?: boolean } = $props();
  const state = $derived(!app.online ? "offline" : !app.hasAiKey ? "nokey" : "ok");
</script>

{#if state === "ok"}
  {@render children()}
{:else}
  <div class="gate anim-up" class:compact>
    <div class="ico" class:warn={state === "offline"}>
      {#if state === "offline"}<WifiOff />{:else}<KeyRound />{/if}
    </div>
    <h3>{state === "offline" ? t("gate.offline.title") : t("gate.noKey.title")}</h3>
    <p>{state === "offline" ? t("gate.offline.body") : t("gate.noKey.body")}</p>
    <div class="row">
      {#if state === "offline"}
        <button class="btn" onclick={() => checkNet()} disabled={app.checkingNet}>
          <RefreshCw class={app.checkingNet ? "spin" : ""} />{app.checkingNet ? t("off.checking") : t("off.retry")}
        </button>
      {:else}
        <button class="btn btn-primary" onclick={() => openSettings("ai")}><Settings />{t("gate.openSettings")}</button>
      {/if}
    </div>
  </div>
{/if}

<style>
  .gate { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 10px; padding: 46px 28px; border: 1px dashed var(--border-strong); border-radius: 14px; background: var(--bg-card); }
  .gate.compact { padding: 26px 18px; border-radius: 10px; }
  .ico { width: 56px; height: 56px; border-radius: 10px; display: grid; place-items: center; background: var(--accent-soft); color: var(--accent-text); margin-bottom: 4px; position: relative; }
  .ico.warn { background: var(--amber-soft); color: var(--amber); }
  .ico.warn::after { content: ""; position: absolute; inset: -6px; border-radius: 20px; border: 1px solid color-mix(in srgb, var(--amber) 35%, transparent); animation: pulse 2.4s ease-in-out infinite; }
  .ico :global(svg) { width: 26px; height: 26px; }
  h3 { font-size: 15px; font-weight: 600; }
  p { max-width: 430px; color: var(--text-muted); font-size: 12.5px; line-height: 1.55; }
  .compact p { font-size: 12px; }
</style>
