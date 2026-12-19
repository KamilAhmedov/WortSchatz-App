<script lang="ts">
  import { Moon, Sun, Monitor, Check } from "@lucide/svelte";
  import { app, setPrefs } from "../../lib/store.svelte";
  import { t, i18n, LANGS, type Lang } from "../../lib/i18n/index.svelte";
  import { MEANING_LANGS, meaningLang } from "../../lib/prompts";

  const theme = $derived(app.prefs.theme ?? "dark");
  const scale = $derived(Number(app.prefs.fontScale) || 1);
</script>

<div class="sgroup">
  <h3>{t("se.lang")}</h3>
  <div class="sbox">
    <div class="srow col">
      <div class="langs">
        {#each LANGS as l (l.id)}
          <button class="lang" class:on={i18n.lang === l.id} onclick={() => setPrefs({ lang: l.id as Lang })}>
            <span class="flag">{l.flag}</span>{l.name}{#if i18n.lang === l.id}<Check />{/if}
          </button>
        {/each}
      </div>
      <span class="hint">{t("se.langHint")}</span>
    </div>
    <div class="srow">
      <div class="st"><strong>{t("se.meaningLang")}</strong><span class="hint">{t("se.meaningLangHint")}</span></div>
      <div class="seg">
        {#each MEANING_LANGS as l (l.id)}
          <button class:on={meaningLang(app.prefs.meaningLang, i18n.lang) === l.id} onclick={() => setPrefs({ meaningLang: l.id })}>{l.name}</button>
        {/each}
      </div>
    </div>
  </div>
</div>

<div class="sgroup">
  <h3>{t("se.theme")}</h3>
  <div class="sbox">
    <div class="srow">
      <div class="themes">
        <button class="th dark" class:on={theme === "dark"} onclick={() => setPrefs({ theme: "dark" })}><span class="pv"><i></i><i></i><i></i></span><span><Moon />{t("se.theme.dark")}</span></button>
        <button class="th light" class:on={theme === "light"} onclick={() => setPrefs({ theme: "light" })}><span class="pv"><i></i><i></i><i></i></span><span><Sun />{t("se.theme.light")}</span></button>
        <button class="th sys" class:on={theme === "system"} onclick={() => setPrefs({ theme: "system" })}><span class="pv"><i></i><i></i><i></i></span><span><Monitor />{t("se.theme.system")}</span></button>
      </div>
    </div>
    <div class="srow">
      <div class="st"><strong>{t("se.font")}</strong></div>
      <div class="seg">
        <button class:on={scale < 1} onclick={() => setPrefs({ fontScale: 0.92 })}>{t("se.font.s")}</button>
        <button class:on={scale === 1} onclick={() => setPrefs({ fontScale: 1 })}>{t("se.font.m")}</button>
        <button class:on={scale > 1} onclick={() => setPrefs({ fontScale: 1.1 })}>{t("se.font.l")}</button>
      </div>
    </div>
    <div class="srow">
      <div class="st"><strong>{t("se.motion")}</strong><span class="hint">{t("se.motionHint")}</span></div>
      <label class="switch"><input type="checkbox" checked={!!app.prefs.reducedMotion} onchange={(e) => setPrefs({ reducedMotion: e.currentTarget.checked })} /><span class="track"></span></label>
    </div>
  </div>
</div>

<style>
  .langs { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }
  .lang { display: flex; align-items: center; gap: 9px; height: 38px; padding: 0 11px; border-radius: 9px; border: 1px solid var(--border-strong); background: var(--btn-grad); cursor: default; font-weight: 500; font-size: 12.5px; transition: all 0.15s var(--ease); }
  .lang :global(svg) { width: 14px; height: 14px; margin-left: auto; color: var(--accent-text); }
  .lang:hover { border-color: var(--accent); }
  .lang.on { border-color: var(--accent); background: var(--accent-soft); }
  .flag { font-size: 10px; font-weight: 700; width: 24px; height: 17px; border-radius: 4px; display: grid; place-items: center; background: var(--bg-hover); color: var(--text-secondary); }
  .themes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; width: 100%; }
  .th { display: flex; flex-direction: column; gap: 8px; padding: 8px; border-radius: 11px; border: 1px solid var(--border-strong); background: none; cursor: default; transition: all 0.15s var(--ease); }
  .th > span:last-child { display: flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 500; padding: 0 2px 2px; }
  .th :global(svg) { width: 14px; height: 14px; }
  .th:hover { border-color: var(--accent); }
  .th.on { border-color: var(--accent); }
  .pv { height: 64px; border-radius: 7px; display: grid; grid-template-columns: 28% 1fr; grid-template-rows: 14px 1fr; gap: 4px; padding: 5px; }
  .pv i { border-radius: 3px; }
  .pv i:nth-child(1) { grid-column: 1 / -1; }
  .dark .pv { background: #191919; } .dark .pv i { background: #2c2c2c; } .dark .pv i:nth-child(3) { background: #232323; }
  .light .pv { background: #f3f4f7; } .light .pv i { background: #dfe2ea; } .light .pv i:nth-child(3) { background: #fff; }
  .sys .pv { background: linear-gradient(135deg, #191919 50%, #f3f4f7 50%); } .sys .pv i { background: rgba(128, 128, 128, 0.35); }
</style>
