<script lang="ts">
  import { onMount } from "svelte";
  import { LoaderCircle, DatabaseZap, CloudOff, KeyRound } from "@lucide/svelte";
  import App from "../App.svelte";
  import Login from "./Login.svelte";
  import PhoneBar from "./PhoneBar.svelte";
  import { app, reloadPrefs, reloadStats, reloadWords } from "../lib/store.svelte";
  import { i18n, detectLang, t, type Lang } from "../lib/i18n/index.svelte";
  import { changeCount } from "./backend";
  import { session, setOnData, start, syncNow } from "./session.svelte";

  /** "go on without waiting" on the very first visit */
  let skipped = $state(false);
  const first = $derived(session.phase === "ready" && !session.at && !skipped && !session.waiting);

  // something arrived from another device (or another tab): show it
  let timer: ReturnType<typeof setTimeout> | undefined;
  async function refresh() {
    if (!app.ready) return;
    for (let i = 0; i < 5; i++) {
      const before = changeCount();
      await Promise.all([reloadWords(), reloadStats(), reloadPrefs()]).catch(() => {});
      if (changeCount() === before) return;
    }
  }
  setOnData(() => {
    clearTimeout(timer);
    timer = setTimeout(refresh, 80);
  });

  onMount(() => {
    try {
      i18n.lang = (JSON.parse(localStorage.getItem("ws-prefs") ?? "{}").lang as Lang) || (localStorage.getItem("appDil") as Lang) || detectLang();
    } catch { /* the browser's language then */ }
    start().catch(() => (session.phase = "login"));
  });
</script>

{#if session.phase === "ready" && !first}
  <div class="web-root"><App /><PhoneBar /></div>
{:else if session.phase === "login"}
  <Login />
{:else}
  <div class="web-screen">
    {#if session.phase === "setup" || session.phase === "update"}
      <div class="box card">
        <div class="ic">{#if session.phase === "setup"}<KeyRound />{:else}<DatabaseZap />{/if}</div>
        <h1>{t(`web.${session.phase}.title`)}</h1>
        <p>{t(`web.${session.phase}.text`)}</p>
        {#if session.phase === "update"}<button class="btn btn-primary btn-lg" onclick={() => location.reload()}>{t("common.retry")}</button>{/if}
      </div>
    {:else if first && (session.sync === "offline" || session.sync === "error")}
      <div class="box card">
        <div class="ic"><CloudOff /></div>
        <h1>{t("web.first.fail")}</h1>
        <p>{session.sync === "offline" ? t("web.first.failText") : session.error}</p>
        <div class="row">
          <button class="btn btn-primary btn-lg" onclick={() => syncNow()}>{t("common.retry")}</button>
          <button class="btn btn-lg" onclick={() => (skipped = true)}>{t("web.first.skip")}</button>
        </div>
      </div>
    {:else}
      <img src="/logo.svg" alt="" width="72" height="72" />
      <p class="wait"><LoaderCircle class="spin" />{first ? t("web.first.loading") : "WortSchatz"}</p>
    {/if}
  </div>
{/if}

<style>
  .web-root { height: 100%; display: flex; flex-direction: column; }
  .web-root > :global(.app-shell) { flex: 1; height: auto; min-height: 0; }
  .web-screen { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px; padding: 24px; overflow-y: auto; }
  .wait { display: inline-flex; align-items: center; gap: 8px; color: var(--text-secondary); }
  .wait :global(svg) { width: 16px; height: 16px; }
  .box { max-width: 460px; padding: 28px; display: flex; flex-direction: column; align-items: center; gap: 12px; text-align: center; }
  .box h1 { font-size: 19px; }
  .box p { color: var(--text-secondary); line-height: 1.55; white-space: pre-line; }
  .ic { width: 46px; height: 46px; border-radius: 12px; display: grid; place-items: center; background: var(--accent-soft); color: var(--accent-text); }
</style>
