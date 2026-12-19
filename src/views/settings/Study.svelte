<script lang="ts">
  import { app, setPrefs } from "../../lib/store.svelte";
  import { t } from "../../lib/i18n/index.svelte";
  import { srsConfig, goodPath, SRS_PRESETS, MAX_CHOICES, type SrsConfig } from "../../lib/srs";
  const GOALS = [10, 20, 30, 50, 80, 120];

  const srs = $derived(srsConfig(app.prefs.srs));
  const presetOf = (c: SrsConfig) =>
    (Object.keys(SRS_PRESETS) as (keyof typeof SRS_PRESETS)[]).find((k) => SRS_PRESETS[k].max === c.max && SRS_PRESETS[k].steps.every((d, i) => d === c.steps[i])) ?? "custom";
  let custom = $state(false);
  const preset = $derived(custom ? "custom" : presetOf(srs));
  const path = $derived(goodPath(srs, 7));

  function saveSrs(c: SrsConfig) {
    setPrefs({ srs: srsConfig(c) });
  }
  function pick(k: keyof typeof SRS_PRESETS | "custom") {
    custom = k === "custom";
    if (k !== "custom") saveSrs({ steps: [...SRS_PRESETS[k].steps] as SrsConfig["steps"], max: SRS_PRESETS[k].max });
  }
  function setStep(i: number, v: number) {
    const steps = [...srs.steps] as SrsConfig["steps"];
    steps[i] = v;
    // a later step never comes before an earlier one
    for (let j = i + 1; j < 3; j++) if (steps[j] < steps[i]) steps[j] = steps[i];
    for (let j = i - 1; j >= 0; j--) if (steps[j] > steps[i]) steps[j] = steps[i];
    saveSrs({ steps, max: srs.max });
  }
</script>

<div class="sgroup">
  <h3>{t("nav.review")}</h3>
  <div class="sbox">
    <div class="srow">
      <div class="st"><strong>{t("se.goal")}</strong><span class="hint">{t("se.goalHint")}</span></div>
      <div class="seg">{#each GOALS as g (g)}<button class:on={app.goal === g} onclick={() => setPrefs({ dailyGoal: g })}>{g}</button>{/each}</div>
    </div>
    <div class="srow">
      <div class="st"><strong>{t("se.front")}</strong></div>
      <div class="seg">
        <button class:on={(app.prefs.reviewFront ?? "german") === "german"} onclick={() => setPrefs({ reviewFront: "german" })}>{t("rv.front.german")}</button>
        <button class:on={app.prefs.reviewFront === "meaning"} onclick={() => setPrefs({ reviewFront: "meaning" })}>{t("rv.front.meaning")}</button>
      </div>
    </div>
    <div class="srow">
      <div class="st"><strong>{t("se.queueProg")}</strong><span class="hint">{t("se.queueProgHint")}</span></div>
      <div class="seg">
        <button class:on={(app.prefs.queueProgress ?? "bar") === "bar"} onclick={() => setPrefs({ queueProgress: "bar" })}>{t("se.queueProg.bar")}</button>
        <button class:on={app.prefs.queueProgress === "percent"} onclick={() => setPrefs({ queueProgress: "percent" })}>{t("se.queueProg.pct")}</button>
      </div>
    </div>
    <div class="srow">
      <div class="st"><strong>{t("se.autoSpeak")}</strong></div>
      <label class="switch"><input type="checkbox" checked={!!app.prefs.autoSpeak} onchange={(e) => setPrefs({ autoSpeak: e.currentTarget.checked })} /><span class="track"></span></label>
    </div>
  </div>
</div>

<div class="sgroup">
  <h3>{t("se.srs")}</h3>
  <div class="sbox">
    <div class="srow">
      <div class="st"><strong>{t("se.srs.pace")}</strong><span class="hint">{t("se.srsHint")}</span></div>
      <div class="seg">
        {#each ["frequent", "normal", "relaxed", "custom"] as const as k (k)}
          <button class:on={preset === k} onclick={() => pick(k)}>{t(`se.srs.${k}`)}</button>
        {/each}
      </div>
    </div>
    {#if preset === "custom"}
      {#each [0, 1, 2] as i (i)}
        <div class="srow">
          <div class="st"><strong>{t("se.srs.step", { n: i + 1 })}</strong></div>
          <div class="stepper">
            <button class="btn btn-sm btn-icon" aria-label="−" disabled={srs.steps[i] <= 1} onclick={() => setStep(i, srs.steps[i] - 1)}>−</button>
            <span class="tabular">{t("time.days", { n: srs.steps[i] })}</span>
            <button class="btn btn-sm btn-icon" aria-label="+" disabled={srs.steps[i] >= Math.min(30, srs.max)} onclick={() => setStep(i, srs.steps[i] + 1)}>+</button>
          </div>
        </div>
      {/each}
      <div class="srow">
        <div class="st"><strong>{t("se.srs.max")}</strong><span class="hint">{t("se.srs.maxHint")}</span></div>
        <div class="seg">{#each MAX_CHOICES as m (m)}<button class:on={srs.max === m} onclick={() => saveSrs({ steps: srs.steps, max: m })}>{t("time.days", { n: m })}</button>{/each}</div>
      </div>
    {/if}
    <div class="srow path">
      <div class="st"><strong>{t("se.srs.example")}</strong><span class="hint">{t("se.srs.exampleHint")}</span></div>
      <div class="chain tabular">
        {#each path as d, i (i)}{#if i}<span class="arr">→</span>{/if}<span class="chip">{t("time.days", { n: d })}</span>{/each}
      </div>
    </div>
  </div>
</div>

<div class="sgroup">
  <h3>{t("nav.words")}</h3>
  <div class="sbox">
    <div class="srow">
      <div class="st"><strong>{t("se.density")}</strong></div>
      <div class="seg">
        <button class:on={(app.prefs.listDensity ?? "compact") === "compact"} onclick={() => setPrefs({ listDensity: "compact" })}>{t("se.density.compact")}</button>
        <button class:on={app.prefs.listDensity === "comfortable"} onclick={() => setPrefs({ listDensity: "comfortable" })}>{t("se.density.comfortable")}</button>
      </div>
    </div>
  </div>
</div>

<style>
  .stepper { display: inline-flex; align-items: center; gap: 8px; }
  .stepper span { min-width: 44px; text-align: center; font-weight: 600; }
  .chain { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 4px; max-width: 360px; }
  .chip { padding: 2px 7px; border-radius: 999px; background: var(--bg-hover); font-size: 12px; font-weight: 600; }
  .arr { color: var(--text-tertiary); font-size: 11px; }
</style>
