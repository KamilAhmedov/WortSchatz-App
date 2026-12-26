<script lang="ts">
  import { Cloud, CloudOff, CloudUpload, TriangleAlert, RefreshCw } from "@lucide/svelte";
  import { t, fmtNum, fmtDateTime } from "../lib/i18n/index.svelte";
  import { session, syncNow } from "./session.svelte";

  const kind = $derived(session.sync === "error" ? "error" : session.sync === "offline" ? "offline" : session.waiting ? "waiting" : session.confirmed ? "ok" : "busy");
  const text = $derived(session.waiting && kind !== "error" ? t("web.sync.waiting", { n: fmtNum(session.waiting) }) : t(`web.sync.${kind}`));
</script>

<button class="sync {kind}" onclick={() => syncNow()} title={session.at ? t("web.sync.last", { d: fmtDateTime(session.at) }) : ""}>
  {#if kind === "error"}<TriangleAlert />{:else if kind === "offline"}<CloudOff />{:else if session.sync === "busy" && (session.waiting || kind === "busy")}<RefreshCw class="spin" />{:else if kind === "waiting"}<CloudUpload />{:else}<Cloud />{/if}{text}
</button>

<style>
  .sync { display: inline-flex; align-items: center; gap: 5px; border: none; background: none; color: inherit; cursor: default; font-size: inherit; padding: 2px 4px; border-radius: 4px; }
  .sync:hover { color: var(--text-primary); background: var(--bg-hover); }
  .error { color: var(--danger); }
  .offline { color: var(--amber); }
</style>
