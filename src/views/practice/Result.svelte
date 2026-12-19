<script lang="ts">
  import { Trophy, RotateCw, LayoutGrid, Flame, Check, X, Medal, Volume2 } from "@lucide/svelte";
  import Ring from "../../components/Ring.svelte";
  import { t } from "../../lib/i18n/index.svelte";
  import { fullWord } from "../../lib/util";
  import { speak } from "../../lib/speech";
  import type { Mode, Session } from "./types";

  let { mode, session, onagain, onmodes }: { mode: Mode; session: Session; onagain: () => void; onmodes: () => void } = $props();

  const total = $derived(session.correct + session.wrong);
  const pct = $derived(total ? Math.round((session.correct / total) * 100) : 0);
  const value = $derived(mode === "time_attack" ? session.correct : session.score);
  const title = $derived(
    mode === "time_attack"
      ? value >= 35 ? t("pr.end.perfect") : value >= 20 ? t("pr.end.great") : t("pr.end.retry")
      : pct >= 95 ? t("pr.end.perfect") : pct >= 70 ? t("pr.end.great") : t("pr.end.retry"),
  );
</script>

<div class="res anim-up">
  <div class="top card">
    {#if session.record}<div class="rec anim-pop"><Trophy />{t("pr.end.record")}</div>{/if}
    <Ring value={pct} size={132} stroke={11} color={pct >= 70 ? "var(--sage)" : pct >= 40 ? "var(--amber)" : "var(--danger)"}>
      <strong class="pct">{pct}%</strong>
    </Ring>
    <div class="grow">
      <span class="label">{t("pr.end.title")} · {t(`pr.m.${mode}`)}</span>
      <h2>{title}</h2>
      <div class="kpis">
        <div><span>{mode === "time_attack" ? t("pr.end.correct") : t("pr.end.score")}</span><b class="tabular">{value}</b></div>
        <div><span><Check />{t("pr.end.correct")}</span><b class="ok tabular">{session.correct}</b></div>
        <div><span><X />{t("pr.end.wrong")}</span><b class="bad tabular">{session.wrong}</b></div>
        <div><span><Flame />{t("pr.end.combo")}</span><b class="tabular">{session.maxCombo}</b></div>
      </div>
    </div>
  </div>

  <div class="card card-pad">
    <div class="card-head"><span class="card-title"><Medal />{t("pr.end.mistakes")}</span></div>
    {#if session.mistakes.length}
      <div class="mist">
        {#each session.mistakes as w (w.id)}
          <div class="mi">
            <span class="art {w.article}">{w.article === "none" ? "—" : w.article}</span>
            <b>{w.word}</b><span class="grow muted ellipsis">{w.translation}</span>
            <button class="icon-btn" aria-label={t("common.speak")} onclick={() => speak(fullWord(w))}><Volume2 /></button>
          </div>
        {/each}
      </div>
    {:else}
      <p class="hint">{t("pr.end.noMistakes")}</p>
    {/if}
  </div>

  <div class="row" style="justify-content:center;gap:10px">
    <button class="btn btn-lg" onclick={onmodes}><LayoutGrid />{t("pr.end.modes")}</button>
    <button class="btn btn-primary btn-lg" onclick={onagain}><RotateCw />{t("pr.end.again")}</button>
  </div>
</div>

<style>
  .res { display: flex; flex-direction: column; gap: 14px; }
  .top { position: relative; display: flex; align-items: center; gap: 26px; padding: 24px 28px; background: var(--card-face); }
  .rec { position: absolute; top: -12px; right: 20px; display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 999px; background: var(--amber); color: #fff; font-weight: 700; font-size: 12px;  }
  .rec :global(svg) { width: 14px; height: 14px; }
  .pct { font-family: var(--font-display); font-size: 28px; font-weight: 700; }
  h2 { font-family: var(--font-display); font-size: 24px; font-weight: 700; letter-spacing: -0.02em; margin: 2px 0 12px; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
  .kpis div { display: flex; flex-direction: column; gap: 2px; padding: 9px 12px; border-radius: 9px; background: var(--bg-hover); }
  .kpis span { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; color: var(--text-muted); }
  .kpis span :global(svg) { width: 12px; height: 12px; }
  .kpis b { font-size: 19px; font-weight: 700; }
  .ok { color: var(--sage); } .bad { color: var(--danger); }
  .mist { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 14px; }
  .mi { display: flex; align-items: center; gap: 8px; font-size: 12.8px; height: 32px; }
  .mi .icon-btn { width: 24px; height: 24px; }
  .mi .icon-btn :global(svg) { width: 13px; height: 13px; }
</style>
