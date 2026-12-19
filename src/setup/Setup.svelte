<script lang="ts">
  import { X, Minus, FolderOpen, Check, LoaderCircle, CircleAlert, ShieldCheck, Rocket, Trash2, Database } from "@lucide/svelte";
  import { onMount } from "svelte";
  import { TEXTS, detect, type SLang } from "./texts";

  interface Info {
    mode: "install" | "uninstall";
    version: string;
    default_dir: string;
    existing_dir: string | null;
    existing_version: string | null;
    running: boolean;
    data_dir: string;
    size_mb: number;
    theme: string;
    lang: string | null;
  }

  let invoke: (<T>(c: string, a?: Record<string, unknown>) => Promise<T>) | null = null;
  let info = $state<Info | null>(null);
  let lang = $state<SLang>(detect());
  let phase = $state<"start" | "work" | "done" | "error">("start");
  let dir = $state("");
  let desktop = $state(true);
  let startMenu = $state(true);
  let wipe = $state(false);
  let steps = $state<string[]>([]);
  let error = $state("");
  let exe = $state("");
  let running = $state(false);
  let closing = $state(false);
  const T = $derived(TEXTS[lang]);
  const isUn = $derived(info?.mode === "uninstall");

  function fill(s: string, v: Record<string, string | number>) {
    return s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));
  }
  function errText(e: unknown) {
    const m = e instanceof Error ? e.message : String(e);
    if (m === "RUNNING") return T.running;
    if (m === "NOT_ABSOLUTE") return T.notAbsolute;
    if (m === "NOT_INSTALLED") return T.notInstalled;
    return m;
  }

  onMount(async () => {
    const core = await import("@tauri-apps/api/core");
    invoke = core.invoke as typeof invoke;
    const ev = await import("@tauri-apps/api/event");
    ev.listen<string>("setup-step", (e) => (steps = [...steps, e.payload]));
    try {
      info = await invoke!<Info>("setup_info");
      document.documentElement.dataset.theme = info.theme === "light" ? "light" : "dark";
      lang = detect(info.lang);
      dir = info.existing_dir ?? info.default_dir;
      running = info.running;
    } catch (e) {
      error = errText(e);
      phase = "error";
    }
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    getCurrentWindow().show();
  });

  // keep watching: the warning goes away as soon as the user closes WortSchatz themself
  $effect(() => {
    // read info and phase first: they are what re-runs this (invoke is a plain variable)
    if (!info || phase !== "start" || !invoke) return;
    const id = setInterval(async () => { running = await invoke!<boolean>("setup_running").catch(() => false); }, 1500);
    return () => clearInterval(id);
  });

  async function browse() {
    const p = await invoke!<string | null>("setup_browse", { current: dir, title: T.browse });
    if (p) dir = p;
  }
  async function go() {
    phase = "work";
    steps = [];
    error = "";
    closing = running;
    try {
      if (isUn) await invoke!("setup_uninstall", { wipeSettings: wipe, closeApp: closing });
      else exe = await invoke!<string>("setup_install", { dir, desktop, startMenu, lang, closeApp: closing });
      phase = "done";
    } catch (e) {
      error = errText(e);
      phase = "error";
    }
  }
  const quit = () => invoke?.("setup_quit");
  const launch = () => invoke?.("setup_launch", { exe });
  const minimize = async () => (await import("@tauri-apps/api/window")).getCurrentWindow().minimize();
  const ORDER = $derived([...(closing ? ["close"] : []), ...(isUn ? ["shortcuts", "register", "files"] : ["copy", "shortcuts", "register"])]);
  const runBox = $derived(running ? T.runTitle : "");
</script>

<div class="win">
  <header data-tauri-drag-region>
    <img src="/logo.svg" alt="" width="20" height="20" />
    <span data-tauri-drag-region>{isUn ? T.utitle : T.title}</span>
    <span class="grow" data-tauri-drag-region></span>
    <button class="wb" aria-label="_" onclick={minimize}><Minus /></button>
    <button class="wb x" aria-label="×" onclick={quit} disabled={phase === "work"}><X /></button>
  </header>

  <div class="body">
    <aside>
      <img src="/logo.svg" alt="" width="100" height="100" class="logo" />
      <strong>WortSchatz</strong>
      <span class="hint">{info?.version ?? ""}</span>
    </aside>

    <main>
      {#if !info && phase !== "error"}
        <div class="center"><LoaderCircle class="spin" /></div>
      {:else if phase === "start" && info}
        <div class="anim-up col">
          <h1>{isUn ? T.uhello : T.hello}</h1>
          <p class="sub">{isUn ? T.uhelloSub : T.helloSub}</p>
          {#if isUn}
            <div class="alert ok"><ShieldCheck /><div><strong>{T.keep}</strong><p class="hint">{T.keepHint}</p><code>{info.data_dir}</code></div></div>
            <label class="tog"><span class="switch"><input type="checkbox" bind:checked={wipe} /><span class="track"></span></span><span class="txt"><strong>{T.wipe}</strong><span class="hint">{T.wipeHint}</span></span></label>
          {:else}
            {#if info.existing_dir}
              <div class="alert info"><CircleAlert /><div>{info.existing_version && info.existing_version !== info.version ? fill(T.update, { v: info.existing_version, n: info.version }) : T.reinstall}<code class="where">{info.existing_dir}</code></div></div>
            {/if}
            <div class="seg langs">
              {#each [["tr", "Türkçe"], ["az", "Azərbaycanca"], ["de", "Deutsch"], ["en", "English"], ["ru", "Русский"]] as [id, name] (id)}
                <button class:on={lang === id} onclick={() => (lang = id as SLang)}>{name}</button>
              {/each}
            </div>
            {#if !info.existing_dir}
              <!-- an update goes where the app already is: the folder is shown in the note above instead -->
              <div class="field">
                <span class="label">{T.dir}</span>
                <div class="row"><input class="input grow" bind:value={dir} spellcheck="false" /><button class="btn" onclick={browse}><FolderOpen />{T.change}</button></div>
              </div>
            {/if}
            <div class="row opts">
              <label class="tog"><span class="switch"><input type="checkbox" bind:checked={desktop} /><span class="track"></span></span><strong>{T.desktop}</strong></label>
              <label class="tog"><span class="switch"><input type="checkbox" bind:checked={startMenu} /><span class="track"></span></span><strong>{T.startMenu}</strong></label>
            </div>
            <div class="data"><Database /><div><strong>{T.data}</strong><code>{info.data_dir}</code><span class="hint">{T.dataHint} · {fill(T.size, { n: info.size_mb })}</span></div></div>
          {/if}
          {#if runBox}
            <div class="alert warn anim-pop"><CircleAlert /><div><strong>{runBox}</strong><p class="hint">{T.runHint}</p></div></div>
          {/if}
          <div class="acts">
            <button class="btn btn-lg" onclick={quit}>{T.cancel}</button>
            {#if isUn}
              <button class="btn btn-danger btn-lg" onclick={go}><Trash2 />{running ? T.closeUninstall : T.uninstall}</button>
            {:else}
              <button class="btn btn-primary btn-lg" onclick={go} disabled={!dir.trim()}>{running ? (info.existing_dir ? T.closeUpdate : T.closeInstall) : info.existing_dir ? T.updateBtn : T.install}</button>
            {/if}
          </div>
        </div>
      {:else if phase === "work"}
        <div class="anim-up col">
          <h1>{isUn ? T.uninstalling : T.installing}</h1>
          <div class="bar"><i style="width:{Math.min(95, ((steps.length + 0.5) / ORDER.length) * 100)}%"></i></div>
          <ul class="steps">
            {#each ORDER as s, i (s)}
              {@const done = steps.length > i + 1 || (steps.includes(s) && steps[steps.length - 1] !== s)}
              {@const active = steps[steps.length - 1] === s}
              <li class:done class:active>
                {#if done}<Check />{:else if active}<LoaderCircle class="spin" />{:else}<i></i>{/if}
                {T[`s_${s}` as keyof typeof T]}
              </li>
            {/each}
          </ul>
        </div>
      {:else if phase === "done" && info}
        <div class="anim-up col">
          <div class="ok-icon anim-pop"><Check /></div>
          <h1>{isUn ? T.udone : T.done}</h1>
          <p class="sub">{isUn ? T.udoneSub : T.doneSub}</p>
          {#if isUn}<code>{info.data_dir}</code>{/if}
          <div class="acts">
            <button class="btn btn-lg" onclick={quit}>{T.close}</button>
            {#if !isUn}<button class="btn btn-primary btn-lg" onclick={launch}><Rocket />{T.launch}</button>{/if}
          </div>
        </div>
      {:else}
        <div class="anim-up col">
          <h1>{T.failed}</h1>
          <div class="alert bad"><CircleAlert />{error}</div>
          <div class="acts">
            <button class="btn btn-lg" onclick={quit}>{T.close}</button>
            {#if info}<button class="btn btn-primary btn-lg" onclick={() => (phase = "start")}>{T.retry}</button>{/if}
          </div>
        </div>
      {/if}
    </main>
  </div>
</div>

<style>
  .where { display: block; margin-top: 4px; font-size: 11.5px; opacity: 0.85; word-break: break-all; }
  .win { height: 100vh; display: flex; flex-direction: column; background: var(--bg-app); border: 1px solid var(--border); overflow: hidden; }
  header { height: 36px; display: flex; align-items: center; gap: 8px; padding-left: 12px; font-size: 12px; color: var(--text-secondary); flex-shrink: 0; }
  .wb { width: 44px; height: 36px; border: none; background: none; color: var(--text-secondary); cursor: default; display: grid; place-items: center; }
  .wb :global(svg) { width: 15px; height: 15px; }
  .wb:hover:not(:disabled) { background: var(--bg-hover); }
  .wb.x:hover:not(:disabled) { background: #e81123; color: #fff; }
  .body { flex: 1; display: flex; min-height: 0; }
  aside { width: 210px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; background: var(--bg-sidebar); border-right: 1px solid var(--border); }
  aside strong { font-family: var(--font-display); font-size: 18px; margin-top: 8px; }
  .logo { border-radius: 20px; }
  main { flex: 1; padding: 26px 32px 22px; overflow-y: auto; display: flex; flex-direction: column; }
  .col { display: flex; flex-direction: column; gap: 14px; flex: 1; }
  .center { flex: 1; display: grid; place-items: center; }
  h1 { font-family: var(--font-display); font-size: 22px; font-weight: 700; letter-spacing: -0.02em; }
  .sub { color: var(--text-secondary); font-size: 13px; line-height: 1.55; margin-top: -6px; }
  .langs { align-self: flex-start; }
  .opts { gap: 28px; }
  .tog { display: flex; align-items: flex-start; gap: 10px; cursor: default; font-size: 13px; }
  .tog strong { font-weight: 500; line-height: 18px; }
  .tog .txt { display: flex; flex-direction: column; gap: 2px; }
  .data { display: flex; gap: 10px; padding: 10px 12px; border-radius: 9px; background: var(--bg-hover); font-size: 12.5px; }
  .data > :global(svg) { width: 16px; height: 16px; color: var(--sage); margin-top: 2px; flex-shrink: 0; }
  .data div { display: flex; flex-direction: column; gap: 2px; }
  code { font-family: var(--font-mono); font-size: 11.5px; color: var(--text-secondary); word-break: break-all; }
  .acts { margin-top: auto; display: flex; justify-content: flex-end; gap: 8px; padding-top: 10px; }
  .steps { list-style: none; display: flex; flex-direction: column; gap: 10px; font-size: 13px; color: var(--text-muted); }
  .steps li { display: flex; align-items: center; gap: 10px; }
  .steps li :global(svg) { width: 16px; height: 16px; }
  .steps li i { width: 8px; height: 8px; border-radius: 50%; background: var(--border-strong); margin: 0 4px; }
  .steps li.active { color: var(--text-primary); font-weight: 600; }
  .steps li.done { color: var(--sage); }
  .ok-icon { width: 54px; height: 54px; border-radius: 50%; display: grid; place-items: center; background: var(--sage-soft); color: var(--sage); }
  .ok-icon :global(svg) { width: 28px; height: 28px; }
  .alert p { margin: 3px 0; }
</style>
