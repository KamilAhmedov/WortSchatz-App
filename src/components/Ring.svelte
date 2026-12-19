<script lang="ts">
  let { value = 0, size = 120, stroke = 10, color = "var(--accent)", children }: { value?: number; size?: number; stroke?: number; color?: string; children?: import("svelte").Snippet } = $props();
  const r = $derived((size - stroke) / 2);
  const c = $derived(2 * Math.PI * r);
  const v = $derived(Math.max(0, Math.min(100, value)));
</script>

<div class="ring" style="width:{size}px;height:{size}px">
  <svg width={size} height={size} viewBox="0 0 {size} {size}">
    <circle cx={size / 2} cy={size / 2} {r} fill="none" stroke="var(--bg-hover)" stroke-width={stroke} />
    <circle
      cx={size / 2} cy={size / 2} {r} fill="none" stroke={color} stroke-width={stroke} stroke-linecap="round"
      stroke-dasharray={c} stroke-dashoffset={c * (1 - v / 100)} transform="rotate(-90 {size / 2} {size / 2})"
      style="transition: stroke-dashoffset 0.8s var(--ease)"
    />
  </svg>
  <div class="inner">{@render children?.()}</div>
</div>

<style>
  .ring { position: relative; flex-shrink: 0; }
  .inner { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
</style>
