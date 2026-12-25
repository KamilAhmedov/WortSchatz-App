<script lang="ts">
  /* Picks the scene, the level and the user's own words for a role play. */
  import { Drama, Shuffle, Play, Check } from "@lucide/svelte";
  import { app } from "../../lib/store.svelte";
  import { t } from "../../lib/i18n/index.svelte";
  import { SCENARIOS, RP_LEVELS, roleplayWords } from "../../lib/assistantModes";
  import { byId } from "../../lib/chat.svelte";
  import { fullWord } from "../../lib/util";

  let { id, onstart, disabled = false }: { id: number; onstart: (id: number) => void; disabled?: boolean } = $props();
  const s = $derived(byId(id)?.rpSetup);
  const words = $derived((s?.words ?? []).map((wid) => app.words.find((w) => w.id === wid)).filter((w) => !!w));

  function reshuffle() {
    if (s) s.words = roleplayWords(app.words).map((w) => w.id);
  }
</script>

{#if s}
  <div class="card rp anim-pop">
    <div class="hd"><Drama /><strong>{t("rp.title")}</strong></div>
    <div class="label">{t("rp.scene")}</div>
    <div class="scenes">
      {#each SCENARIOS as sc (sc.id)}
        <button class="chip" class:on={s.scenario === sc.id} disabled={s.started} onclick={() => (s.scenario = sc.id)}>{t(`rp.s.${sc.id}`)}</button>
      {/each}
    </div>
    <div class="label">{t("rp.level")}</div>
    <div class="seg lvl">
      {#each RP_LEVELS as l (l)}<button class:on={s.level === l} disabled={s.started} onclick={() => (s.level = l)}>{l}</button>{/each}
    </div>
    {#if words.length}
      <div class="label row">{t("rp.words")}
        {#if !s.started}<button class="icon-btn sm" data-tip={t("rp.shuffle")} aria-label={t("rp.shuffle")} onclick={reshuffle}><Shuffle /></button>{/if}
      </div>
      <div class="words" lang="de">{#each words as w (w.id)}<span class="wd">{fullWord(w)}</span>{/each}</div>
    {/if}
    {#if s.started}
      <span class="badge ok"><Check />{t("rp.started")}</span>
    {:else}
      <button class="btn btn-sm btn-primary go" onclick={() => onstart(id)} {disabled}><Play />{t("rp.start")}</button>
      <div class="hint">{t("rp.cost")}</div>
    {/if}
  </div>
{/if}

<style>
  .rp { padding: 12px; display: flex; flex-direction: column; gap: 7px; }
  .hd { display: flex; align-items: center; gap: 7px; font-size: 13px; }
  .hd :global(svg) { width: 15px; height: 15px; color: var(--violet); }
  .label { font-size: 11px; color: var(--text-muted); font-weight: 600; margin-top: 3px; display: flex; align-items: center; gap: 4px; }
  .scenes { display: flex; flex-wrap: wrap; gap: 4px; }
  .scenes .chip { height: 24px; font-size: 11.5px; }
  .lvl { align-self: flex-start; }
  .lvl button { min-width: 32px; height: 24px; font-size: 11px; font-weight: 600; }
  .icon-btn.sm { width: 20px; height: 20px; }
  .icon-btn.sm :global(svg) { width: 12px; height: 12px; }
  .words { display: flex; flex-wrap: wrap; gap: 4px; }
  .wd { font-size: 11.5px; padding: 2px 7px; border-radius: 5px; background: var(--bg-hover); color: var(--text-secondary); }
  .go { align-self: flex-start; margin-top: 4px; }
  .hint { font-size: 11px; color: var(--text-muted); }
  .badge { align-self: flex-start; }
</style>
