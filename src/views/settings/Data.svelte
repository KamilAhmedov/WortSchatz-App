<script lang="ts">
  import { Folder, Database, FileCog, KeyRound, Archive, AppWindow, HardDrive, FolderOpen, Copy, Upload, Download, RotateCcw, Trash2, Plus, LoaderCircle, TriangleAlert } from "@lucide/svelte";
  import type { Component } from "svelte";
  import { onMount } from "svelte";
  import { app, confirmDialog, openExport, reloadAll, reloadInfo, reloadPrefs, setPrefs, toast, toastError } from "../../lib/store.svelte";
  import { api } from "../../lib/api";
  import { t, fmtDateTime } from "../../lib/i18n/index.svelte";
  import { formatBytes } from "../../lib/util";
  import type { BackupInfo } from "../../lib/types";

  let backups = $state<BackupInfo[]>([]);
  let busy = $state(false);
  let health = $state<string | null>(null);

  async function loadBackups() {
    try {
      api.dataHealth().then((h) => (health = h)).catch(() => {});
      backups = await api.backupsList();
    } catch (e) {
      toastError(e);
    }
  }
  onMount(() => {
    reloadInfo();
    loadBackups();
  });

  const info = $derived(app.info);
  const paths = $derived<{ icon: Component; key: string; path: string; size?: number }[]>(info ? [
    { icon: Folder, key: "se.d.folder", path: info.dataDir },
    { icon: Database, key: "se.d.db", path: info.dbFile, size: info.dbSize },
    { icon: FileCog, key: "se.d.prefs", path: info.prefsFile },
    { icon: KeyRound, key: "se.d.keys", path: info.keysFile },
    { icon: Archive, key: "se.d.backups", path: info.backupsDir },
    { icon: AppWindow, key: "se.d.app", path: info.exe },
    { icon: HardDrive, key: "se.d.cache", path: info.webviewDir },
  ] : []);

  const copy = (p: string) => navigator.clipboard.writeText(p).then(() => toast(t("common.copied"), "info"));
  const reveal = (p: string) => api.openPath(p).catch(toastError);

  async function backupNow() {
    busy = true;
    try {
      await api.backupNow();
      await loadBackups();
      toast(t("se.d.backedUp"), "ok");
    } catch (e) {
      toastError(e);
    } finally {
      busy = false;
    }
  }

  async function restore(path: string, name: string) {
    const ok = await confirmDialog({ title: t("se.d.restoreTitle"), text: `${name}\n\n${t("se.d.restoreText")}`, ok: t("se.d.restore"), danger: true });
    if (!ok) return;
    busy = true;
    try {
      await api.backupRestore(path);
      await Promise.all([reloadAll(), reloadPrefs()]);
      await loadBackups();
      toast(t("se.d.restored"), "ok");
    } catch (e) {
      toastError(e);
    } finally {
      busy = false;
    }
  }
  async function restoreFile() {
    const p = await api.pickOpen(t("se.d.restoreFile"), "WortSchatz", ["db"]).catch(() => null);
    if (p) restore(p, p.split(/[\\/]/).pop() ?? p);
  }
  async function remove(b: BackupInfo) {
    const ok = await confirmDialog({ title: b.name, text: t("w.del.text").split(".")[0] + ".", ok: t("common.delete"), danger: true });
    if (!ok) return;
    try {
      await api.backupDelete(b.path);
      backups = backups.filter((x) => x.path !== b.path);
    } catch (e) {
      toastError(e);
    }
  }
  async function reset() {
    const word = t("se.d.resetWord");
    const ok = await confirmDialog({ title: t("se.d.reset"), text: t("se.d.resetText"), ok: t("se.d.reset"), danger: true, typeToConfirm: word });
    if (!ok) return;
    try {
      await api.dataReset();
      await reloadAll();
      await loadBackups();
      toast(t("se.d.resetDone"), "info", { ms: 7000 });
    } catch (e) {
      toastError(e);
    }
  }
</script>

<div class="sgroup">
  <h3>{t("se.d.where")}</h3>
  <p class="hint intro">{t("se.d.whereHint")}</p>
  <div class="sbox">
    {#each paths as p (p.key)}
      {@const Icon = p.icon}
      <div class="srow path">
        <Icon />
        <div class="st">
          <strong>{t(p.key)}{#if p.size}<span class="hint sz">{formatBytes(p.size)}</span>{/if}</strong>
          <code class="selectable">{p.path}</code>
        </div>
        <button class="icon-btn" data-tip={t("se.d.copyPath")} onclick={() => copy(p.path)}><Copy /></button>
        <button class="icon-btn" data-tip={t("se.d.open")} onclick={() => reveal(p.path)}><FolderOpen /></button>
      </div>
    {/each}
    {#if info}<div class="srow"><span class="hint">{t("se.d.stats", { w: info.words, d: info.days, s: info.stories })}</span></div>{/if}
  </div>
</div>

<div class="sgroup">
  <h3>{t("se.d.transfer")}</h3>
  <div class="sbox">
    <div class="srow">
      <div class="st"><strong>{t("se.d.import")}</strong><span class="hint">{t("se.d.importHint")}</span></div>
      <button class="btn" onclick={() => (app.importOpen = true)}><Upload />{t("se.d.import").split(" ")[0]}…</button>
    </div>
    <div class="srow">
      <div class="st"><strong>{t("se.d.export")}</strong><span class="hint">{t("se.d.exportHint")}</span></div>
      <button class="btn" onclick={() => openExport()} disabled={!app.words.length}><Download />{t("se.d.export")}…</button>
    </div>
  </div>
</div>

<div class="sgroup">
  <h3>{t("se.d.backup")}</h3>
  <div class="sbox">
    <div class="srow">
      <div class="st"><strong>{t("se.d.auto")}</strong><span class="hint">{t("se.d.autoHint")}</span></div>
      <label class="switch"><input type="checkbox" checked={app.pref("autoBackup")} onchange={(e) => setPrefs({ autoBackup: e.currentTarget.checked })} /><span class="track"></span></label>
    </div>
    {#if app.pref("autoBackup")}
      <div class="srow">
        <div class="st"><strong>{t("se.d.keep")}</strong><span class="hint">{t("se.d.keepHint")}</span></div>
        <div class="seg">{#each [3, 7, 14, 30] as n (n)}<button class:on={app.pref("backupKeep") === n} onclick={() => setPrefs({ backupKeep: n })}>{n}</button>{/each}</div>
      </div>
    {/if}
    {#if health}
      <div class="srow hb" role="alert">
        <TriangleAlert />
        <div class="st"><strong>{t("se.d.healthBad")}</strong><span class="hint">{t("se.d.healthText")}</span></div>
      </div>
    {/if}
    <div class="srow col">
      <div class="bh">
        <span class="label">{t("se.d.list")}</span>
        <span class="grow"></span>
        <button class="btn btn-sm btn-ghost" onclick={restoreFile} disabled={busy}><FolderOpen />{t("se.d.restoreFile")}</button>
        <button class="btn btn-sm btn-primary" onclick={backupNow} disabled={busy}>{#if busy}<LoaderCircle class="spin" />{:else}<Plus />{/if}{t("se.d.now")}</button>
      </div>
      {#if backups.length}
        <div class="blist">
          {#each backups as b (b.path)}
            <div class="bi">
              <Archive />
              <div class="grow">
                <span class="bn">{fmtDateTime(b.created)}</span>
                <span class="hint">{formatBytes(b.size)} · {b.name}</span>
              </div>
              {#if b.tier === "weekly" || b.tier === "monthly"}<span class="badge violet">{t(`se.d.tier.${b.tier}`)}</span>{/if}
              <span class="badge" class:info={b.kind === "manual"} class:warn={b.kind === "safety"}>{t(`se.d.kind.${b.kind}`)}</span>
              <button class="btn btn-sm" onclick={() => restore(b.path, fmtDateTime(b.created))} disabled={busy}><RotateCcw />{t("se.d.restore")}</button>
              <button class="icon-btn" aria-label={t("common.delete")} onclick={() => remove(b)}><Trash2 /></button>
            </div>
          {/each}
        </div>
      {:else}
        <p class="hint">{t("se.d.noBackups")}</p>
      {/if}
    </div>
  </div>
</div>

<div class="sgroup">
  <h3 class="dz"><TriangleAlert />{t("se.d.danger")}</h3>
  <div class="sbox danger">
    <div class="srow">
      <div class="st"><strong>{t("se.d.reset")}</strong><span class="hint">{t("se.d.resetText")}</span></div>
      <button class="btn btn-danger" onclick={reset}><Trash2 />{t("se.d.reset")}</button>
    </div>
  </div>
</div>

<style>
  .intro { margin: -2px 2px 10px; line-height: 1.5; }
  .path { gap: 12px !important; padding: 10px 14px !important; }
  .path > :global(svg) { width: 16px; height: 16px; color: var(--text-muted); flex-shrink: 0; }
  .path code { display: block; font-family: var(--font-mono); font-size: 11.5px; color: var(--text-secondary); margin-top: 2px; word-break: break-all; }
  .sz { display: inline !important; margin-left: 8px; font-weight: 400; }
  .bh { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; }
  .blist { display: flex; flex-direction: column; max-height: 290px; overflow-y: auto; margin: 0 -6px; }
  .bi { display: flex; align-items: center; gap: 10px; padding: 7px 6px; border-radius: 7px; }
  .bi:hover { background: var(--bg-hover); }
  .bi > :global(svg) { width: 15px; height: 15px; color: var(--text-muted); }
  .bi .grow { display: flex; flex-direction: column; min-width: 0; }
  .bn { font-size: 12.8px; font-weight: 600; }
  .bi .hint { font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .bi .icon-btn { width: 26px; height: 26px; }
  .bi .icon-btn :global(svg) { width: 14px; height: 14px; }
  .dz { color: var(--danger) !important; }
  .hb { gap: 10px; background: var(--danger-soft); }
  .hb > :global(svg) { width: 16px; height: 16px; color: var(--danger); flex-shrink: 0; }
  .hb strong { color: var(--danger); }
  .danger { border-color: color-mix(in srgb, var(--danger) 35%, transparent); }
</style>
