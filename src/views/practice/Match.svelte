<script lang="ts">
  /* Matching in groups of five: pick a word on the left, its meaning on the right. */
  import { Check } from "@lucide/svelte";
  import { untrack } from "svelte";
  import { t } from "../../lib/i18n/index.svelte";
  import { shuffle } from "../../lib/util";
  import { onDestroy } from "svelte";
  import { sameMeaning } from "./types";
  import type { Word } from "../../lib/types";

  let { words, onanswer, onend }: { words: Word[]; onanswer: (w: Word, ok: boolean) => void; onend: () => void } = $props();

  // the parent remounts this component for every run, so the first value is the only one
  const groups: Word[][] = untrack(() => {
    const g: Word[][] = [];
    for (let k = 0; k < words.length; k += 5) g.push(words.slice(k, k + 5));
    return g;
  });

  let g = $state(0);
  let left = $state<Word[]>([]);
  let right = $state<Word[]>([]);
  let selL = $state<string | null>(null);
  let selR = $state<string | null>(null);
  // the two sides apart: with two words of the same meaning, a word can go with the other one's tile
  let matched = $state<Set<string>>(new Set());
  let matchedR = $state<Set<string>>(new Set());
  let later: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => clearTimeout(later));
  let wrong = $state<{ l: string; r: string } | null>(null);

  function load() {
    left = shuffle(groups[g] ?? []);
    right = shuffle(groups[g] ?? []);
    matched = new Set();
    matchedR = new Set();
    selL = selR = null;
  }
  load();

  function pickL(id: string) {
    if (matched.has(id) || wrong) return;
    selL = selL === id ? null : id;
    check();
  }
  function pickR(id: string) {
    if (matchedR.has(id) || wrong) return;
    selR = selR === id ? null : id;
    check();
  }
  function check() {
    if (!selL || !selR) return;
    const w = left.find((x) => x.id === selL)!;
    const r = right.find((x) => x.id === selR)!;
    if (sameMeaning(w, r)) {
      onanswer(w, true);
      matched = new Set([...matched, selL]);
      matchedR = new Set([...matchedR, selR]);
      selL = selR = null;
      if (matched.size === left.length) {
        later = setTimeout(() => {
          if (g + 1 < groups.length) {
            g++;
            load();
          } else onend();
        }, 480);
      }
    } else {
      onanswer(w, false);
      wrong = { l: selL, r: selR };
      setTimeout(() => {
        wrong = null;
        selL = selR = null;
      }, 520);
    }
  }
</script>

<div class="steps"><div class="bar"><i style="width:{((g + matched.size / Math.max(1, left.length)) / groups.length) * 100}%"></i></div><span class="muted tabular">{t("pr.match.stage", { i: g + 1, n: groups.length })}</span></div>
<p class="hint" style="margin-bottom:12px">{t("pr.match.hint")}</p>

{#key g}
  <div class="board anim-up">
    <div class="colm">
      {#each left as w (w.id)}
        <button class="tile" class:sel={selL === w.id} class:done={matched.has(w.id)} class:err={wrong?.l === w.id} onclick={() => pickL(w.id)} disabled={matched.has(w.id)}>
          {#if w.article !== "none"}<span class="t-{w.article} a">{w.article}</span>{/if}<span class="grow">{w.word}</span>
          {#if matched.has(w.id)}<Check />{/if}
        </button>
      {/each}
    </div>
    <div class="colm">
      {#each right as w (w.id)}
        <button class="tile" class:sel={selR === w.id} class:done={matchedR.has(w.id)} class:err={wrong?.r === w.id} onclick={() => pickR(w.id)} disabled={matchedR.has(w.id)}>
          <span class="grow">{w.translation}</span>
          {#if matchedR.has(w.id)}<Check />{/if}
        </button>
      {/each}
    </div>
  </div>
{/key}

<style>
  .steps { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; font-size: 12px; }
  .steps .bar { flex: 1; }
  .board { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
  .colm { display: flex; flex-direction: column; gap: 8px; }
  .tile {
    display: flex; align-items: center; gap: 8px; min-height: 52px; padding: 8px 14px; border-radius: 11px; text-align: left; cursor: default;
    font-size: 14px; font-weight: 600; color: var(--text-primary); border: 1px solid var(--border-strong); background: var(--btn-grad); box-shadow: var(--btn-inset); transition: all 0.16s var(--ease);
  }
  .tile .a { font-weight: 700; }
  .tile:hover:not(:disabled) { border-color: var(--accent); }
  .tile.sel { border-color: var(--accent); background: var(--accent-soft); }
  .tile.done { border-color: transparent; background: var(--sage-soft); color: var(--sage); opacity: 0.75; cursor: default; }
  .tile.done :global(svg) { width: 16px; height: 16px; }
  .tile.err { border-color: var(--danger); background: var(--danger-soft); animation: shake 0.42s ease; }
</style>
