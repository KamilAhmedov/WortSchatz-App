<script lang="ts">
  import { TriangleAlert, CircleHelp } from "@lucide/svelte";
  import Modal from "./Modal.svelte";
  import { app } from "../lib/store.svelte";
  import { t } from "../lib/i18n/index.svelte";

  const req = $derived(app.confirmReq);
  let typed = $state("");
  const okEnabled = $derived(!req?.typeToConfirm || typed.trim().toLocaleUpperCase() === req.typeToConfirm.toLocaleUpperCase());

  function done(v: boolean) {
    const r = app.confirmReq;
    app.confirmReq = null;
    typed = "";
    r?.resolve(v);
  }
</script>

{#if req}
  <Modal width={430} onclose={() => done(false)}>
    <div class="wrap">
      <div class="icon" class:danger={req.danger}>
        {#if req.danger}<TriangleAlert />{:else}<CircleHelp />{/if}
      </div>
      <div class="grow">
        <h3>{req.title}</h3>
        {#if req.text}<p>{req.text}</p>{/if}
        {#if req.typeToConfirm}
          <div class="field" style="margin-top:12px">
            <label for="cf">{t("se.d.resetConfirm", { w: req.typeToConfirm })}</label>
            <input id="cf" class="input" bind:value={typed} autocomplete="off" onkeydown={(e) => e.key === "Enter" && okEnabled && done(true)} />
          </div>
        {/if}
      </div>
    </div>
    {#snippet footer()}
      <button class="btn" onclick={() => done(false)}>{t("common.cancel")}</button>
      <!-- svelte-ignore a11y_autofocus -->
      <button class="btn {req.danger ? 'btn-danger' : 'btn-primary'}" disabled={!okEnabled} autofocus={!req.typeToConfirm} onclick={() => done(true)}>
        {req.ok ?? t("common.done")}
      </button>
    {/snippet}
  </Modal>
{/if}

<style>
  .wrap { display: flex; gap: 14px; align-items: flex-start; padding-top: 4px; }
  .icon { width: 38px; height: 38px; border-radius: 10px; display: grid; place-items: center; background: var(--accent-soft); color: var(--accent-text); flex-shrink: 0; }
  .icon.danger { background: var(--danger-soft); color: var(--danger); }
  .icon :global(svg) { width: 19px; height: 19px; }
  h3 { font-size: 14.5px; font-weight: 600; margin-bottom: 4px; }
  p { color: var(--text-secondary); font-size: 12.5px; line-height: 1.55; }
</style>
