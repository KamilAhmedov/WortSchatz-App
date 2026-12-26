<script lang="ts">
  import { Eye, EyeOff, LoaderCircle, CircleAlert, LogIn } from "@lucide/svelte";
  import { t, i18n, LANGS, type Lang } from "../lib/i18n/index.svelte";
  import { signIn, type LoginProblem } from "./session.svelte";

  let email = $state("");
  let password = $state("");
  let show = $state(false);
  let busy = $state(false);
  let problem = $state<LoginProblem | null>(null);

  async function go(e?: Event) {
    e?.preventDefault();
    if (busy || !email.trim() || !password) return;
    busy = true;
    problem = await signIn(email, password);
    if (!problem) password = "";
    busy = false;
  }
  function lang(l: Lang) {
    i18n.lang = l;
    try { localStorage.setItem("ws-prefs", JSON.stringify({ ...JSON.parse(localStorage.getItem("ws-prefs") ?? "{}"), lang: l })); } catch { /* only for this visit then */ }
  }
</script>

<div class="login">
  <form class="box" onsubmit={go}>
    <img src="/logo.svg" alt="" width="68" height="68" />
    <h1>WortSchatz</h1>
    <p class="sub">{t("web.login.sub")}</p>
    {#if problem}<div class="alert bad" role="alert"><CircleAlert /><span>{t(`web.login.${problem}`)}</span></div>{/if}
    <div class="field">
      <label for="em">{t("web.login.email")}</label>
      <input id="em" class="input" type="email" name="email" autocomplete="username" autocapitalize="none" spellcheck="false" bind:value={email} required />
    </div>
    <div class="field">
      <label for="pw">{t("web.login.password")}</label>
      <div class="pw">
        <input id="pw" class="input" type={show ? "text" : "password"} name="password" autocomplete="current-password" bind:value={password} required />
        <button type="button" class="icon-btn" aria-label={t("web.login.show")} onclick={() => (show = !show)}>{#if show}<EyeOff />{:else}<Eye />{/if}</button>
      </div>
    </div>
    <button class="btn btn-primary go" disabled={busy}>{#if busy}<LoaderCircle class="spin" />{:else}<LogIn />{/if}{t("web.login.go")}</button>
    {#if __WS_FAKE__}
      <button type="button" class="btn go" disabled={busy} onclick={() => { email = "deneme@example.test"; password = "deneme"; go(); }}>{t("web.login.demo")}</button>
    {/if}
    <div class="langs">{#each LANGS as l (l.id)}<button type="button" class:on={i18n.lang === l.id} onclick={() => lang(l.id)}>{l.flag}</button>{/each}</div>
  </form>
</div>

<style>
  .login { height: 100%; overflow-y: auto; display: grid; place-items: center; padding: max(20px, env(safe-area-inset-top)) 20px max(20px, env(safe-area-inset-bottom)); }
  .box { width: min(360px, 100%); display: flex; flex-direction: column; gap: 14px; }
  .box > img { align-self: center; border-radius: 16px; }
  h1 { text-align: center; font-size: 24px; font-weight: 700; margin-top: -4px; }
  .sub { text-align: center; color: var(--text-secondary); margin-top: -10px; }
  .box .input { height: 44px; font-size: 16px; padding: 0 12px; }
  .pw { position: relative; }
  .pw .input { padding-right: 46px; }
  .pw .icon-btn { position: absolute; right: 2px; top: 2px; width: 40px; height: 40px; }
  .go { height: 44px; font-size: 15px; }
  .langs { display: flex; justify-content: center; gap: 4px; margin-top: 4px; }
  .langs button { min-width: 44px; height: 36px; border: none; border-radius: 8px; background: none; color: var(--text-muted); font-size: 12.5px; font-weight: 600; }
  .langs button.on { background: var(--bg-active); color: var(--text-primary); }
</style>
