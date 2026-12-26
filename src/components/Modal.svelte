<script lang="ts">
  import { X } from "@lucide/svelte";
  import { isPhone } from "../lib/platform";
  import { layer } from "../lib/layers.svelte";
  import type { Snippet } from "svelte";
  import { fade, fly, scale } from "svelte/transition";
  import { cubicOut } from "svelte/easing";

  let {
    title = "",
    width = 520,
    onclose,
    children,
    footer,
    head,
    dismissable = true,
    flush = false,
    side = false,
  }: {
    title?: string;
    width?: number;
    onclose: () => void;
    children: Snippet;
    footer?: Snippet;
    head?: Snippet;
    dismissable?: boolean;
    flush?: boolean;
    /** a panel that slides in at the right edge instead of a box in the middle */
    side?: boolean;
  } = $props();

  const enter = (node: Element) => (side ? fly(node, { x: 32, duration: 200, easing: cubicOut, opacity: 0 }) : scale(node, { start: 0.97, duration: 170 }));

  let box: HTMLDivElement;
  layer(() => true, () => { if (dismissable) onclose(); });

  function key(e: KeyboardEvent) {
    if (e.key === "Escape" && dismissable) {
      e.stopPropagation();
      onclose();
    }
  }
  $effect(() => {
    // focus the first field (or the dialog itself) when it opens
    // (on a phone the keyboard would jump up and cover half of it: only where typing is the point)
    const first = box?.querySelector<HTMLElement>(isPhone() ? "[autofocus]" : "[autofocus], input:not([type=checkbox]):not([disabled]), textarea, select");
    (first ?? box)?.focus();
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="backdrop" class:side transition:fade={{ duration: 140 }} onmousedown={(e) => e.target === e.currentTarget && dismissable && onclose()} onkeydown={key}>
  <div class="modal" bind:this={box} tabindex="-1" role="dialog" aria-modal="true" aria-label={title} style="width:min({width}px, calc(100vw - 48px))" transition:enter>
    {#if title || head}
      <div class="head">
        {#if head}{@render head()}{:else}<h2>{title}</h2>{/if}
        {#if dismissable}<button class="icon-btn" onclick={onclose} aria-label="×"><X /></button>{/if}
      </div>
    {/if}
    <div class="body" class:flush>{@render children()}</div>
    {#if footer}<div class="foot">{@render footer()}</div>{/if}
  </div>
</div>

<style>
  .backdrop { position: fixed; inset: 0; z-index: 1000; background: rgba(0, 0, 0, 0.55); backdrop-filter: blur(2px); display: grid; place-items: center; padding: 24px; }
  :global(:root[data-theme="light"]) .backdrop { background: rgba(20, 24, 32, 0.32); }
  .modal {
    max-height: calc(100vh - 80px); display: flex; flex-direction: column; outline: none;
    background: var(--bg-elevated); border: 1px solid var(--border-strong); border-radius: 12px; box-shadow: var(--shadow-lg);
  }
  .head { display: flex; align-items: center; gap: 10px; justify-content: space-between; padding: 14px 14px 0 20px; }
  .head h2 { font-size: 15px; font-weight: 600; letter-spacing: -0.01em; }
  .body { padding: 16px 20px 18px; overflow-y: auto; min-height: 0; }
  .body.flush { padding: 0; }
  /* side panel: below the title bar (the window stays movable), full height, page dimmed only lightly */
  .backdrop.side { top: var(--titlebar-h); display: flex; justify-content: flex-end; align-items: stretch; padding: 8px; background: rgba(0, 0, 0, 0.3); backdrop-filter: none; }
  :global(:root[data-theme="light"]) .backdrop.side { background: rgba(20, 24, 32, 0.14); }
  .side .modal { max-height: none; min-height: 0; }
  .side .head { padding: 12px 10px 10px 18px; border-bottom: 1px solid var(--border); }
  .side .body { flex: 1; padding: 16px 18px 18px; scrollbar-gutter: stable; }
  .side .foot { padding: 10px 12px; }
  .foot { display: flex; justify-content: flex-end; align-items: center; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--border); background: var(--bg-card); border-radius: 0 0 12px 12px; }
</style>
