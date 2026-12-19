<script lang="ts">
  /* Only visible to the printer (WebView2 PrintToPdf): an A4 word list. */
  import { printJob } from "../lib/print.svelte";
  import { catName } from "../lib/i18n/index.svelte";
  import type { Word } from "../lib/types";

  function cell(w: Word, key: string) {
    switch (key) {
      case "article": return w.article === "none" ? "" : w.article;
      case "word": return w.word;
      case "translation": return w.translation;
      case "grammarInfo": return w.grammarInfo;
      case "category": return w.category.map(catName).join(", ");
      case "sentence": return w.sentence;
      default: return "";
    }
  }
</script>

{#if printJob && printJob.words.length}
  <div class="print-root" style="--pc:{printJob.color}">
    <header>
      <h1>{printJob.title}</h1>
      <p>{printJob.meta}</p>
    </header>
    <table>
      <thead>
        <tr>{#each printJob.columns as c (c.key)}<th class="c-{c.key}">{c.header}</th>{/each}</tr>
      </thead>
      <tbody>
        {#each printJob.words as w (w.id)}
          <tr>
            {#each printJob.columns as c (c.key)}
              <td class="c-{c.key}">
                {#if c.key === "article"}
                  {#if w.article !== "none"}<span class="a {w.article}">{w.article}</span>{/if}
                {:else if c.key === "word"}
                  <b>{w.word}</b>
                {:else}
                  {cell(w, c.key)}
                {/if}
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
    <footer>{printJob.footer}</footer>
  </div>
{/if}

<style>
  @page { size: A4; margin: 14mm 12mm 14mm; }
  .print-root { font-family: "Segoe UI", Arial, sans-serif; color: #15171c; background: #fff; font-size: 10pt; }
  header { border-bottom: 2.5pt solid var(--pc); padding-bottom: 8pt; margin-bottom: 10pt; }
  h1 { font-size: 18pt; font-weight: 700; color: #15171c; letter-spacing: -0.01em; }
  header p { color: #6b7280; font-size: 9pt; margin-top: 2pt; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
  th { text-align: left; font-size: 8pt; text-transform: uppercase; letter-spacing: 0.05em; color: #fff; background: var(--pc); padding: 5pt 6pt; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  td { padding: 5pt 6pt; border-bottom: 0.6pt solid #e5e7eb; vertical-align: top; line-height: 1.35; }
  tbody tr:nth-child(even) td { background: #f6f8fb; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .c-article { width: 34pt; }
  .c-word { width: 20%; }
  .c-sentence { width: 34%; color: #374151; font-style: italic; }
  .c-grammarInfo, .c-category { color: #4b5563; font-size: 9pt; }
  .a { font-weight: 700; font-size: 9pt; }
  .a.der { color: #2c7fe0; }
  .a.die { color: #dc3c4a; }
  .a.das { color: #1f9a6c; }
  footer { margin-top: 12pt; font-size: 8pt; color: #9ca3af; text-align: right; }
</style>
