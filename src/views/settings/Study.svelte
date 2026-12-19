<script lang="ts">
  import { app, setPrefs } from "../../lib/store.svelte";
  import { t } from "../../lib/i18n/index.svelte";
  const GOALS = [10, 20, 30, 50, 80, 120];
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
