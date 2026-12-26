<script lang="ts">
  /* Settings → Data on the web: files in and out, and the restore points kept on the server. */
  import { onMount } from "svelte";
  import { Archive, Upload, Download, RotateCcw, Trash2, Plus, LoaderCircle, TriangleAlert, CloudOff } from "@lucide/svelte";
  import { app, confirmDialog, openExport, reloadAll, reloadPrefs, toast, toastError } from "../lib/store.svelte";
  import { api } from "../lib/api";
  import { t, fmtDateTime, fmtNum } from "../lib/i18n/index.svelte";
  import type { BackupInfo } from "../lib/types";
  import { Offline } from "./session.svelte";

  let list = $state<BackupInfo[]>([]);
  let busy = $state(false);
  let loading = $state(true);
  let offline = $state(false);

  const fail = (e: unknown) => (e instanceof Offline ? toast(t("web.d.offline"), "warn") : toastError(e));
  async function load() {
    try {
      list = await api.backupsList();
      offline = false;
    } catch (e) {
      offline = true;
      if (!(e instanceof Offline)) toastError(e);
    } finally {
      loading = false;
    }
  }
  onMount(load);

  async function run(f: () => Promise<unknown>, done: string) {
    busy = true;
    try {
      await f();
      await Promise.all([reloadAll(), reloadPrefs(), load()]);
      toast(done);
    } catch (e) {
      fail(e);
    } finally {
      busy = false;
    }
  }
  async function restore(b: BackupInfo) {
    if (await confirmDialog({ title: t("se.d.restoreTitle"), text: `${fmtDateTime(b.created)}\n\n${t("web.d.restoreText")}`, ok: t("se.d.restore"), danger: true }))
      run(() => api.backupRestore(b.path), t("web.d.restored"));
  }
  async function remove(b: BackupInfo) {
    if (await confirmDialog({ title: fmtDateTime(b.created), text: t("web.d.deleteText"), ok: t("common.delete"), danger: true })) run(() => api.backupDelete(b.path), t("common.deleted"));
  }
  async function reset() {
    if (await confirmDialog({ title: t("se.d.reset"), text: t("web.d.resetText"), ok: t("se.d.reset"), danger: true, typeToConfirm: t("se.d.resetWord") })) run(() => api.dataReset(), t("web.d.resetDone"));
  }
</script>

<div class="sgroup">
  <h3>{t("se.d.transfer")}</h3>
  <div class="sbox">
    <div class="srow">
      <div class="st"><strong>{t("se.d.import")}</strong><span class="hint">{t("se.d.importHint")}</span></div>
      <button class="btn" onclick={() => (app.importOpen = true)}><Upload />{t("w.import")}…</button>
    </div>
    <div class="srow">
      <div class="st"><strong>{t("se.d.export")}</strong><span class="hint">{t("se.d.exportHint")}</span></div>
      <button class="btn" onclick={() => openExport()} disabled={!app.words.length}><Download />{t("w.export")}…</button>
    </div>
  </div>
</div>

<div class="sgroup">
  <h3>{t("se.d.backup")}</h3>
  <div class="sbox">
    <div class="srow">
      <div class="st"><strong>{t("web.d.points")}</strong><span class="hint">{t("web.d.pointsText")}</span></div>
      <button class="btn btn-primary" onclick={() => run(() => api.backupNow(), t("se.d.backedUp"))} disabled={busy}>{#if busy}<LoaderCircle class="spin" />{:else}<Plus />{/if}{t("se.d.now")}</button>
    </div>
    {#each list as b (b.path)}
      <div class="srow bi">
        <Archive />
        <div class="st"><strong>{fmtDateTime(b.created)}</strong><span class="hint">{t("sb.words", { n: fmtNum(Number(b.name)) })} · {t(`se.d.kind.${b.kind}`)}</span></div>
        <button class="btn btn-sm" onclick={() => restore(b)} disabled={busy}><RotateCcw />{t("se.d.restore")}</button>
        <button class="icon-btn" aria-label={t("common.delete")} onclick={() => remove(b)} disabled={busy}><Trash2 /></button>
      </div>
    {:else}
      <div class="srow"><span class="hint row">{#if offline}<CloudOff size={15} />{t("web.d.offline")}{:else if loading}{t("common.loading")}{:else}{t("se.d.noBackups")}{/if}</span></div>
    {/each}
  </div>
</div>

<div class="sgroup">
  <h3 class="dz"><TriangleAlert size={13} />{t("se.d.danger")}</h3>
  <div class="sbox danger">
    <div class="srow">
      <div class="st"><strong>{t("se.d.reset")}</strong><span class="hint">{t("web.d.resetText")}</span></div>
      <button class="btn btn-danger" onclick={reset} disabled={busy}><Trash2 />{t("se.d.reset")}</button>
    </div>
  </div>
</div>

<style>
  .bi { gap: 10px !important; padding: 10px 14px !important; }
  .bi > :global(svg) { width: 16px; height: 16px; color: var(--text-muted); }
  .dz { color: var(--danger) !important; display: flex; align-items: center; gap: 6px; }
  .danger { border-color: color-mix(in srgb, var(--danger) 35%, transparent); }
</style>
