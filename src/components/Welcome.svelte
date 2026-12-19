<script lang="ts">
  import { Languages, Upload, Sparkles, ArrowRight, Moon, Sun, Check } from "@lucide/svelte";
  import Modal from "./Modal.svelte";
  import { app, effectiveTheme, openSettings, setPrefs } from "../lib/store.svelte";
  import { t, i18n, LANGS, type Lang } from "../lib/i18n/index.svelte";

  let step = $state(0);

  function finish(after?: () => void) {
    app.welcomeOpen = false;
    setPrefs({ welcomeDone: true, lang: i18n.lang });
    after?.();
  }
</script>

<Modal width={560} onclose={() => finish()}>
  <div class="wc">
    <div class="hero">
      <img src="/logo.svg" alt="" width="54" height="54" />
      <h1>{t("wc.title")}</h1>
      <p>{t("wc.text")}</p>
    </div>
    <div class="steps">
      {#each [0, 1, 2] as s (s)}<i class:on={step >= s}></i>{/each}
    </div>

    {#if step === 0}
      <div class="sec anim-up">
        <h3><Languages />{t("wc.s1")}</h3>
        <div class="langs">
          {#each LANGS as l (l.id)}
            <button class="lang" class:on={i18n.lang === l.id} onclick={() => setPrefs({ lang: l.id as Lang })}>
              <span class="flag">{l.flag}</span>{l.name}{#if i18n.lang === l.id}<Check />{/if}
            </button>
          {/each}
        </div>
        <div class="seg" style="margin-top:12px">
          <button class:on={effectiveTheme() === "dark"} onclick={() => setPrefs({ theme: "dark" })}><Moon />{t("se.theme.dark")}</button>
          <button class:on={effectiveTheme() === "light"} onclick={() => setPrefs({ theme: "light" })}><Sun />{t("se.theme.light")}</button>
        </div>
      </div>
    {:else if step === 1}
      <div class="sec anim-up">
        <h3><Upload />{t("wc.s2")}</h3>
        <p class="hint">{t("wc.s2text")}</p>
        <div class="row" style="margin-top:12px">
          <button class="btn btn-primary" onclick={() => finish(() => (app.importOpen = true))}><Upload />{t("wc.import")}</button>
          <button class="btn" onclick={() => (step = 2)}>{t("wc.fresh")}</button>
        </div>
      </div>
    {:else}
      <div class="sec anim-up">
        <h3><Sparkles />{t("wc.s3")}</h3>
        <p class="hint">{t("wc.s3text")}</p>
        <div class="row" style="margin-top:12px">
          <button class="btn btn-primary" onclick={() => finish(() => openSettings("ai"))}><Sparkles />{t("wc.addKey")}</button>
          <button class="btn" onclick={() => finish()}>{t("wc.later")}</button>
        </div>
      </div>
    {/if}
  </div>
  {#snippet footer()}
    {#if step > 0}<button class="btn btn-ghost" onclick={() => step--}>{t("common.back")}</button>{/if}
    <span class="grow"></span>
    {#if step < 2}
      <button class="btn btn-primary" onclick={() => step++}>{t("common.next")}<ArrowRight /></button>
    {:else}
      <button class="btn btn-primary" onclick={() => finish()}>{t("wc.start")}<ArrowRight /></button>
    {/if}
  {/snippet}
</Modal>

<style>
  .wc { display: flex; flex-direction: column; gap: 18px; }
  .hero { text-align: center; display: flex; flex-direction: column; align-items: center; gap: 8px; padding-top: 6px; }
  .hero img { border-radius: 14px; animation: popIn 0.4s var(--ease); }
  h1 { font-family: var(--font-display); font-size: 21px; font-weight: 700; letter-spacing: -0.02em; }
  .hero p { color: var(--text-secondary); max-width: 400px; font-size: 12.8px; line-height: 1.55; }
  .steps { display: flex; gap: 6px; justify-content: center; }
  .steps i { width: 28px; height: 4px; border-radius: 4px; background: var(--bg-hover); transition: background 0.3s; }
  .steps i.on { background: var(--accent); }
  .sec h3 { display: flex; align-items: center; gap: 8px; font-size: 13.5px; font-weight: 600; margin-bottom: 8px; }
  .sec h3 :global(svg) { width: 16px; height: 16px; color: var(--accent-text); }
  .langs { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .lang { display: flex; align-items: center; gap: 10px; height: 40px; padding: 0 12px; border-radius: 9px; border: 1px solid var(--border-strong); background: var(--btn-grad); cursor: default; font-weight: 500; transition: all 0.15s var(--ease); }
  .lang :global(svg) { width: 15px; height: 15px; margin-left: auto; color: var(--accent-text); }
  .lang:hover { border-color: var(--accent); }
  .lang.on { border-color: var(--accent); background: var(--accent-soft); }
  .flag { font-size: 10.5px; font-weight: 700; width: 26px; height: 18px; border-radius: 4px; display: grid; place-items: center; background: var(--bg-hover); color: var(--text-secondary); }
</style>
