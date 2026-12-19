<script lang="ts">
  import { FileSpreadsheet, Upload, LoaderCircle, CircleCheck, Info, TriangleAlert, ShieldCheck, Database, FileText, ChartColumn } from "@lucide/svelte";
  import Modal from "./Modal.svelte";
  import Select from "./Select.svelte";
  import { app, reloadAll, toast, errText } from "../lib/store.svelte";
  import { t, fmtNum, catName, fmtDate } from "../lib/i18n/index.svelte";
  import { api } from "../lib/api";
  import type { ImportPreview, ImportResult } from "../lib/types";

  let step = $state<"pick" | "reading" | "preview" | "working" | "done">("pick");
  let preview = $state<ImportPreview | null>(null);
  let result = $state<ImportResult | null>(null);
  let error = $state("");
  let onExisting = $state<"skip" | "update" | "add">("skip");
  let withProgress = $state(true);
  let path = "";

  const close = () => (app.importOpen = false);

  async function pick() {
    error = "";
    const p = await api.pickOpen(t("im.pickTitle"), t("im.fileType"), ["xlsx", "xls", "xlsm", "ods", "csv"]).catch(() => null);
    if (!p) return;
    path = p;
    step = "reading";
    try {
      preview = await api.importPreview(path);
      step = "preview";
    } catch (e) {
      const m = errText(e);
      error = m.includes("NO_HEADER") ? t("im.err.noHeader") : m.includes("UNSUPPORTED") ? t("im.err.unsupported") : m;
      step = "pick";
    }
  }

  /* a Supabase file with several accounts: read it again for the chosen one */
  async function pickOwner(id: string) {
    if (!preview || id === preview.owner) return;
    try {
      preview = await api.importPreview(path, id);
    } catch (e) {
      error = errText(e);
    }
  }
  const shortId = (id: string) => (id ? id.slice(0, 8) + "…" : "—");

  const isStats = $derived(preview?.format === "stats");
  const dayFmt = { day: "numeric", month: "short", year: "numeric" } as const;
  const statTotal = $derived(preview ? preview.days.reduce((s, d) => s + d.reviewCount + d.practiceCount, 0) : 0);

  const importCount = $derived.by(() => {
    if (!preview) return 0;
    if (preview.format === "stats") return preview.days.length;
    return onExisting === "skip" ? preview.rows.length - preview.existing : preview.rows.length;
  });

  async function commit() {
    if (!preview) return;
    step = "working";
    try {
      result = preview.format === "stats" ? await api.importStats(preview.days) : await api.importCommit(preview.rows, onExisting, preview.hasProgress && withProgress);
      await reloadAll();
      step = "done";
      toast(t("im.done", { a: result.added, u: result.updated, s: result.skipped }));
    } catch (e) {
      error = errText(e);
      step = "preview";
    }
  }

  const FMT_ICON = { excel: FileSpreadsheet, supabase: Database, csv: FileText, stats: ChartColumn };
</script>

<Modal title={t("im.title")} width={720} onclose={close} dismissable={step !== "working"}>
  {#if step === "pick" || step === "reading"}
    <div class="pick">
      <button class="drop" onclick={pick} disabled={step === "reading"}>
        <div class="ic">{#if step === "reading"}<LoaderCircle class="spin" />{:else}<Upload />{/if}</div>
        <strong>{step === "reading" ? t("im.reading") : t("im.pick")}</strong>
        <span>.xlsx · .csv</span>
      </button>
      <p class="hint">{t("im.intro")}</p>
      {#if error}<div class="alert bad anim-pop"><TriangleAlert />{error}</div>{/if}
    </div>
  {:else if preview}
    {@const FIcon = FMT_ICON[preview.format]}
    <div class="col" style="gap:14px">
      <div class="file">
        <div class="fic"><FIcon /></div>
        <div class="grow">
          <strong class="ellipsis">{preview.fileName}</strong>
          <span class="muted">{t(`im.fmt.${preview.format}`)} · {isStats ? t("im.days", { n: fmtNum(preview.days.length) }) : t("im.found", { n: fmtNum(preview.rows.length) })}</span>
        </div>
        {#if step === "preview"}<button class="btn btn-sm btn-ghost" onclick={pick}>{t("im.another")}</button>{/if}
      </div>

      {#if step === "done" && result}
        <div class="done anim-pop">
          <CircleCheck />
          <div>
            <strong>{isStats ? t("im.statsDone", { a: result.added, u: result.updated }) : t("im.done", { a: result.added, u: result.updated, s: result.skipped })}</strong>
          </div>
        </div>
      {:else}
        <div class="cols" class:hidden={isStats}>
          <span class="label">{t("im.cols")}:</span>
          {#each preview.columns as c (c)}<span class="badge">{c}</span>{/each}
        </div>

        {#if preview.owners.length > 1}
          <div class="field owners">
            <span class="label">{t(isStats ? "im.ownersDays" : "im.owners", { n: preview.owners.length })}</span>
            <Select value={preview.owner ?? ""} onchange={pickOwner}
              options={preview.owners.map((o) => ({ value: o.id, label: t(isStats ? "im.ownerOptDays" : "im.ownerOpt", { id: shortId(o.id), n: fmtNum(o.count) }) }))} />
            <span class="hint">{t("im.ownersHint")}</span>
          </div>
        {/if}

        {#if isStats}
          <div class="alert info"><Info /><div>{t("im.statsHint", { a: preview.days.length ? fmtDate(preview.days[0].date + "T12:00:00", dayFmt) : "", b: preview.days.length ? fmtDate(preview.days[preview.days.length - 1].date + "T12:00:00", dayFmt) : "", n: fmtNum(statTotal) })}</div></div>
          <div class="tbl">
            <div class="tr th sd"><span>{t("im.col.date")}</span><span>{t("sx.reviews")}</span><span>{t("sx.practice")}</span><span></span></div>
            {#each preview.days.slice(-60).reverse() as d (d.date)}
              <div class="tr sd">
                <span>{fmtDate(d.date + "T12:00:00", dayFmt)}</span>
                <span class="tabular">{fmtNum(d.reviewCount)}</span>
                <span class="tabular">{fmtNum(d.practiceCount)}</span>
                <span>{#if d.exists}<span class="badge warn">{t("im.tag.merge")}</span>{:else}<span class="badge ok">{t("im.tag.new")}</span>{/if}</span>
              </div>
            {/each}
            {#if preview.days.length > 60}<div class="more">{t("im.moreDays", { n: fmtNum(preview.days.length - 60) })}</div>{/if}
          </div>
          {#if error}<div class="alert bad"><TriangleAlert />{error}</div>{/if}
        {:else}
        {#if preview.hasProgress}
          <label class="opt">
            <span class="switch"><input type="checkbox" bind:checked={withProgress} /><span class="track"></span></span>
            <div><strong>{t("im.progress")}</strong><span class="hint">{t("im.progressHint")}</span></div>
          </label>
        {:else}
          <div class="alert info"><Info />{t("im.noProgress")}</div>
        {/if}

        {#if preview.existing > 0}
          <div class="field">
            <span class="label">{t("im.existing", { n: fmtNum(preview.existing) })} — {t("im.onExisting")}</span>
            <div class="seg">
              <button class:on={onExisting === "skip"} onclick={() => (onExisting = "skip")}>{t("im.skip")}</button>
              <button class:on={onExisting === "update"} onclick={() => (onExisting = "update")}>{t("im.update")}</button>
              <button class:on={onExisting === "add"} onclick={() => (onExisting = "add")}>{t("im.add")}</button>
            </div>
          </div>
        {/if}

        {#if preview.duplicatesInFile || preview.skippedEmpty}
          <div class="hint">
            {#if preview.duplicatesInFile}{t("im.dupFile", { n: preview.duplicatesInFile })} {/if}
            {#if preview.skippedEmpty}{t("im.emptyRows", { n: preview.skippedEmpty })}{/if}
          </div>
        {/if}

        <div class="tbl">
          <div class="tr th"><span>{t("w.col.word")}</span><span>{t("w.col.meaning")}</span><span>{t("w.col.category")}</span><span></span></div>
          {#each preview.rows.slice(0, 60) as r, i (i)}
            <div class="tr">
              <span class="ellipsis"><span class="art {r.article}">{r.article === "none" ? "—" : r.article}</span> {r.word}</span>
              <span class="ellipsis secondary">{r.translation}</span>
              <span class="ellipsis muted">{r.category.map(catName).join(", ")}</span>
              <span>{#if r.exists}<span class="badge warn">{t("im.tag.exists")}</span>{:else}<span class="badge ok">{t("im.tag.new")}</span>{/if}</span>
            </div>
          {/each}
          {#if preview.rows.length > 60}<div class="more">{t("im.more", { n: fmtNum(preview.rows.length - 60) })}</div>{/if}
        </div>
        {#if error}<div class="alert bad"><TriangleAlert />{error}</div>{/if}
        {/if}
      {/if}
    </div>
  {/if}

  {#snippet footer()}
    {#if step === "done"}
      <button class="btn btn-primary" onclick={close}>{t("common.done")}</button>
    {:else}
      {#if app.words.length && step !== "pick" && step !== "reading"}
        <span class="hint grow safety"><ShieldCheck />{t("im.safety")}</span>
      {/if}
      <button class="btn" onclick={close} disabled={step === "working"}>{t("common.cancel")}</button>
      {#if preview && (step === "preview" || step === "working")}
        <button class="btn btn-primary" onclick={commit} disabled={step === "working" || importCount === 0}>
          {#if step === "working"}<LoaderCircle class="spin" />{t("im.working")}{:else}<Upload />{t(isStats ? "im.goDays" : "im.go", { n: fmtNum(importCount) })}{/if}
        </button>
      {/if}
    {/if}
  {/snippet}
</Modal>

<style>
  .pick { display: flex; flex-direction: column; gap: 14px; }
  .drop {
    display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 34px; border-radius: 12px; cursor: default;
    border: 1.5px dashed var(--border-strong); background: var(--bg-card); color: var(--text-primary); transition: all 0.18s var(--ease);
  }
  .drop:hover:not(:disabled) { border-color: var(--accent); background: var(--accent-soft); }
  .drop span { font-size: 11.5px; color: var(--text-muted); }
  .ic { width: 50px; height: 50px; border-radius: 14px; display: grid; place-items: center; background: var(--accent-soft); color: var(--accent-text); }
  .ic :global(svg) { width: 22px; height: 22px; }
  .file { display: flex; align-items: center; gap: 12px; padding: 10px 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg-card); }
  .file strong { display: block; font-size: 13px; }
  .file span { font-size: 11.5px; }
  .fic { width: 36px; height: 36px; border-radius: 9px; display: grid; place-items: center; background: var(--sage-soft); color: var(--sage); }
  .fic :global(svg) { width: 18px; height: 18px; }
  .cols { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
  .opt { display: flex; gap: 12px; align-items: flex-start; padding: 10px 12px; border-radius: 9px; border: 1px solid var(--border); cursor: default; }
  .opt strong { display: block; font-size: 12.5px; margin-bottom: 2px; }
  .seg { flex-wrap: wrap; }
  .tbl { border: 1px solid var(--border); border-radius: 9px; max-height: 260px; overflow-y: auto; }
  .tr { display: grid; grid-template-columns: 1.2fr 1.4fr 1fr 70px; gap: 10px; padding: 6px 12px; align-items: center; font-size: 12.5px; border-bottom: 1px solid var(--border); }
  .tr:last-child { border-bottom: none; }
  .tr.sd { grid-template-columns: 1.4fr 1fr 1fr 80px; }
  .hidden { display: none; }
  .th { position: sticky; top: 0; background: var(--bg-elevated); font-size: 11px; font-weight: 600; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; }
  .tr .art { min-width: 28px; height: 18px; font-size: 10px; }
  .more { padding: 8px 12px; font-size: 12px; color: var(--text-muted); text-align: center; }
  .done { display: flex; gap: 12px; align-items: center; padding: 18px; border-radius: 10px; background: var(--sage-soft); }
  .done :global(svg) { width: 26px; height: 26px; color: var(--sage); }
  .safety { display: inline-flex; align-items: center; gap: 6px; }
  .safety :global(svg) { width: 14px; height: 14px; color: var(--sage); }
</style>
