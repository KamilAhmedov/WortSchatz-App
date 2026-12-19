<script lang="ts">
  import { CircleCheck, Info, TriangleAlert, CircleX, X } from "@lucide/svelte";
  import { app, dismissToast } from "../lib/store.svelte";
  import { fly } from "svelte/transition";
  const ICONS = { ok: CircleCheck, info: Info, warn: TriangleAlert, bad: CircleX };
</script>

<div class="toasts" aria-live="polite">
  {#each app.toasts as tt (tt.id)}
    {@const Icon = ICONS[tt.kind]}
    <div class="toast {tt.kind}" in:fly={{ y: 12, duration: 220 }} out:fly={{ x: 30, duration: 180 }}>
      <Icon />
      <span class="grow selectable">{tt.text}</span>
      {#if tt.action}
        <button class="btn btn-sm btn-soft" onclick={() => { tt.action?.run(); dismissToast(tt.id); }}>{tt.action.label}</button>
      {/if}
      <button class="icon-btn x" aria-label="×" onclick={() => dismissToast(tt.id)}><X /></button>
      <i class="timer" style="animation-duration:{tt.ms}ms"></i>
    </div>
  {/each}
</div>

<style>
  .toasts { position: fixed; right: 16px; bottom: calc(var(--statusbar-h) + 14px); z-index: 1200; display: flex; flex-direction: column; gap: 8px; align-items: flex-end; pointer-events: none; }
  .toast {
    pointer-events: auto; position: relative; overflow: hidden; min-width: 280px; max-width: 420px; display: flex; align-items: flex-start; gap: 10px;
    padding: 11px 10px 11px 13px; border-radius: 10px; background: var(--bg-elevated); border: 1px solid var(--border-strong);
    box-shadow: var(--shadow-lg); font-size: 12.5px; line-height: 1.45;
  }
  .toast > :global(svg) { width: 17px; height: 17px; margin-top: 1px; }
  .toast.ok > :global(svg) { color: var(--sage); }
  .toast.info > :global(svg) { color: var(--accent-text); }
  .toast.warn > :global(svg) { color: var(--amber); }
  .toast.bad > :global(svg) { color: var(--danger); }
  .x { width: 22px; height: 22px; margin: -2px -2px 0 0; }
  .x :global(svg) { width: 13px; height: 13px; }
  .timer { position: absolute; left: 0; bottom: 0; height: 2px; width: 100%; background: currentColor; opacity: 0.18; transform-origin: left; animation: shrink linear forwards; }
  .toast:hover .timer { animation-play-state: paused; }
  @keyframes shrink { from { transform: scaleX(1); } to { transform: scaleX(0); } }
</style>
