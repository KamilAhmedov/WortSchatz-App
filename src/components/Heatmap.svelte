<script lang="ts">
  /* GitHub-style study calendar: the last `weeks` weeks, Monday-first columns. */
  import { addDays, localDay } from "../lib/util";
  import { fmtDate, t, i18n, weekdayNames, localDate } from "../lib/i18n/index.svelte";
  let { counts, weeks = 20, today: day }: { counts: Map<string, number>; weeks?: number; today: string } = $props();

  const cells = $derived.by(() => {
    const today = new Date(day + "T12:00:00");
    const dow = (today.getDay() + 6) % 7; // Monday = 0
    const start = addDays(today, -dow - (weeks - 1) * 7);
    const out: { day: string; n: number; future: boolean }[] = [];
    for (let i = 0; i < weeks * 7; i++) {
      const d = addDays(start, i);
      const key = localDay(d);
      out.push({ day: key, n: counts.get(key) ?? 0, future: d > today });
    }
    return out;
  });
  /* a month name above the first column of each month */
  const months = $derived.by(() => {
    const out: string[] = new Array(weeks).fill("");
    let last = -9;
    for (let w = 0; w < weeks; w++) {
      const d = new Date(cells[w * 7].day + "T12:00:00");
      const prev = w ? new Date(cells[(w - 1) * 7].day + "T12:00:00") : null;
      if (prev && prev.getMonth() === d.getMonth()) continue;
      // a month that only just started at the left edge would crowd the next name
      if (!prev && d.getDate() > 14) continue;
      if (w - last < 3) continue;
      out[w] = localDate(d, { month: "short" });
      last = w;
    }
    return out;
  });
  const wd = $derived(weekdayNames("short"));
  const max = $derived(Math.max(1, ...cells.map((c) => c.n)));
  // the app's own hover label instead of the browser's slow yellow title box
  let tip = $state<{ x: number; y: number; text: string } | null>(null);
  function show(e: MouseEvent, c: { day: string; n: number; future?: boolean }) {
    if (c.future) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    // near the edge of a phone the label would stick out
    tip = { x: Math.max(74, Math.min(innerWidth - 74, r.left + r.width / 2)), y: r.top, text: `${fmtDate(c.day + "T12:00:00")} · ${c.n}` };
  }
  const level = (n: number) => (n === 0 ? 0 : n <= max * 0.25 ? 1 : n <= max * 0.5 ? 2 : n <= max * 0.75 ? 3 : 4);
</script>

<svelte:window onscrollcapture={() => (tip = null)} />

<div class="heat">
  <div class="wrap">
    <div class="days">{#each wd as d, i (i)}{#if i % 2 === 0}<span style="grid-row:{i + 2}">{d}</span>{/if}{/each}</div>
    <div>
      <div class="months" style="grid-template-columns: repeat({weeks}, 13px)">{#each months as m, i (i)}<span>{m}</span>{/each}</div>
      <div class="grid" style="grid-template-columns: repeat({weeks}, 13px)">
        {#each cells as c (c.day)}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <i class="l{c.future ? 'f' : level(c.n)}" onmouseenter={(e) => show(e, c)} onmouseleave={() => (tip = null)}></i>
        {/each}
      </div>
    </div>
  </div>
  {#if tip}<div class="htip" style="left:{tip.x}px;top:{tip.y}px">{tip.text}</div>{/if}
  <div class="legend">
    <span>{t("sx.less")}</span><i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i><span>{t("sx.more")}</span>
  </div>
</div>

<style>
  .heat { width: max-content; max-width: 100%; }
  .wrap { display: flex; gap: 6px; }
  .days { display: grid; grid-template-rows: 16px repeat(7, 13px); row-gap: 3px; font-size: 10.5px; color: var(--text-muted); }
  .days span { line-height: 13px; }
  .months { display: grid; column-gap: 3px; height: 16px; font-size: 10.5px; color: var(--text-muted); }
  .months span { white-space: nowrap; overflow: visible; width: 0; }
  .grid { display: grid; grid-auto-flow: column; grid-template-rows: repeat(7, 13px); gap: 3px; }
  i { display: block; width: 13px; height: 13px; border-radius: 3px; background: var(--bg-hover); }
  .l1 { background: color-mix(in srgb, var(--sage) 30%, var(--bg-hover)); }
  .l2 { background: color-mix(in srgb, var(--sage) 55%, var(--bg-hover)); }
  .l3 { background: color-mix(in srgb, var(--sage) 78%, var(--bg-hover)); }
  .l4 { background: var(--sage); }
  .lf { background: transparent; box-shadow: inset 0 0 0 1px var(--border); }
  .legend { display: flex; align-items: center; justify-content: flex-end; gap: 3px; margin-top: 8px; font-size: 11px; color: var(--text-muted); }
  .legend i { width: 10px; height: 10px; }
  .legend span { margin: 0 4px; }
  .htip {
    position: fixed; z-index: 1500; transform: translate(-50%, calc(-100% - 6px)); pointer-events: none; white-space: nowrap;
    padding: 4px 8px; border-radius: var(--r-sm); background: #2f2f2f; color: rgba(255, 255, 255, 0.9); font-size: 12px; font-weight: 500; box-shadow: var(--shadow-lg);
    font-variant-numeric: tabular-nums;
  }
</style>
