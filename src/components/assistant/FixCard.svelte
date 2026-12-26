<script lang="ts">
  /* A corrected text: the learner's words with the wrong ones struck through and the right ones in
     green, then one short reason per mistake. The differences are worked out here, offline. */
  import { SpellCheck, Copy, Check, PartyPopper } from "@lucide/svelte";
  import { t } from "../../lib/i18n/index.svelte";
  import { copyText } from "../../lib/store.svelte";
  import type { FixResult } from "../../lib/assistantModes";

  let { fix }: { fix: FixResult } = $props();
  let copied = $state(false);

  async function copy() {
    if (!(await copyText(fix.corrected, false))) return;
    copied = true;
    setTimeout(() => (copied = false), 1400);
  }
</script>

<div class="card fx anim-pop">
  <div class="hd">
    <SpellCheck />
    <strong class="grow">{t("fx.title")}</strong>
    {#if !fix.ok}
      <button class="icon-btn" data-tip={t("fx.copy")} aria-label={t("fx.copy")} onclick={copy}>{#if copied}<Check />{:else}<Copy />{/if}</button>
    {/if}
  </div>
  {#if fix.ok}
    <div class="ok"><PartyPopper />{t("fx.ok")}</div>
  {:else}
    <div class="diff selectable" lang="de">
      {#each fix.diff as d, i (i)}
        {#if d.word === "\n"}<br />{:else}{#if d.kind === "ok"}<span>{d.word}</span>
        {:else if d.kind === "case"}<span class="cs" title={d.word}>{d.right}</span>
        {:else if d.kind === "extra"}<s class="bad">{d.word}</s>
        {:else}<span class="good">{d.word}</span>{/if}{" "}{/if}
      {/each}
    </div>
    <div class="legend"><s class="bad">{t("fx.wrong")}</s><span class="good">{t("fx.right")}</span></div>
    {#if fix.notes.length}
      <div class="notes">
        {#each fix.notes as n, i (i)}
          <div class="n">
            <div class="pair" lang="de">{#if n.wrong}<s class="bad">{n.wrong}</s>{/if}<span class="arr">→</span><span class="good">{n.right || "—"}</span></div>
            {#if n.why}<div class="why">{n.why}</div>{/if}
          </div>
        {/each}
      </div>
    {/if}
  {/if}
</div>

<style>
  .fx { padding: 12px; display: flex; flex-direction: column; gap: 9px; }
  .hd { display: flex; align-items: center; gap: 7px; font-size: 13px; }
  .hd > :global(svg) { width: 15px; height: 15px; color: var(--violet); }
  .hd .icon-btn { width: 24px; height: 24px; }
  .hd .icon-btn :global(svg) { width: 13px; height: 13px; }
  .ok { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--sage); }
  .ok :global(svg) { width: 15px; height: 15px; }
  .diff { font-size: 13px; line-height: 1.75; white-space: normal; }
  .bad { color: var(--danger); text-decoration-thickness: 1.5px; }
  .good { color: var(--sage); font-weight: 600; background: color-mix(in srgb, var(--sage) 14%, transparent); border-radius: 3px; padding: 0 2px; }
  .cs { text-decoration: underline wavy color-mix(in srgb, var(--amber) 80%, transparent); text-underline-offset: 3px; }
  .legend { display: flex; gap: 10px; font-size: 10.5px; color: var(--text-muted); }
  .notes { display: flex; flex-direction: column; gap: 8px; border-top: 1px solid var(--border); padding-top: 9px; }
  .n { display: flex; flex-direction: column; gap: 2px; font-size: 12.5px; }
  .pair { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; }
  .arr { color: var(--text-muted); font-size: 11px; }
  .why { font-size: 12px; color: var(--text-secondary); }
</style>
