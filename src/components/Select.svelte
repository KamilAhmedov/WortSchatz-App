<script lang="ts" module>
  export interface Opt<T> {
    value: T;
    label: string;
    /** a second, quieter line */
    hint?: string;
  }
</script>

<script lang="ts" generics="V extends string | number">
  /* The app's own drop-down (LernKern's dk-select): a flat trigger like the inputs and
     a floating menu instead of the operating system's list. The menu lives on <body>,
     so dialogs and scroll areas never clip it, and opens upwards when there is no room. */
  import { ChevronDown, Check } from "@lucide/svelte";
  import { tick } from "svelte";
  import { isPhone } from "../lib/platform";
  import { layer } from "../lib/layers.svelte";

  let {
    value = $bindable(),
    options,
    onchange,
    disabled = false,
    size = "md",
    prefix = "",
    title = "",
    id,
    minWidth = 180,
    class: cls = "",
  }: {
    value: V;
    options: Opt<V>[];
    onchange?: (v: V) => void;
    disabled?: boolean;
    size?: "sm" | "md";
    /** shown before the chosen label, e.g. "Article:" */
    prefix?: string;
    title?: string;
    id?: string;
    minWidth?: number;
    class?: string;
  } = $props();

  let open = $state(false);
  let active = $state(0);
  let trigger: HTMLButtonElement | undefined = $state();
  let menu: HTMLDivElement | undefined = $state();
  let pos = $state({ left: 0, top: 0, width: 0, maxH: 300, up: false });

  const current = $derived(options.find((o) => o.value === value));

  function place() {
    if (!trigger) return;
    const r = trigger.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 8;
    const above = r.top - 8;
    const want = Math.min(320, options.length * 32 + 10);
    const up = below < Math.min(want, 200) && above > below;
    const width = Math.max(r.width, minWidth);
    const left = Math.min(r.left, window.innerWidth - width - 8);
    pos = { left: Math.max(8, left), top: up ? r.top - 4 : r.bottom + 4, width, maxH: Math.max(120, Math.min(320, up ? above : below)), up };
  }

  async function show() {
    if (disabled || open) return;
    place();
    active = Math.max(0, options.findIndex((o) => o.value === value));
    open = true;
    await tick();
    menu?.querySelector<HTMLElement>(".o.act")?.scrollIntoView({ block: "nearest" });
  }
  function hide(focus = true) {
    open = false;
    if (focus) trigger?.focus();
  }
  function choose(o: Opt<V>) {
    hide();
    if (o.value === value) return;
    value = o.value;
    onchange?.(o.value);
  }

  function move(d: number) {
    active = (active + d + options.length) % options.length;
    tick().then(() => menu?.querySelector<HTMLElement>(".o.act")?.scrollIntoView({ block: "nearest" }));
  }

  function key(e: KeyboardEvent) {
    // the drop-down owns these keys while it is open: a dialog around it must not close
    if (!open) {
      if (["Enter", " ", "ArrowDown", "ArrowUp", "F4"].includes(e.key) || (e.altKey && e.key === "ArrowDown")) {
        e.preventDefault();
        e.stopPropagation();
        show();
      }
      return;
    }
    e.stopPropagation();
    if (e.key === "Escape" || e.key === "Tab") { if (e.key === "Escape") e.preventDefault(); hide(e.key === "Escape"); }
    else if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
    else if (e.key === "Home") { e.preventDefault(); active = 0; move(0); }
    else if (e.key === "End") { e.preventDefault(); active = options.length - 1; move(0); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (options[active]) choose(options[active]); }
    else if (e.key.length === 1) {
      // jump to the next option starting with the typed letter
      const ch = e.key.toLocaleLowerCase();
      const n = options.length;
      for (let i = 1; i <= n; i++) {
        const j = (active + i) % n;
        if (options[j].label.toLocaleLowerCase().startsWith(ch)) { active = j; move(0); break; }
      }
    }
  }

  layer(() => open, () => hide(false));
  $effect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      if (isPhone()) return; // the shade below takes that tap, so it does not hit what lies under it
      const t = e.target as Node;
      if (!menu?.contains(t) && !trigger?.contains(t)) hide(false);
    };
    // the page moved under the menu: close rather than float in the wrong place
    const away = (e: Event) => { if (!menu?.contains(e.target as Node)) moved(); };
    const blur = () => hide(false);
    // on a phone the tap that opened it also puts the keyboard away, which moves everything: stay with the field
    const moved = () => (isPhone() ? place() : hide(false));
    window.addEventListener("mousedown", outside, true);
    window.addEventListener("scroll", away, true);
    window.addEventListener("resize", moved);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("mousedown", outside, true);
      window.removeEventListener("scroll", away, true);
      window.removeEventListener("resize", moved);
      window.removeEventListener("blur", blur);
    };
  });

  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return { destroy: () => node.remove() };
  }
</script>

<button
  bind:this={trigger}
  {id}
  type="button"
  class="sel-trigger {size} {cls}"
  class:open
  {disabled}
  data-tip={open ? null : title || null}
  aria-label={title || undefined}
  aria-haspopup="listbox"
  aria-expanded={open}
  onclick={() => (open ? hide() : show())}
  onkeydown={key}
>
  <span class="val">{#if prefix}<span class="pre">{prefix}</span>{/if}{current?.label ?? ""}</span>
  <ChevronDown class="chev" />
</button>

{#if open}
  {#if isPhone()}
    <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
    <div class="sel-shade" use:portal onclick={() => hide(false)}></div>
  {/if}
  <div
    bind:this={menu}
    use:portal
    class="sel-menu"
    class:up={pos.up}
    role="listbox"
    tabindex="-1"
    style="left:{pos.left}px;{pos.up ? `bottom:${window.innerHeight - pos.top}px` : `top:${pos.top}px`};min-width:{pos.width}px;max-height:{pos.maxH}px"
  >
    {#each options as o, i (o.value)}
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <div
        class="o"
        class:act={i === active}
        class:on={o.value === value}
        role="option"
        tabindex="-1"
        aria-selected={o.value === value}
        onmouseenter={() => (active = i)}
        onmousedown={(e) => e.preventDefault()}
        onclick={() => choose(o)}
      >
        <span class="ol">
          <span class="ot">{o.label}</span>
          {#if o.hint}<span class="oh">{o.hint}</span>{/if}
        </span>
        {#if o.value === value}<Check class="ok" />{/if}
      </div>
    {/each}
  </div>
{/if}

<style>
  .sel-trigger {
    display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; min-width: 0;
    height: 32px; padding: 0 8px 0 10px; border: none; border-radius: var(--r);
    background: var(--bg-input); box-shadow: inset 0 0 0 1px var(--border-strong);
    color: var(--text-primary); font: inherit; font-size: 14px; text-align: left; cursor: default;
    transition: box-shadow 0.12s ease, background 0.12s ease;
  }
  .sel-trigger.sm { height: 28px; font-size: 13px; padding: 0 6px 0 9px; }
  .sel-trigger:hover:not(:disabled) { background: var(--bg-hover); }
  .sel-trigger:focus-visible, .sel-trigger.open { outline: none; box-shadow: inset 0 0 0 1px var(--accent), 0 0 0 3px var(--accent-ring); }
  .sel-trigger:disabled { opacity: 0.55; }
  .val { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pre { color: var(--text-muted); margin-right: 4px; }
  .sel-trigger :global(.chev) { width: 14px; height: 14px; flex-shrink: 0; color: var(--text-muted); transition: transform 0.15s ease; }
  .sel-trigger.open :global(.chev) { transform: rotate(180deg); }

  .sel-menu {
    position: fixed; z-index: 2000; display: flex; flex-direction: column; gap: 1px; padding: 4px; overflow-y: auto;
    background: var(--bg-elevated); border-radius: 8px; box-shadow: var(--shadow-lg);
    font-family: var(--font-ui); max-width: min(420px, calc(100vw - 16px));
    animation: selIn 0.12s cubic-bezier(0.16, 1, 0.3, 1);
  }
  .sel-shade { position: fixed; inset: 0; z-index: 1999; background: rgba(0, 0, 0, 0.32); }
  .sel-menu.up { animation-name: selUp; }
  @keyframes selIn { from { opacity: 0; transform: translateY(-4px); } }
  @keyframes selUp { from { opacity: 0; transform: translateY(4px); } }
  .o {
    display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 30px; padding: 4px 8px;
    border-radius: 5px; font-size: 14px; color: var(--text-primary); cursor: default; flex-shrink: 0;
  }
  .o.act { background: var(--bg-hover); }
  .o.on .ot { font-weight: 600; }
  .ol { display: flex; flex-direction: column; min-width: 0; }
  .ot, .oh { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .oh { font-size: 12px; color: var(--text-muted); }
  .o :global(.ok) { width: 15px; height: 15px; flex-shrink: 0; color: var(--accent-text); }
</style>
