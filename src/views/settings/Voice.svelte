<script lang="ts">
  import { Play, Square, TriangleAlert } from "@lucide/svelte";
  import { onMount } from "svelte";
  import Select from "../../components/Select.svelte";
  import { app, setPrefs } from "../../lib/store.svelte";
  import { t } from "../../lib/i18n/index.svelte";
  import { speak, stop, voicesReady } from "../../lib/speech";

  let voices = $state<SpeechSynthesisVoice[]>([]);
  let playing = $state(false);
  const source = $derived(app.prefs.voice ?? "auto");
  const rate = $derived(Number(app.prefs.speechRate) || 0.95);
  const hasEleven = $derived(app.keys.some((k) => k.service === "elevenlabs" && k.set));

  onMount(() => {
    voicesReady().then((v) => (voices = v));
    return () => stop();
  });

  function test() {
    if (playing) {
      stop();
      playing = false;
      return;
    }
    playing = true;
    speak(t("se.v.sample"), { onEnd: () => (playing = false) });
  }
</script>

<div class="sgroup">
  <h3>{t("se.v.source")}</h3>
  <div class="sbox">
    {#each [["auto", "se.v.auto"], ["elevenlabs", "se.v.eleven"], ["system", "se.v.system"]] as [id, key] (id)}
      <label class="srow radio">
        <input type="radio" name="vs" checked={source === id} onchange={() => setPrefs({ voice: id as "auto" | "elevenlabs" | "system" })} />
        <span class="st"><strong>{t(key)}</strong>
          {#if id !== "system" && !hasEleven}<span class="hint">{t("se.ai.noKeyFor", { p: "ElevenLabs" })}</span>{/if}
        </span>
      </label>
    {/each}
  </div>
</div>

<div class="sgroup">
  <h3>{t("se.v.systemVoice")}</h3>
  <div class="sbox">
    {#if voices.length}
      <div class="srow">
        <div class="st"><strong>{t("se.v.systemVoice")}</strong><span class="hint">{t("se.v.voices", { n: voices.length })}</span></div>
        <div class="vsel"><Select value={app.prefs.systemVoice ?? ""} minWidth={260} onchange={(v) => setPrefs({ systemVoice: v })}
          options={[{ value: "", label: voices[0].name }, ...voices.slice(1).map((v) => ({ value: v.voiceURI, label: v.name }))]} /></div>
      </div>
    {:else}
      <div class="srow">
        <div class="alert warn grow"><TriangleAlert /><div><strong>{t("se.v.noGerman")}</strong><p class="hint">{t("se.v.howTo")}</p></div></div>
      </div>
    {/if}
    <div class="srow">
      <div class="st"><strong>{t("se.v.rate")}</strong><span class="hint tabular">{rate.toFixed(2)}×</span></div>
      <input type="range" min="0.6" max="1.3" step="0.05" value={rate} style="--p:{((rate - 0.6) / 0.7) * 100}%" oninput={(e) => setPrefs({ speechRate: Number(e.currentTarget.value) })} />
    </div>
    <div class="srow">
      <div class="st"><strong>{t("se.v.test")}</strong><span class="hint">„{t("se.v.sample")}"</span></div>
      <button class="btn" class:btn-soft={playing} onclick={test}>{#if playing}<Square />{:else}<Play />{/if}{t("se.v.test")}</button>
    </div>
  </div>
</div>

<style>
  .radio { cursor: default; }
  .radio input { accent-color: var(--accent); width: 16px; height: 16px; }
  input[type="range"] { width: 220px; }
  .alert p { margin-top: 3px; }
</style>
