/**
 * Synchronisation of the desktop app, off until the user sets it up in Settings. When on: at the start,
 * a moment after every change, when the window comes to the front and every two minutes.
 */
import { api, inTauri, mutations, win } from "./api";
import { app, reloadPrefs, reloadStats, reloadWords, toast } from "./store.svelte";
import { t } from "./i18n/index.svelte";
import { begin, Brake, compare, DesktopStore, peek, run, type Compared, type Tools, type Way } from "./sync-link";
import { AccountChanged, waiting, type Rpc } from "../web/sync-core";

export type Phase = "off" | "login" | "choose" | "on";
export const sync = $state({
  phase: "off" as Phase,
  host: "", email: "", uid: "",
  state: "idle" as "idle" | "busy" | "offline" | "error" | "update" | "brake",
  /** the last attempt worked */
  confirmed: false,
  error: "",
  waiting: 0,
  rejected: 0,
  at: "",
  /** how many words another device wants to delete here */
  brake: 0,
});

const store = new DesktopStore({
  load: (known) => api.syncLoad(known),
  save: (known, changes, safety) => api.syncSave(known, changes, safety),
});
const rpc: Rpc = async <T>(fn: string, args: Record<string, unknown>) => {
  const text = await api.syncRpc(fn, JSON.stringify(args));
  return (text ? JSON.parse(text) : null) as T;
};
const tools: Tools = { rpc, newId: () => crypto.randomUUID(), now: () => new Date().toISOString(), onChange: () => show() };

/* ------------------------------------------------------------------ the screen */

let shower: ReturnType<typeof setTimeout> | undefined;
/** something came from another device: the pages show it */
function show() {
  clearTimeout(shower);
  shower = setTimeout(async () => {
    for (let i = 0; i < 5; i++) {
      const before = mutations.n;
      await Promise.all([reloadWords(), reloadStats(), reloadPrefs()]).catch(() => {});
      if (mutations.n === before) return; // else: the user changed something while it was being read
    }
  }, 60);
}

async function count() {
  const r = await store.update((s) => ({ w: waiting(s), r: Object.keys((s.kv.get("rejected") ?? {}) as object).length, at: String(s.kv.get("syncedAt") ?? "") }));
  sync.waiting = r.w; sync.rejected = r.r; sync.at = r.at;
}

/** `keep`: what the last attempt showed stays on the screen */
export async function refreshStatus(keep = false) {
  const s = await api.syncStatus();
  const was = sync.phase;
  Object.assign(sync, { phase: s.phase, host: s.host, email: s.email, uid: s.uid });
  if (s.phase !== was && !keep) { sync.state = "idle"; sync.error = ""; sync.confirmed = false; sync.brake = 0; }
  return s.phase;
}

/* ------------------------------------------------------------------ running */

let running: Promise<void> | null = null;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let failures = 0;

const text = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function failed(e: unknown) {
  const m = text(e);
  sync.confirmed = false;
  if (e instanceof Brake) { sync.state = "brake"; sync.brake = e.n; return; }
  if (m === "SIGNED_OUT" || e instanceof AccountChanged) { await refreshStatus().catch(() => {}); if (sync.phase === "on") { sync.state = "error"; sync.error = t("sy.err.account"); } return; }
  if (m === "NEEDS_UPDATE") { sync.state = "update"; return; }
  if (m === "OFFLINE") sync.state = "offline";
  else { sync.state = "error"; sync.error = m.replace(/^SERVER:/, "") || t("sy.err.server"); }
  failures++;
  // tried again on its own: after 5 s, 10 s, 20 s … at most 5 minutes
  later(Math.min(300_000, 5000 * 2 ** Math.min(6, failures - 1)));
}

function work(job: () => Promise<unknown>): Promise<void> {
  clearTimeout(timer);
  running = (async () => {
    try {
      do { again = false; sync.state = "busy"; await job(); job = () => run(store, tools); } while (again);
      Object.assign(sync, { state: "idle", error: "", confirmed: true, brake: 0 });
      failures = 0;
    } catch (e) {
      await failed(e);
    } finally {
      running = null;
      store.allow = false;
      if (sync.phase === "on") await count().catch(() => {});
    }
  })();
  return running;
}

export function syncNow(): Promise<void> {
  if (running) { again = true; return running; }
  // a big deletion waits for the user's answer
  if (sync.phase !== "on" || sync.state === "brake") return Promise.resolve();
  return work(() => run(store, tools));
}
function later(ms = 1500) {
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), ms);
}

/* ------------------------------------------------------------------ what the settings page does */

/** What is here and what is on the web. Changes nothing. */
export async function look(): Promise<Compared> {
  const web = await peek(tools);
  return store.update((s) => compare(s, web));
}

/** The first connection, in the direction the user has chosen. A backup is made first. */
export async function start(way: Way): Promise<boolean> {
  if (running) await running;
  await work(async () => {
    await begin(store, way, sync.uid, tools);
  });
  await refreshStatus(true);
  if (sync.phase === "on") await count().catch(() => {});
  show();
  return sync.confirmed;
}

/** The answer to a big deletion: delete here as well, or put this computer's words on the web again. */
export async function answerBrake(del: boolean) {
  if (running) await running;
  sync.brake = 0;
  store.allow = del;
  await work(() => (del ? run(store, tools) : begin(store, "up", sync.uid, tools)));
}

export async function login(code: string | null, email: string, password: string) {
  await api.syncLogin(code, email, password);
  if ((await refreshStatus()) === "on") void syncNow();
}
export async function logout() {
  clearTimeout(timer);
  if (running) await running;
  clearTimeout(timer);
  await api.syncLogout();
  await refreshStatus();
}

/* ------------------------------------------------------------------ closing */

const LAST = 4000;
/**
 * The window is closed right after the last answer: that answer would stay here until the next start,
 * and the phone would ask the word again. The window goes away at once, the program ends when the rest
 * is sent, at the latest after four seconds (the setup waits six for it).
 */
async function sendBeforeClosing() {
  const w = await win();
  await w?.onCloseRequested(async (e) => {
    if (sync.phase !== "on" || !sync.waiting || !["idle", "busy"].includes(sync.state)) return;
    e.preventDefault();
    try {
      await w.hide();
      await Promise.race([syncNow(), new Promise((r) => setTimeout(r, LAST))]);
      if (await w.isVisible()) return; // opened again meanwhile
    } catch { /* closing is what counts */ }
    await w.destroy();
  });
}

/* ------------------------------------------------------------------ start */

export async function initSync() {
  if (!inTauri) return;
  void sendBeforeClosing().catch(() => {});
  mutations.done = (cmd) => {
    if (sync.phase === "off") return;
    if (cmd === "backup_restore" || cmd === "data_reset") {
      const was = sync.phase;
      void refreshStatus().then((p) => { if (was === "on" && p === "choose") toast(t("sy.paused"), "warn", { ms: 9000 }); }).catch(() => {});
      return;
    }
    if (sync.phase !== "on") return;
    sync.waiting = Math.max(1, sync.waiting);
    if (sync.state !== "offline" && sync.state !== "error") later();
  };
  await refreshStatus().catch(() => {});
  if (sync.phase === "on") { await count().catch(() => {}); void syncNow(); }
  window.addEventListener("focus", () => { if (sync.phase === "on") later(400); });
  window.addEventListener("online", () => { failures = 0; if (sync.phase === "on") later(1000); });
  setInterval(() => { if (document.visibilityState === "visible" && app.ready && sync.state === "idle") void syncNow(); }, 120_000);
}
