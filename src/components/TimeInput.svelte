<script lang="ts">
  /* A 24-hour HH:MM field of the app's own. The browser's time input follows the system
     locale (07:00 PM on an English Windows) and opens a web-style picker; this one is the
     same everywhere. Type 7, 730 or 19:30; arrow keys step hours (left part) or minutes. */
  let {
    value,
    onchange,
    label = "",
    class: cls = "",
  }: { value: string; onchange: (v: string) => void; label?: string; class?: string } = $props();

  let text = $state("");
  let el: HTMLInputElement | undefined = $state();
  $effect(() => { text = value; });

  const pad = (n: number) => String(n).padStart(2, "0");

  /** "7" → 07:00, "730" → 07:30, "1945" → 19:45, "19:5" → 19:05; null if it is not a time */
  function parse(s: string): string | null {
    const t = s.trim();
    let h: number, m: number;
    const parts = t.split(/[:.\s]/).filter(Boolean);
    if (parts.length >= 2) { h = +parts[0]; m = +parts[1]; }
    else {
      const d = t.replace(/\D/g, "");
      if (!d) return null;
      if (d.length <= 2) { h = +d; m = 0; }
      else { h = +d.slice(0, d.length - 2); m = +d.slice(-2); }
    }
    if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
    return `${pad(h)}:${pad(m)}`;
  }

  function commit() {
    const v = parse(text);
    if (v && v !== value) onchange(v);
    text = v ?? value; // an invalid entry falls back to the last good time
  }

  function step(e: KeyboardEvent, dir: 1 | -1) {
    e.preventDefault();
    const cur = parse(text) ?? value;
    let [h, m] = cur.split(":").map(Number);
    const hours = (el?.selectionStart ?? 5) <= 2;
    if (hours) h = (h + dir + 24) % 24;
    else {
      // 5-minute steps; an odd minute first snaps to the nearest step in that direction
      m = m % 5 ? (dir > 0 ? Math.ceil(m / 5) : Math.floor(m / 5)) * 5 : m + dir * 5;
      if (m >= 60) { m -= 60; h = (h + 1) % 24; }
      if (m < 0) { m += 60; h = (h + 23) % 24; }
    }
    const pos = el?.selectionStart ?? 0;
    text = `${pad(h)}:${pad(m)}`;
    onchange(text);
    queueMicrotask(() => el?.setSelectionRange(pos, pos));
  }

  function key(e: KeyboardEvent) {
    if (e.key === "ArrowUp") step(e, 1);
    else if (e.key === "ArrowDown") step(e, -1);
    else if (e.key === "Enter") { commit(); el?.blur(); }
    else if (e.key === "Escape") { text = value; el?.blur(); e.stopPropagation(); }
  }
</script>

<input
  bind:this={el}
  class="time-in {cls}"
  type="text"
  inputmode="numeric"
  maxlength="5"
  spellcheck="false"
  autocomplete="off"
  aria-label={label || undefined}
  bind:value={text}
  oninput={() => (text = text.replace(/[^\d:.]/g, ""))}
  onblur={commit}
  onkeydown={key}
  onfocus={(e) => e.currentTarget.select()}
/>

<style>
  .time-in {
    width: 5.6ch; box-sizing: content-box; border: none; outline: none; padding: 0; background: none;
    color: var(--text-primary); font: inherit; font-size: 13px; font-variant-numeric: tabular-nums; text-align: center; cursor: text;
  }
</style>
