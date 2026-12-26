<script lang="ts">
  import { Link, Unlink, RefreshCw, LoaderCircle, CircleAlert, TriangleAlert, Eye, EyeOff, ShieldCheck, Cloud, ArrowUp, ArrowDown, Merge, ExternalLink } from "@lucide/svelte";
  import { onMount } from "svelte";
  import { api } from "../../lib/api";
  import { confirmDialog, errText, toast, toastError } from "../../lib/store.svelte";
  import { t, fmtDateTime, fmtNum } from "../../lib/i18n/index.svelte";
  import { answerBrake, login, logout, look, refreshStatus, start, sync, syncNow } from "../../lib/sync.svelte";
  import type { Compared, Way } from "../../lib/sync-link";

  let code = $state(""), host = $state(""), email = $state(""), password = $state("");
  let show = $state(false), busy = $state(false), problem = $state("");
  let seen = $state.raw<Compared | null>(null), way = $state<Way>("up"), going = $state(false);
  // also when this page was left and opened again while it runs
  const working = $derived(going || (sync.phase === "choose" && sync.state === "busy"));

  const say = (e: unknown) => {
    const m = errText(e), k = "sy.err." + m, s = t(k);
    return s !== k ? s : m.replace(/^SERVER:/, "") || t("sy.err.server");
  };

  onMount(() => void refreshStatus().catch(toastError));
  $effect(() => { if (sync.phase === "choose" && !seen && !problem && !working) void compare(); });

  let asked = 0;
  async function check() {
    const n = ++asked;
    host = "";
    problem = "";
    if (!code.trim()) return;
    try {
      const h = await api.syncCode(code);
      if (n === asked) host = h;
    } catch (e) {
      if (n === asked) problem = say(e);
    }
  }
  async function connect(e: Event) {
    e.preventDefault();
    if (busy || !email.trim() || !password) return;
    busy = true;
    problem = "";
    try {
      await login(sync.phase === "login" ? null : code, email, password);
      code = host = password = "";
      show = false;
    } catch (x) {
      problem = say(x);
    }
    busy = false;
  }
  async function compare() {
    if (busy) return;
    busy = true;
    problem = "";
    try {
      seen = await look();
      // an empty side is never the suggestion that wipes the other one
      way = seen.app.words ? "up" : "down";
    } catch (e) {
      problem = say(e);
      await refreshStatus().catch(() => {});
    }
    busy = false;
  }
  async function go() {
    if (!seen || working) return;
    const text = way === "up" ? t("sy.goUp", { n: fmtNum(seen.app.words) }) : way === "down" ? t("sy.goDown", { n: fmtNum(seen.web.words) }) : t("sy.goMerge");
    const loses = way === "up" ? seen.web.words > 0 : way === "down" && seen.app.words > 0;
    if (!(await confirmDialog({ title: t(`sy.${way}.t`), text, ok: t("sy.go"), danger: loses }))) return;
    going = true;
    const ok = await start(way);
    going = false;
    if (ok) { seen = null; toast(t("sy.done")); }
    else problem = sync.state === "offline" ? t("sy.err.OFFLINE") : sync.state === "update" ? t("sy.err.NEEDS_UPDATE") : sync.error;
  }
  async function off() {
    const text = (sync.waiting && sync.phase !== "choose" ? t("sy.offUnsent", { n: sync.waiting }) + "\n\n" : "") + t("sy.offText");
    if (!(await confirmDialog({ title: t("sy.off"), text, ok: t("sy.off"), danger: sync.waiting > 0 && sync.phase !== "choose" }))) return;
    try {
      await logout();
      seen = null;
      problem = "";
    } catch (e) {
      toastError(e);
    }
  }
  async function brake(del: boolean) {
    const n = sync.brake;
    if (!(await confirmDialog({ title: t(del ? "sy.brake.del" : "sy.brake.keep"), text: del ? t("sy.brake.t", { n: fmtNum(n) }) : t("sy.brake.keepText"), ok: t(del ? "sy.brake.del" : "sy.brake.keep"), danger: del }))) return;
    await answerBrake(del);
  }
  const WAYS = [{ id: "up", icon: ArrowUp }, { id: "down", icon: ArrowDown }, { id: "merge", icon: Merge }] as const;
  const wayText = (w: Way, c: Compared) => (w === "up" ? t("sy.up.b", { n: fmtNum(c.web.words) }) : w === "down" ? t("sy.down.b", { n: fmtNum(c.app.words) }) : t("sy.merge.b"));
</script>

{#snippet alert(text: string)}<div class="alert bad" role="alert"><CircleAlert /><span class="selectable">{text}</span></div>{/snippet}

{#if sync.phase === "off" || sync.phase === "login"}
  <div class="sgroup">
    <div class="sbox">
      <form class="srow col form" onsubmit={connect}>
        <div class="head"><Cloud /><div><strong>{t(sync.phase === "off" ? "sy.intro.t" : "sy.again.t")}</strong><span class="hint">{t(sync.phase === "off" ? "sy.intro.b" : "sy.again.b")}</span>
          {#if sync.phase === "off"}<button type="button" class="more" onclick={() => api.openUrl("https://github.com/KamilAhmedov/WortSchatz").catch(toastError)}>{t("sy.more")}<ExternalLink /></button>{/if}</div></div>
        {#if sync.phase === "off"}
          <div class="field">
            <label for="sy-code">{t("sy.code")}</label>
            <input id="sy-code" class="input mono" bind:value={code} oninput={check} placeholder="WS1-…" autocomplete="off" spellcheck="false" />
            <span class="hint">{t("sy.codeHint")}</span>
          </div>
        {/if}
        {#if sync.phase === "login" || host}
          <div class="alert info"><ShieldCheck /><span>{t("sy.host")} <strong class="selectable">{host || sync.host}</strong><br />{t("sy.hostHint")}</span></div>
          <div class="two">
            <div class="field"><label for="sy-mail">{t("sy.email")}</label><input id="sy-mail" class="input" type="email" bind:value={email} placeholder={sync.phase === "login" ? sync.email : ""} autocomplete="off" spellcheck="false" /></div>
            <div class="field"><label for="sy-pw">{t("sy.password")}</label>
              <div class="pw"><input id="sy-pw" class="input" type={show ? "text" : "password"} bind:value={password} autocomplete="off" /><button type="button" class="icon-btn" aria-label={t("sy.password")} onclick={() => (show = !show)}>{#if show}<EyeOff />{:else}<Eye />{/if}</button></div>
            </div>
          </div>
        {/if}
        {#if problem}{@render alert(problem)}{/if}
        {#if sync.phase === "login" || host}
          <div class="end"><span class="hint">{t("sy.passwordHint")}</span>
            {#if sync.phase === "login"}<button type="button" class="btn" onclick={off}><Unlink />{t("sy.off")}</button>{/if}
            <button class="btn btn-primary" disabled={busy || !email.trim() || !password}>{#if busy}<LoaderCircle class="spin" />{:else}<Link />{/if}{t("sy.connect")}</button></div>
        {/if}
      </form>
    </div>
  </div>
{:else if sync.phase === "choose" || working}
  <div class="sgroup">
    <div class="sbox">
      <div class="srow"><div class="st"><strong>{sync.email}</strong><span class="hint">{sync.host}</span></div><button class="btn" onclick={off} disabled={working}><Unlink />{t("sy.off")}</button></div>
      <div class="srow col form">
        <div><strong>{t("sy.way.t")}</strong><span class="hint block">{t("sy.way.b")}</span></div>
        {#if seen}
          <table class="tabular">
            <thead><tr><th></th><th>{t("sy.app")}</th><th>{t("sy.web")}</th></tr></thead>
            <tbody>
              {#each ["words", "only", "reviews", "days"] as const as k (k)}<tr><td>{t(`sy.${k}`)}</td><td>{fmtNum(seen.app[k])}</td><td>{fmtNum(seen.web[k])}</td></tr>{/each}
            </tbody>
          </table>
          <div class="ways" role="radiogroup" aria-label={t("sy.way.t")}>
            {#each WAYS as w (w.id)}
              {@const Icon = w.icon}
              <button role="radio" aria-checked={way === w.id} class:on={way === w.id} disabled={working} onclick={() => (way = w.id)}><Icon /><span><strong>{t(`sy.${w.id}.t`)}</strong><span class="hint">{wayText(w.id, seen)}</span></span></button>
            {/each}
          </div>
        {:else if busy}
          <div class="wait"><LoaderCircle class="spin" />{t("sy.loading")}</div>
        {/if}
        {#if problem && !working}{@render alert(problem)}{/if}
        <div class="end">
          {#if working}<span class="wait"><LoaderCircle class="spin" />{t("sy.working")}</span>
          {:else if seen}<button class="btn btn-primary" onclick={go}>{t("sy.go")}</button>
          {:else if !busy}<button class="btn" onclick={compare}><RefreshCw />{t("common.retry")}</button>{/if}
        </div>
      </div>
    </div>
  </div>
{:else}
  {#if sync.state === "brake"}
    <div class="sgroup"><div class="sbox"><div class="srow col form">
      <div class="alert warn"><TriangleAlert /><span><strong>{t("sy.brake.t", { n: fmtNum(sync.brake) })}</strong><br />{t("sy.brake.b")}</span></div>
      <div class="end"><button class="btn" onclick={() => brake(true)}>{t("sy.brake.del")}</button><button class="btn btn-primary" onclick={() => brake(false)}>{t("sy.brake.keep")}</button></div>
    </div></div></div>
  {/if}
  <div class="sgroup">
    <h3>{t("sy.on")}</h3>
    <div class="sbox">
      <div class="srow"><div class="st"><strong>{sync.email}</strong><span class="hint">{sync.host}</span></div><button class="btn" onclick={off}><Unlink />{t("sy.off")}</button></div>
      <div class="srow">
        <div class="st">
          <strong>{sync.state === "busy" ? t("sy.st.busy") : sync.state === "offline" ? t("sy.st.offline") : sync.waiting ? t("sy.st.waiting", { n: sync.waiting }) : sync.confirmed ? t("sy.st.ok") : t("sy.st.paused")}</strong>
          <span class="hint">{t("sy.auto")}{#if sync.at}{" "}{t("sy.last", { d: fmtDateTime(sync.at) })}{/if}</span>
        </div>
        <button class="btn" onclick={() => syncNow()} disabled={sync.state === "busy" || sync.state === "brake"}><RefreshCw class={sync.state === "busy" ? "spin" : ""} />{t("sy.now")}</button>
      </div>
      {#if sync.state === "error" || sync.state === "update"}<div class="srow">{@render alert(sync.state === "update" ? t("sy.err.NEEDS_UPDATE") : sync.error)}</div>{/if}
      {#if sync.rejected}<div class="srow"><div class="alert warn"><TriangleAlert /><span>{t("sy.rejected", { n: sync.rejected })}</span></div></div>{/if}
    </div>
  </div>
  <p class="hint">{t("sy.not")}</p>
{/if}

<style>
  .form { gap: 14px !important; }
  .head { display: flex; gap: 12px; }
  .head > :global(svg) { width: 22px; height: 22px; flex-shrink: 0; margin-top: 1px; color: var(--accent-text); }
  .head strong, .form > div > strong { font-size: 14px; font-weight: 600; }
  .head .hint, .block { display: block; margin-top: 3px; line-height: 1.5; }
  .more { display: inline-flex; align-items: center; gap: 5px; margin-top: 6px; padding: 0; border: none; background: none; color: var(--accent-text); font-size: 13px; cursor: pointer; }
  .more :global(svg) { width: 13px; height: 13px; }
  .mono { font-family: var(--font-mono); font-size: 12.5px; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .pw { position: relative; }
  .pw .input { width: 100%; padding-right: 38px; }
  .pw .icon-btn { position: absolute; right: 3px; top: 50%; transform: translateY(-50%); }
  .end { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
  .end .hint { margin-right: auto; }
  .srow > .alert { flex: 1; }
  table { border-collapse: collapse; font-size: 13.5px; }
  th { font-size: 12px; font-weight: 600; color: var(--text-muted); }
  th, td { padding: 6px 10px; text-align: right; border-bottom: 1px solid var(--border); }
  th:first-child, td:first-child { text-align: left; padding-left: 0; color: var(--text-secondary); }
  .ways { display: grid; gap: 8px; }
  .ways button { display: flex; gap: 11px; padding: 11px 13px; border: 1px solid var(--border); border-radius: 9px; background: none; color: inherit; text-align: left; font-size: 14px; }
  .ways button:hover { background: var(--bg-hover); }
  .ways button.on { border-color: var(--accent); background: var(--accent-soft); }
  .ways button :global(svg) { width: 17px; height: 17px; flex-shrink: 0; margin-top: 2px; color: var(--text-muted); }
  .ways button.on :global(svg) { color: var(--accent-text); }
  .ways strong { display: block; font-weight: 600; }
  .ways .hint { display: block; margin-top: 2px; }
  .wait { display: inline-flex; align-items: center; gap: 8px; color: var(--text-secondary); font-size: 13.5px; }
  .wait :global(svg) { width: 16px; height: 16px; }
</style>
