<script lang="ts">
  import { Bell, Plus, X, Send, Info, Clock, ShieldCheck, Moon } from "@lucide/svelte";
  import { onMount } from "svelte";
  import { app, toast, toastError } from "../../lib/store.svelte";
  import { api } from "../../lib/api";
  import { t, weekdayNames } from "../../lib/i18n/index.svelte";
  import { debounce } from "../../lib/util";
  import type { Reminders } from "../../lib/types";
  import TimeInput from "../../components/TimeInput.svelte";

  let r = $state<Reminders | null>(null);
  let installed = $state(true);
  const days = weekdayNames("short");

  onMount(async () => {
    try {
      const s = await api.remindersGet();
      r = s.settings;
      installed = s.installed;
    } catch (e) {
      toastError(e);
    }
  });

  const push = debounce(async () => {
    if (!r) return;
    try {
      const s = await api.remindersSet($state.snapshot(r) as Reminders);
      installed = s.installed;
      toast(t("se.r.saved"), "ok");
    } catch (e) {
      toastError(e);
    }
  }, 600);

  function set<K extends keyof Reminders>(k: K, v: Reminders[K]) {
    if (!r) return;
    r[k] = v;
    push();
  }
  function toggleDay(d: number) {
    if (!r) return;
    const has = r.days.includes(d);
    if (has && r.days.length === 1) return;
    set("days", has ? r.days.filter((x) => x !== d) : [...r.days, d].sort());
  }
  function addTime() {
    if (!r || r.times.length >= 3) return;
    const last = r.times[r.times.length - 1] ?? "18:00";
    const h = (Number(last.slice(0, 2)) + 3) % 24;
    set("times", [...r.times, `${String(h).padStart(2, "0")}:00`]);
  }
  async function testIt() {
    try {
      await api.remindersTest();
      toast(t("se.r.testSent"), "info");
    } catch (e) {
      toastError(e);
    }
  }
</script>

{#if r}
  {#if !installed}<div class="alert info" style="margin-bottom:16px"><Info />{t("se.r.notInstalled")}</div>{/if}

  <div class="sbox lead" class:on={r.enabled}>
    <div class="srow">
      <div class="bell"><Bell /></div>
      <div class="st"><strong>{t("se.r.enable")}</strong><span class="hint">{t("se.r.enableHint")}</span></div>
      <label class="switch"><input type="checkbox" checked={r.enabled} onchange={(e) => set("enabled", e.currentTarget.checked)} /><span class="track"></span></label>
    </div>
  </div>

  {#if r.enabled}
    <div class="details anim-up">
      <div class="sgroup">
        <h3><Clock />{t("se.r.when")}</h3>
        <div class="sbox">
          <div class="srow">
            <div class="st"><strong>{t("se.r.onLogin")}</strong><span class="hint">{t("se.r.onLoginHint")}</span></div>
            <label class="switch"><input type="checkbox" checked={r.onLogin} onchange={(e) => set("onLogin", e.currentTarget.checked)} /><span class="track"></span></label>
          </div>
          <div class="srow">
            <div class="st"><strong>{t("se.r.times")}</strong></div>
            <div class="times">
              {#each r.times as tm, i (i)}
                <span class="time">
                  <TimeInput value={tm} label={t("se.r.times")} onchange={(v) => set("times", r!.times.map((x, j) => (j === i ? v : x)))} />
                  <button class="icon-btn" aria-label="×" onclick={() => set("times", r!.times.filter((_, j) => j !== i))}><X /></button>
                </span>
              {/each}
              {#if r.times.length < 3}<button class="btn btn-sm" onclick={addTime}><Plus />{t("se.r.addTime")}</button>{/if}
            </div>
          </div>
          <div class="srow">
            <div class="st"><strong>{t("se.r.days")}</strong></div>
            <div class="days">
              {#each days as d, i (i)}<button class:on={r.days.includes(i + 1)} onclick={() => toggleDay(i + 1)}>{d}</button>{/each}
            </div>
          </div>
        </div>
      </div>

      <div class="sgroup">
        <h3><ShieldCheck />{t("se.r.rules")}</h3>
        <div class="sbox">
          <div class="srow">
            <div class="st"><strong>{t("se.r.minDue")}</strong></div>
            <div class="seg">{#each [1, 5, 10, 20] as n (n)}<button class:on={r.minDue === n} onclick={() => set("minDue", n)}>{n}</button>{/each}</div>
          </div>
          <div class="srow">
            <div class="st"><strong>{t("se.r.skipDone")}</strong></div>
            <label class="switch"><input type="checkbox" checked={r.skipIfDoneToday} onchange={(e) => set("skipIfDoneToday", e.currentTarget.checked)} /><span class="track"></span></label>
          </div>
          <div class="srow">
            <div class="st"><strong>{t("se.r.streak")}</strong><span class="hint">{t("se.r.streakHint")}</span></div>
            {#if r.streakGuard}<span class="tinput"><TimeInput value={r.streakTime} label={t("se.r.streak")} onchange={(v) => set("streakTime", v)} /></span>{/if}
            <label class="switch"><input type="checkbox" checked={r.streakGuard} onchange={(e) => set("streakGuard", e.currentTarget.checked)} /><span class="track"></span></label>
          </div>
          <div class="srow">
            <div class="st"><strong><Moon class="inl" />{t("se.r.quiet")}</strong><span class="hint">{t("se.r.quietHint")}</span></div>
            {#if r.quietHours}
              <span class="range">
                <span class="tinput"><TimeInput value={r.quietStart} label={t("se.r.from")} onchange={(v) => set("quietStart", v)} /></span>–
                <span class="tinput"><TimeInput value={r.quietEnd} label={t("se.r.to")} onchange={(v) => set("quietEnd", v)} /></span>
              </span>
            {/if}
            <label class="switch"><input type="checkbox" checked={r.quietHours} onchange={(e) => set("quietHours", e.currentTarget.checked)} /><span class="track"></span></label>
          </div>
        </div>
      </div>

      <div class="sgroup">
        <h3>{t("se.r.look")}</h3>
        <div class="sbox">
          <div class="srow">
            <div class="st"><strong>{t("se.r.style")}</strong></div>
            <div class="seg">
              <button class:on={r.style === "detailed"} onclick={() => set("style", "detailed")}>{t("se.r.style.detailed")}</button>
              <button class:on={r.style === "short"} onclick={() => set("style", "short")}>{t("se.r.style.short")}</button>
            </div>
          </div>
          <div class="srow">
            <div class="st"><strong>{t("se.r.sound")}</strong></div>
            <label class="switch"><input type="checkbox" checked={r.sound} onchange={(e) => set("sound", e.currentTarget.checked)} /><span class="track"></span></label>
          </div>
          <div class="srow col">
            <span class="label">{t("se.r.preview")}</span>
            <div class="toast-pv">
              <img src="/logo.svg" alt="" width="34" height="34" />
              <div>
                <span class="app">WortSchatz</span>
                {#if r.style === "detailed"}<strong>{t("se.r.previewTitle")}</strong><p>{t("se.r.previewBody")}</p>{:else}<strong>{t("se.r.previewShort")}</strong>{/if}
              </div>
            </div>
            <button class="btn" style="align-self:flex-start" onclick={testIt}><Send />{t("se.r.test")}</button>
          </div>
        </div>
      </div>
    </div>
  {/if}
{:else}
  <div class="skel" style="height:70px"></div>
{/if}

<style>
  .lead { margin-bottom: 22px; transition: border-color 0.2s, box-shadow 0.2s; }
  .lead.on { border-color: color-mix(in srgb, var(--accent) 45%, transparent); }
  .bell { width: 38px; height: 38px; border-radius: 10px; display: grid; place-items: center; background: var(--accent-soft); color: var(--accent-text); flex-shrink: 0; }
  .bell :global(svg) { width: 18px; height: 18px; }
  h3 { display: flex; align-items: center; gap: 6px; }
  h3 :global(svg) { width: 13px; height: 13px; }
  .times { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; justify-content: flex-end; }
  .time { display: inline-flex; align-items: center; gap: 2px; padding: 2px 2px 2px 8px; border: 1px solid var(--border-strong); border-radius: 8px; background: var(--bg-input); }
  .time:focus-within, .tinput:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-ring); }
  .tinput { display: inline-flex; align-items: center; height: 30px; box-sizing: border-box; border: 1px solid var(--border-strong); border-radius: 8px; padding: 0 8px; background: var(--bg-input); }
  .time .icon-btn { width: 22px; height: 22px; }
  .time .icon-btn :global(svg) { width: 12px; height: 12px; }
  .range { display: inline-flex; align-items: center; gap: 5px; color: var(--text-muted); }
  .days { display: flex; gap: 4px; }
  .days button { width: 40px; height: 30px; border-radius: 7px; border: 1px solid var(--border-strong); background: var(--btn-grad); cursor: default; font-size: 12px; font-weight: 500; color: var(--text-secondary); transition: all 0.15s var(--ease); }
  .days button.on { background: var(--accent); border-color: var(--accent); color: #fff; }
  :global(.inl) { width: 13px; height: 13px; vertical-align: -2px; margin-right: 4px; color: var(--text-muted); }
  .toast-pv { display: flex; gap: 12px; align-items: flex-start; padding: 12px 14px; border-radius: 8px; background: #2b2b2b; color: #fff; border: 1px solid #3a3a3a; width: 360px; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.35); margin: 4px 0 6px; }
  .toast-pv img { border-radius: 8px; }
  .toast-pv .app { font-size: 11px; opacity: 0.7; display: block; margin-bottom: 2px; }
  .toast-pv strong { font-size: 13px; display: block; }
  .toast-pv p { font-size: 12px; opacity: 0.85; margin-top: 2px; }
</style>
