<script lang="ts">
  import { ShieldCheck, Keyboard, ExternalLink } from "@lucide/svelte";
  import { api, inTauri } from "../../lib/api";
  import { t } from "../../lib/i18n/index.svelte";
  import { platform } from "../../lib/platform";

  const SHORTCUTS: [string, string][] = [
    ["Ctrl K", "sc.palette"], ["Ctrl N", "sc.add"], ["Ctrl 1–6", "sc.nav"], ["Ctrl J", "sc.assistant"],
    ["Ctrl B", "sc.sidebar"], ["Ctrl ,", "sc.settings"], ["Ctrl Shift L", "sc.theme"], ["Space · 1–4", "sc.review"],
  ];
  const open = (u: string) => (inTauri ? api.openUrl(u) : void window.open(u, "_blank", "noopener"));
</script>

<div class="hero card">
  <img src="/logo.svg" alt="" width="64" height="64" />
  <div>
    <h2>WortSchatz</h2>
    <span class="badge info">{t("se.a.version", { v: __WS_VERSION__ })}</span>
    <p>{t("se.a.text")}</p>
  </div>
</div>

<div class="sgroup">
  <h3><ShieldCheck />{t("se.a.privacy")}</h3>
  <div class="sbox"><div class="srow"><p class="secondary txt">{t("se.a.privacyText")}</p></div></div>
</div>

<div class="sgroup">
  <h3><Keyboard />{t("se.a.shortcuts")}</h3>
  <div class="sbox">
    {#each SHORTCUTS as [k, l] (k)}
      <div class="srow sc"><span class="st">{t(l)}</span><span class="kbd">{k}</span></div>
    {/each}
  </div>
</div>

<button class="btn" onclick={() => open(platform.web ? "https://github.com/KamilAhmedov/WortSchatz" : "https://github.com/KamilAhmedov/WortSchatz-App")}><ExternalLink />{t("se.a.github")}</button>

<style>
  .hero { display: flex; gap: 18px; align-items: flex-start; padding: 20px; margin-bottom: 22px; }
  .hero img { border-radius: 14px; }
  .hero h2 { font-family: var(--font-display); font-size: 20px; font-weight: 700; display: inline; margin-right: 8px; }
  .hero p { margin-top: 8px; color: var(--text-secondary); line-height: 1.55; font-size: 12.8px; }
  h3 { display: flex; align-items: center; gap: 6px; }
  h3 :global(svg) { width: 13px; height: 13px; }
  .txt { font-size: 12.8px; line-height: 1.6; }
  .sc { padding: 9px 16px !important; font-size: 12.8px; }
</style>
