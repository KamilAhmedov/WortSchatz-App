<script lang="ts">
  let { parts, size = 132, stroke = 16, children }: { parts: { value: number; color: string; label: string }[]; size?: number; stroke?: number; children?: import("svelte").Snippet } = $props();
  const total = $derived(parts.reduce((a, p) => a + p.value, 0));
  const r = $derived((size - stroke) / 2);
  const c = $derived(2 * Math.PI * r);
  const segs = $derived.by(() => {
    let acc = 0;
    return parts.map((p) => {
      const len = total ? (p.value / total) * c : 0;
      const s = { ...p, len, off: acc };
      acc += len;
      return s;
    });
  });
</script>

<div class="donut" style="width:{size}px;height:{size}px">
  <svg width={size} height={size}>
    <circle cx={size / 2} cy={size / 2} {r} fill="none" stroke="var(--bg-hover)" stroke-width={stroke} />
    {#each segs as s (s.label)}
      {#if s.len > 0}
        <circle
          cx={size / 2} cy={size / 2} {r} fill="none" stroke={s.color} stroke-width={stroke}
          stroke-dasharray="{Math.max(0, s.len - 2)} {c}" stroke-dashoffset={-s.off}
          transform="rotate(-90 {size / 2} {size / 2})"
        ><title>{s.label}: {s.value}</title></circle>
      {/if}
    {/each}
  </svg>
  <div class="inner">{@render children?.()}</div>
</div>

<style>
  .donut { position: relative; flex-shrink: 0; }
  .inner { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; }
</style>
