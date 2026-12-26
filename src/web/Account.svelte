<script lang="ts">
  import { onMount } from "svelte";
  import { CircleUser, LogOut, MonitorSmartphone, Copy, Check, RefreshCw, Smartphone, Download, Share, SquarePlus, CloudAlert } from "@lucide/svelte";
  import { confirmDialog, toast, toastError } from "../lib/store.svelte";
  import { t, fmtDateTime, fmtNum } from "../lib/i18n/index.svelte";
  import { forgetKeys } from "./backend";
  import { connectionCode, flush, session, signOut, signOutOthers, syncNow } from "./session.svelte";
  import { install, installed, isIos } from "./platform-setup";

  let copied = $state(false);
  let canInstall = $state(install.ready);
  let leaving = $state(false);
  const here = installed();
  const code = connectionCode();

  onMount(() => install.onChange(() => (canInstall = install.ready)));

  function copy() {
    navigator.clipboard.writeText(code).then(() => {
      copied = true;
      setTimeout(() => (copied = false), 1800);
    }, toastError);
  }
  async function leave() {
    leaving = true;
    // what is not on the server yet would be lost with this browser's copy
    await flush().catch(() => {});
    leaving = false;
    const n = session.waiting;
    const ok = await confirmDialog({ title: t("web.acc.out"), text: n ? t("web.acc.outUnsent", { n: fmtNum(n) }) : t("web.acc.outText"), ok: t("web.acc.out"), danger: n > 0 });
    if (!ok) return;
    forgetKeys();
    await signOut();
  }
  async function others() {
    if (!(await confirmDialog({ title: t("web.acc.others"), text: t("web.acc.othersText"), ok: t("web.acc.others") }))) return;
    leaving = true;
    const ok = await signOutOthers();
    leaving = false;
    toast(t(ok ? "web.acc.othersDone" : "web.d.offline"), ok ? "ok" : "warn");
  }
  async function now() {
    await syncNow();
    if (session.sync === "idle") toast(t("web.sync.ok"));
  }
</script>

<div class="sgroup">
  <h3>{t("web.acc.signedIn")}</h3>
  <div class="sbox">
    <div class="srow">
      <CircleUser class="big" />
      <div class="st"><strong class="mail selectable">{session.email}</strong><span class="hint">{session.at ? t("web.sync.last", { d: fmtDateTime(session.at) }) : ""}</span></div>
      <button class="btn" onclick={leave} disabled={leaving}><LogOut />{t("web.acc.out")}</button>
    </div>
    <div class="srow">
      <div class="st"><strong>{t("web.sync.title")}</strong><span class="hint">{session.waiting ? t("web.sync.waiting", { n: fmtNum(session.waiting) }) : t("web.sync.text")}</span></div>
      <button class="btn" onclick={now} disabled={session.sync === "busy"}><RefreshCw class={session.sync === "busy" ? "spin" : ""} />{t("web.sync.now")}</button>
    </div>
    <div class="srow">
      <div class="st"><strong>{t("web.acc.others")}</strong><span class="hint">{t("web.acc.othersText")}</span></div>
      <button class="btn" onclick={others} disabled={leaving}><MonitorSmartphone />{t("web.acc.othersGo")}</button>
    </div>
    {#if session.sync === "error"}<div class="srow"><div class="alert bad"><CloudAlert /><span>{session.error}</span></div></div>{/if}
    {#if session.rejected}<div class="srow"><div class="alert warn"><CloudAlert /><span>{t("web.sync.rejected", { n: fmtNum(session.rejected) })}</span></div></div>{/if}
    {#if session.volatile}<div class="srow"><div class="alert warn"><CloudAlert /><span>{t("web.acc.volatile")}</span></div></div>{/if}
  </div>
</div>

{#if !here}
  <div class="sgroup">
    <h3>{t("web.ins.title")}</h3>
    <div class="sbox">
      <div class="srow">
        <Smartphone class="big" />
        <div class="st">
          <strong>{t("web.ins.head")}</strong>
          <span class="hint">{#if isIos}{t("web.ins.ios")}{:else if canInstall}{t("web.ins.text")}{:else}{t("web.ins.other")}{/if}</span>
        </div>
        {#if isIos}<span class="icons"><Share /><SquarePlus /></span>{:else if canInstall}<button class="btn btn-primary" onclick={() => install.ask()}><Download />{t("web.ins.go")}</button>{/if}
      </div>
    </div>
  </div>
{/if}

<div class="sgroup">
  <h3>{t("web.pc.title")}</h3>
  <div class="sbox">
    <div class="srow col">
      <span class="hint">{t("web.pc.text")}</span>
      <div class="code"><code class="selectable">{code}</code><button class="btn" onclick={copy}>{#if copied}<Check />{t("common.copied")}{:else}<Copy />{t("common.copy")}{/if}</button></div>
      <span class="hint">{t("web.pc.safe")}</span>
    </div>
  </div>
</div>

<style>
  .srow > :global(svg.big) { width: 26px; height: 26px; color: var(--text-muted); }
  .mail { overflow: hidden; text-overflow: ellipsis; }
  .code { display: flex; gap: 8px; align-items: center; margin: 10px 0; }
  .code code { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-mono); font-size: 12px; padding: 8px 10px; border-radius: 7px; background: var(--bg-input); color: var(--text-secondary); }
  .icons { display: inline-flex; gap: 8px; color: var(--accent-text); }
  .alert { flex: 1; }
</style>
