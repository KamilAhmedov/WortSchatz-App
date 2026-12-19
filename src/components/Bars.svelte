<script lang="ts">
  /* Vertical bars, optionally stacked in two series (e.g. reviews + practice). */
  let {
    data,
    height = 120,
    colors = ["var(--accent)", "var(--violet)"],
    highlightLast = false,
  }: { data: { label: string; values: number[]; title?: string }[]; height?: number; colors?: string[]; highlightLast?: boolean } = $props();
  const max = $derived(Math.max(1, ...data.map((d) => d.values.reduce((a, b) => a + b, 0))));
</script>

<div class="bars" style="height:{height + 22}px;gap:{data.length > 40 ? 2 : data.length > 14 ? 4 : 6}px">
  {#each data as d, i (i)}
    {@const total = d.values.reduce((a, b) => a + b, 0)}
    <div class="col" class:last={highlightLast && i === data.length - 1} data-tip={d.title ?? `${d.label}: ${total}`} data-tip-pos="top">
      <div class="stack" style="height:{height}px">
        {#each d.values as v, j (j)}
          <i style="height:{(v / max) * 100}%;background:{colors[j % colors.length]}"></i>
        {/each}
        {#if !total}<i class="zero"></i>{/if}
      </div>
      <span class="lbl">{d.label}</span>
    </div>
  {/each}
</div>

<style>
  .bars { display: flex; align-items: flex-end; width: 100%; }
  .col { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 6px; }
  .stack { width: 100%; max-width: 34px; display: flex; flex-direction: column-reverse; border-radius: 4px; overflow: hidden; }
  .stack i { display: block; width: 100%; transition: height 0.6s var(--ease); }
  .stack i:first-child { border-radius: 0 0 5px 5px; }
  .stack i:last-child { border-radius: 5px 5px 0 0; }
  .stack i:only-child { border-radius: 5px; }
  .stack .zero { height: 3px; background: var(--bg-hover) !important; border-radius: 3px; }
  .col:hover .stack { opacity: 0.8; }
  .lbl { font-size: 11px; color: var(--text-muted); white-space: nowrap; height: 14px; }
  .last .lbl { color: var(--text-primary); font-weight: 600; }
</style>
