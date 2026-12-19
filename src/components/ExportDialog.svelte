<script lang="ts">
  import { FileSpreadsheet, FileText, Database, LoaderCircle, Download, FolderOpen } from "@lucide/svelte";
  import { tick } from "svelte";
  import Modal from "./Modal.svelte";
  import Select from "./Select.svelte";
  import { app, toast, toastError } from "../lib/store.svelte";
  import { t, fmtNum, fmtDate, catName } from "../lib/i18n/index.svelte";
  import { api, inTauri } from "../lib/api";
  import { printJob } from "../lib/print.svelte";
  import { slug, localDay } from "../lib/util";

  type Fmt = "excel" | "pdf" | "csv";
  const COLS = ["article", "word", "translation", "grammarInfo", "category", "sentence"] as const;
  const PROGRESS = [
    { key: "repetition", header: "repetition" },
    { key: "interval", header: "interval" },
    { key: "ease_factor", header: "ease factor" },
    { key: "next_review", header: "next review" },
    { key: "mistakes", header: "mistakes" },
    { key: "created_at", header: "created at" },
  ];
  const COLORS = [
    { id: "blue", hex: "#2383E2" },
    { id: "violet", hex: "#7C5CE0" },
    { id: "green", hex: "#1F9A6C" },
    { id: "graphite", hex: "#374151" },
  ];

  const req = app.exportReq;
  let fmt = $state<Fmt>("excel");
  let scope = $state<"all" | "filtered" | "selected">(req.ids?.length ? "selected" : req.filteredIds ? "filtered" : "all");
  let cat = $state("");
  let cols = $state<Record<string, boolean>>(Object.fromEntries(COLS.map((c) => [c, true])));
  let progressCols = $state(false);
  let landscape = $state(false);
  let color = $state("blue");
  let busy = $state(false);
  let savedPath = $state("");

  const close = () => (app.exportReq = { open: false, ids: null, filteredIds: null });

  const words = $derived.by(() => {
    let base = app.words;
    if (scope === "selected" && req.ids) {
      const s = new Set(req.ids);
      base = base.filter((w) => s.has(w.id));
    } else if (scope === "filtered" && req.filteredIds) {
      const order = new Map(req.filteredIds.map((id, i) => [id, i]));
      base = base.filter((w) => order.has(w.id)).sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    }
    if (cat) base = base.filter((w) => w.category.includes(cat));
    return base;
  });
  const columns = $derived([
    ...COLS.filter((c) => cols[c]).map((c) => ({ key: c, header: t(`ex.col.${c}`) })),
    ...(fmt === "excel" && progressCols ? PROGRESS : []),
  ]);

  async function go() {
    if (!words.length) return toast(t("ex.empty"), "warn");
    const ext = fmt === "excel" ? "xlsx" : fmt === "pdf" ? "pdf" : "csv";
    const name = `wortschatz-${cat ? slug(catName(cat)) + "-" : ""}${localDay()}.${ext}`;
    const label = fmt === "excel" ? "Excel" : fmt === "pdf" ? "PDF" : "CSV";
    const path = await api.pickSave(t("ex.saveTitle"), name, label, ext).catch(() => null);
    if (!path) return;
    busy = true;
    try {
      if (fmt === "excel") await api.exportExcel(path, words, columns, t("ex.sheet"));
      else if (fmt === "csv") await api.exportCsv(path, words);
      else {
        printJob.words = words;
        printJob.title = cat ? `${t("ex.pdfTitle")} · ${catName(cat)}` : t("ex.pdfTitle");
        printJob.meta = t("ex.meta", { c: cat ? catName(cat) : t("ex.allCats"), n: fmtNum(words.length), d: fmtDate(new Date()) });
        printJob.footer = t("ex.footer");
        printJob.columns = columns;
        printJob.color = COLORS.find((c) => c.id === color)!.hex;
        await tick();
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        await api.exportPdf(path, landscape);
        printJob.words = [];
      }
      savedPath = path;
      toast(t("ex.done", { f: path.split(/[\\/]/).pop() ?? path }), "ok", inTauri ? { action: { label: t("ex.open"), run: () => api.openPath(path).catch(() => {}) } } : {});
    } catch (e) {
      toastError(e);
    } finally {
      busy = false;
    }
  }
</script>

<Modal title={t("ex.title")} width={560} onclose={close} dismissable={!busy}>
  <div class="col" style="gap:16px">
    <div class="fmts">
      <button class="fmt" class:on={fmt === "excel"} onclick={() => (fmt = "excel")}><FileSpreadsheet /><strong>{t("ex.excel")}</strong><span>.xlsx</span></button>
      <button class="fmt" class:on={fmt === "pdf"} onclick={() => (fmt = "pdf")}><FileText /><strong>{t("ex.pdf")}</strong><span>A4</span></button>
      <button class="fmt" class:on={fmt === "csv"} onclick={() => (fmt = "csv")}><Database /><strong>{t("ex.csv")}</strong><span>.csv</span></button>
    </div>
    {#if fmt === "csv"}<p class="hint" style="margin-top:-6px">{t("ex.csvHint")}</p>{/if}

    <div class="field">
      <span class="label">{t("ex.scope")}</span>
      <div class="seg">
        <button class:on={scope === "all"} onclick={() => (scope = "all")}>{t("ex.scope.all", { n: fmtNum(app.words.length) })}</button>
        {#if req.filteredIds}<button class:on={scope === "filtered"} onclick={() => (scope = "filtered")}>{t("ex.scope.filtered", { n: fmtNum(req.filteredIds.length) })}</button>{/if}
        {#if req.ids?.length}<button class:on={scope === "selected"} onclick={() => (scope = "selected")}>{t("ex.scope.selected", { n: fmtNum(req.ids.length) })}</button>{/if}
      </div>
    </div>

    <div class="field">
      <label for="xc">{t("ex.category")}</label>
      <Select id="xc" bind:value={cat} options={[{ value: "", label: t("ex.allCats") }, ...app.categories.map((c) => ({ value: c, label: catName(c) }))]} />
    </div>

    {#if fmt !== "csv"}
      <div class="field">
        <span class="label">{t("ex.columns")}</span>
        <div class="row" style="flex-wrap:wrap;gap:6px">
          {#each COLS as c (c)}
            <button class="chip" class:on={cols[c]} onclick={() => (cols[c] = !cols[c])} disabled={c === "word"}>{t(`ex.col.${c}`)}</button>
          {/each}
        </div>
        {#if fmt === "excel"}
          <label class="row hint" style="margin-top:4px;cursor:pointer">
            <span class="switch"><input type="checkbox" bind:checked={progressCols} /><span class="track"></span></span>{t("ex.progressCols")}
          </label>
        {/if}
      </div>
    {/if}

    {#if fmt === "pdf"}
      <div class="row" style="gap:18px;flex-wrap:wrap">
        <div class="field">
          <span class="label">{t("ex.orientation")}</span>
          <div class="seg">
            <button class:on={!landscape} onclick={() => (landscape = false)}>{t("ex.portrait")}</button>
            <button class:on={landscape} onclick={() => (landscape = true)}>{t("ex.landscape")}</button>
          </div>
        </div>
        <div class="field">
          <span class="label">{t("ex.color")}</span>
          <div class="row">
            {#each COLORS as c (c.id)}
              <button class="sw" class:on={color === c.id} style="--c:{c.hex}" aria-label={t(`ex.c.${c.id}`)} data-tip={t(`ex.c.${c.id}`)} onclick={() => (color = c.id)}></button>
            {/each}
          </div>
        </div>
      </div>
    {/if}
  </div>

  {#snippet footer()}
    <span class="hint grow">{t("ex.count", { n: fmtNum(words.length) })}</span>
    {#if savedPath && inTauri}
      <button class="btn btn-ghost" onclick={() => api.openPath(savedPath)}><FolderOpen />{t("ex.open")}</button>
    {/if}
    <button class="btn" onclick={close} disabled={busy}>{t("common.close")}</button>
    <button class="btn btn-primary" onclick={go} disabled={busy || !words.length}>
      {#if busy}<LoaderCircle class="spin" />{t("ex.working")}{:else}<Download />{t("ex.go")}{/if}
    </button>
  {/snippet}
</Modal>

<style>
  .fmts { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .fmt {
    display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 14px 8px; border-radius: 10px; cursor: default;
    border: 1px solid var(--border-strong); background: var(--btn-grad); color: var(--text-secondary); transition: all 0.16s var(--ease);
  }
  .fmt :global(svg) { width: 22px; height: 22px; margin-bottom: 2px; }
  .fmt strong { font-size: 12.5px; color: var(--text-primary); font-weight: 600; text-align: center; }
  .fmt span { font-size: 11px; color: var(--text-muted); }
  .fmt:hover { border-color: var(--accent); }
  .fmt.on { border-color: var(--accent); background: var(--accent-soft); color: var(--accent-text); }
  .sw { width: 24px; height: 24px; border-radius: 50%; border: 2px solid transparent; background: var(--c); cursor: default; box-shadow: inset 0 0 0 2px var(--bg-elevated); transition: transform 0.15s; }
  .sw:hover { transform: scale(1.1); }
  .sw.on { border-color: var(--c); }
</style>
