<script lang="ts">
  import { KeyRound, Eye, EyeOff, Trash2, ExternalLink, LoaderCircle, CircleCheck, RefreshCw, Zap, Gauge, ChartNoAxesColumn } from "@lucide/svelte";
  import { onMount } from "svelte";
  import Select from "../../components/Select.svelte";
  import { app, reloadKeys, setPrefs, toast, toastError } from "../../lib/store.svelte";
  import { api, inTauri } from "../../lib/api";
  import { t, i18n, fmtNum } from "../../lib/i18n/index.svelte";
  import { DEFAULT_MODEL, PROVIDERS, TASKS, aiErrorText, checkLimits, keyFor, listModels, modelQuality, resetSeconds, taskChoice, testKey } from "../../lib/ai";
  import type { AiTask, KeyState, Provider } from "../../lib/types";

  type Svc = KeyState["service"];
  const SERVICES: { id: Svc; name: string; url: string }[] = [
    { id: "gemini", name: "Google Gemini", url: "https://aistudio.google.com/app/apikey" },
    { id: "groq", name: "Groq", url: "https://console.groq.com/keys" },
    { id: "elevenlabs", name: "ElevenLabs", url: "https://elevenlabs.io/app/settings/api-keys" },
  ];

  let drafts = $state<Record<string, string>>({});
  let shown = $state<Record<string, boolean>>({});
  let busy = $state<Record<string, "save" | "test" | "">>({});
  let ok = $state<Record<string, boolean>>({});
  let models = $state<Record<Provider, { list: { id: string; name: string }[]; live: boolean }>>({
    gemini: { list: [], live: false },
    groq: { list: [], live: false },
  });
  let loadingModels = $state(false);

  const keyState = (s: Svc) => app.keys.find((k) => k.service === s);
  const open = (u: string) => (inTauri ? api.openUrl(u) : void window.open(u, "_blank", "noopener"));

  async function save(s: Svc) {
    const v = (drafts[s] ?? "").trim();
    if (!v) return;
    busy[s] = "save";
    try {
      await testKey(s, v);
      await api.aiKeySet(s, v);
      await reloadKeys();
      drafts[s] = "";
      ok[s] = true;
      toast(t("se.ai.saved", { s: SERVICES.find((x) => x.id === s)!.name }), "ok");
      if (s !== "elevenlabs") loadModels(true);
    } catch (e) {
      toast(aiErrorText(e), "bad");
    } finally {
      busy[s] = "";
    }
  }

  async function test(s: Svc) {
    busy[s] = "test";
    try {
      await testKey(s);
      ok[s] = true;
      toast(t("se.ai.testOk"), "ok");
    } catch (e) {
      ok[s] = false;
      toast(aiErrorText(e), "bad");
    } finally {
      busy[s] = "";
    }
  }

  async function reveal(s: Svc) {
    if (shown[s]) {
      shown[s] = false;
      drafts[s] = "";
      return;
    }
    try {
      drafts[s] = await api.aiKeyReveal(s);
      shown[s] = true;
    } catch (e) {
      toastError(e);
    }
  }

  async function remove(s: Svc) {
    try {
      await api.aiKeySet(s, "");
      await reloadKeys();
      drafts[s] = "";
      shown[s] = false;
      ok[s] = false;
      toast(t("se.ai.removed", { s: SERVICES.find((x) => x.id === s)!.name }), "info");
    } catch (e) {
      toastError(e);
    }
  }

  async function loadModels(force = false) {
    loadingModels = true;
    for (const p of PROVIDERS) {
      const r = await listModels(p.id, force);
      models[p.id] = { list: r.models, live: r.live };
    }
    loadingModels = false;
  }
  onMount(() => loadModels());

  function setTask(task: AiTask, provider: Provider, model: string) {
    setPrefs({ aiTasks: { ...(app.prefs.aiTasks ?? {}), [task]: { provider, model } } });
  }
  /* ---- limits: Groq models the tasks use, with what Groq last reported */
  const groqModels = $derived([...new Set(TASKS.map(taskChoice).filter((c) => c.provider === "groq").map((c) => c.model || DEFAULT_MODEL.groq))]);
  let checking = $state("");
  async function check(model: string) {
    checking = model;
    try {
      await checkLimits(model);
    } catch (e) {
      toast(aiErrorText(e), "bad");
    } finally {
      checking = "";
    }
  }
  const clock = (ms: number) => new Date(ms).toLocaleTimeString(i18n.locale, { hour: "2-digit", minute: "2-digit" });
  function limitRows(model: string) {
    const e = app.aiLimits[`groq:${model}`];
    if (!e) return null;
    const L = e.limits;
    const row = (kind: "requests" | "tokens") => {
      const limit = Number(L[`x-ratelimit-limit-${kind}`]);
      const left = Number(L[`x-ratelimit-remaining-${kind}`]);
      if (!Number.isFinite(limit) || !limit) return null;
      const secs = resetSeconds(L[`x-ratelimit-reset-${kind}`]);
      return { limit, left: Number.isFinite(left) ? left : limit, reset: secs != null && secs > 0 ? clock(e.at + secs * 1000) : "" };
    };
    const meters = [{ label: "se.ai.lim.req", x: row("requests") }, { label: "se.ai.lim.tok", x: row("tokens") }]
      .filter((m): m is { label: string; x: { limit: number; left: number; reset: string } } => !!m.x);
    return { meters, at: clock(e.at) };
  }

  function modelsFor(p: Provider, current: string) {
    const l = models[p].list;
    return current && !l.some((m) => m.id === current) ? [{ id: current, name: current }, ...l] : l;
  }
</script>

<div class="sgroup">
  <h3>{t("se.ai.keys")}</h3>
  <p class="hint intro">{t("se.ai.keysHint")}</p>
  <div class="sbox">
    {#each SERVICES as s (s.id)}
      {@const st = keyState(s.id)}
      <div class="srow col key">
        <div class="kh">
          <div class="kn"><KeyRound /><strong>{s.name}</strong>
            {#if st?.set}<span class="badge ok">{#if ok[s.id]}<CircleCheck />{/if}{t("se.ai.set")}</span>{:else}<span class="badge">{t("se.ai.notSet")}</span>{/if}
          </div>
          <button class="btn btn-sm btn-ghost" onclick={() => open(s.url)}><ExternalLink />{t("se.ai.get")}</button>
        </div>
        <span class="hint">{t(`se.ai.${s.id}`)}</span>
        <div class="kr">
          <input class="input mono" type={shown[s.id] ? "text" : "password"} placeholder={st?.set ? st.masked : "…"} bind:value={drafts[s.id]}
            spellcheck="false" autocomplete="off" onkeydown={(e) => e.key === "Enter" && save(s.id)} />
          {#if drafts[s.id]?.trim() && !shown[s.id]}
            <button class="btn btn-primary" onclick={() => save(s.id)} disabled={!!busy[s.id]}>
              {#if busy[s.id] === "save"}<LoaderCircle class="spin" />{t("se.ai.testing")}{:else}{t("common.save")}{/if}
            </button>
          {:else if st?.set}
            <button class="btn btn-icon" data-tip={shown[s.id] ? t("se.ai.hide") : t("se.ai.show")} onclick={() => reveal(s.id)}>{#if shown[s.id]}<EyeOff />{:else}<Eye />{/if}</button>
            <button class="btn" onclick={() => test(s.id)} disabled={!!busy[s.id] || !app.online}>
              {#if busy[s.id] === "test"}<LoaderCircle class="spin" />{t("se.ai.testing")}{:else}{t("se.ai.test")}{/if}
            </button>
            <button class="btn btn-icon btn-danger-ghost" data-tip={t("se.ai.remove")} onclick={() => remove(s.id)}><Trash2 /></button>
          {/if}
        </div>
      </div>
    {/each}
  </div>
</div>

{#if keyFor("groq") || keyFor("gemini")}
  <div class="sgroup">
    <h3>{t("se.ai.lim.limits")}</h3>
    <p class="hint intro">{t("se.ai.lim.limitsHint")}</p>
    <div class="sbox">
      {#if keyFor("groq")}
        {#each groqModels as m (m)}
          {@const r = limitRows(m)}
          <div class="srow lim">
            <div class="st">
              <strong>Groq · {m}</strong>
              {#if r}
                <div class="meters">
                  {#each r.meters as { label, x } (label)}
                    {#if x}
                      {@const pct = Math.round((x.left / x.limit) * 100)}
                      <div class="meter">
                        <div class="mh"><span>{t(label)}</span><b class="tabular">{t("se.ai.lim.left", { n: fmtNum(x.left) })} / {fmtNum(x.limit)}</b></div>
                        <div class="bar"><i style="width:{pct}%;background:{pct < 15 ? 'var(--danger)' : pct < 40 ? 'var(--amber)' : 'var(--sage)'}"></i></div>
                        {#if x.reset}<span class="hint">{t("se.ai.lim.reset", { t: x.reset })}</span>{/if}
                      </div>
                    {/if}
                  {/each}
                </div>
                <span class="hint">{t("se.ai.lim.updated", { t: r.at })}</span>
              {:else}
                <span class="hint">{t("se.ai.lim.unknown")}</span>
              {/if}
            </div>
            <button class="btn btn-sm" onclick={() => check(m)} disabled={!!checking || !app.online}>
              {#if checking === m}<LoaderCircle class="spin" />{:else}<RefreshCw />{/if}{t("se.ai.lim.check")}
            </button>
          </div>
        {/each}
      {/if}
      <div class="srow links">
        <ChartNoAxesColumn />
        {#if keyFor("gemini")}<button class="btn btn-sm btn-ghost" onclick={() => open("https://aistudio.google.com/usage")}><ExternalLink />{t("se.ai.lim.geminiLink")}</button>{/if}
        {#if keyFor("groq")}<button class="btn btn-sm btn-ghost" onclick={() => open("https://console.groq.com/settings/limits")}><ExternalLink />{t("se.ai.lim.groqLink")}</button>{/if}
      </div>
    </div>
  </div>
{/if}

<div class="sgroup">
  <div class="gh">
    <h3>{t("se.ai.tasks")}</h3>
    <button class="btn btn-sm btn-ghost" onclick={() => loadModels(true)} disabled={loadingModels || !app.online}>
      <RefreshCw class={loadingModels ? "spin" : ""} />{t("se.ai.refresh")}
    </button>
  </div>
  <p class="hint intro">{t("se.ai.tasksHint")}</p>
  <div class="sbox">
    {#each TASKS as task (task)}
      {@const c = taskChoice(task)}
      {@const q = modelQuality(c.model || DEFAULT_MODEL[c.provider])}
      <div class="srow task">
        <div class="st">
          <strong>{t(`ai.task.${task}`)}</strong>
          <span class="hint">{t(`ai.task.${task}.desc`)}</span>
          {#if !keyFor(c.provider)}<span class="badge warn" style="margin-top:5px">{t("se.ai.noKeyFor", { p: PROVIDERS.find((p) => p.id === c.provider)?.name ?? c.provider })}</span>{/if}
        </div>
        <div class="pick">
          <div class="seg">
            {#each PROVIDERS as p (p.id)}<button class:on={c.provider === p.id} onclick={() => setTask(task, p.id, "")}>{p.name}</button>{/each}
          </div>
          <Select value={c.model} minWidth={260} onchange={(v) => setTask(task, c.provider, v)}
            options={[{ value: "", label: `${t("se.ai.default")} · ${DEFAULT_MODEL[c.provider]}` }, ...modelsFor(c.provider, c.model).map((m) => ({ value: m.id, label: m.name }))]} />
          <div class="q">
            <span data-tip={t("se.ai.power")}><Zap />{#each [1, 2, 3, 4, 5] as n (n)}<i class:on={n <= q.power}></i>{/each}</span>
            <span data-tip={t("se.ai.speed")}><Gauge />{#each [1, 2, 3, 4, 5] as n (n)}<i class:on={n <= q.speed}></i>{/each}</span>
            {#if q.note}<em>{t(q.note)}</em>{/if}
            <em class="src">{models[c.provider].live ? t("se.ai.live") : t("se.ai.fallback")}</em>
          </div>
        </div>
      </div>
    {/each}
  </div>
</div>

<style>
  .intro { margin: -2px 2px 10px; line-height: 1.5; }
  .key { gap: 6px !important; }
  .kh { display: flex; align-items: center; justify-content: space-between; }
  .kn { display: flex; align-items: center; gap: 8px; }
  .kn :global(svg) { width: 15px; height: 15px; color: var(--text-muted); }
  .kn .badge :global(svg) { width: 11px; height: 11px; color: inherit; }
  .kr { display: flex; gap: 6px; margin-top: 4px; }
  .kr .input { flex: 1; }
  .mono { font-family: var(--font-mono); font-size: 12px; }
  .gh { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
  .gh h3 { margin: 0 0 0 2px !important; }
  .task { align-items: flex-start !important; }
  .pick { display: flex; flex-direction: column; gap: 6px; width: 290px; flex-shrink: 0; }
  .pick .seg { align-self: flex-start; }
  .pick :global(.sel-trigger) { width: 100% !important; max-width: none !important; }
  .q { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 11px; color: var(--text-muted); }
  .q span { display: inline-flex; align-items: center; gap: 2px; }
  .q :global(svg) { width: 12px; height: 12px; margin-right: 2px; }
  .q i { width: 6px; height: 6px; border-radius: 2px; background: var(--border-strong); }
  .q i.on { background: var(--accent); }
  .q em { font-style: normal; }
  .q em.src { margin-left: auto; opacity: 0.8; }
  .lim { align-items: flex-start !important; }
  .meters { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin: 8px 0 6px; }
  .meter { display: flex; flex-direction: column; gap: 5px; }
  .mh { display: flex; justify-content: space-between; gap: 8px; font-size: 12.5px; color: var(--text-secondary); }
  .mh b { font-weight: 500; color: var(--text-primary); }
  .links { gap: 4px !important; padding: 8px 12px !important; }
  .links > :global(svg) { width: 15px; height: 15px; color: var(--text-muted); margin-right: 4px; }
</style>
