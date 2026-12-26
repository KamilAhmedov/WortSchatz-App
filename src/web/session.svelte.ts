/**
 * Who is signed in, and the automatic synchronisation: at the start, a moment after every change,
 * when the page comes back into view, when the connection returns, and once a minute.
 */
import { createClient, isAuthRetryableFetchError, type SupabaseClient } from "@supabase/supabase-js";
import { AccountChanged, State, TABLES, syncAll, waiting, type Rpc, type Store } from "./sync-core";
import { IdbStore, dbName, openDb } from "./idb";
import { uuid } from "./local";

export const URL_ = String(import.meta.env.VITE_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
export const KEY = String(import.meta.env.VITE_SUPABASE_ANON_KEY ?? "").trim();

export const session = $state({
  phase: "loading" as "loading" | "setup" | "login" | "update" | "ready",
  email: "",
  uid: "",
  sync: "idle" as "idle" | "busy" | "offline" | "error",
  /** the last attempt worked: only then may the screen say "synced" */
  confirmed: false,
  error: "",
  waiting: 0,
  rejected: 0,
  at: "",
  /** the browser refuses to keep data (private window, no space) */
  volatile: false,
});

/** A key that must never be in a web page: everybody who opens it could read and change everything. */
export function isSecretKey(k: string): boolean {
  if (k.startsWith("sb_secret_")) return true;
  try {
    return JSON.parse(atob(k.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).role === "service_role";
  } catch {
    return false;
  }
}

let sb: SupabaseClient | null = null;
let store: (Store & { close?: () => void }) | null = null;
let onData: () => void = () => {};
export const setOnData = (f: () => void) => (onData = f);

export class Offline extends Error {}
export class NeedsUpdate extends Error {}
export class SignedOut extends Error {}

const LIMIT = 30_000;
/** a request on a phone can hang for minutes when the network changes: give up and try again later */
const patient: typeof fetch = (input, init) => {
  const c = new AbortController();
  const timer = setTimeout(() => c.abort(), LIMIT);
  init?.signal?.addEventListener("abort", () => c.abort());
  return fetch(input, { ...init, signal: c.signal }).finally(() => clearTimeout(timer));
};

async function ask<T>(fn: string, args: Record<string, unknown>, retry: boolean): Promise<T> {
  const { data, error, status } = await sb!.rpc(fn, args);
  if (!error) return data as T;
  if (error.code === "PGRST202" || error.code === "42883") throw new NeedsUpdate(fn);
  if (status === 401 || error.code === "PGRST301" || error.code === "28000") {
    // the device's clock may be wrong and the pass out of date: fetch a new one and try once more
    if (!retry) throw new Error(error.message);
    const { error: no } = await sb!.auth.refreshSession();
    if (no) throw (no.status ?? 0) >= 400 && (no.status ?? 0) < 500 && no.status !== 429 ? new SignedOut(no.message) : new Offline(no.message);
    return ask<T>(fn, args, false);
  }
  if (!status || /fetch|network|abort|load failed/i.test(error.message)) throw new Offline(error.message);
  throw new Error(error.message);
}
export const rpc: Rpc = <T>(fn: string, args: Record<string, unknown>) => ask<T>(fn, args, true);

class Volatile implements Store {
  private s = new State();
  async update<T>(fn: (s: State) => T) {
    const before = TABLES.map((t) => new Map(this.s[t] as Map<string, unknown>));
    try { return fn(this.s); } catch (e) {
      TABLES.forEach((t, i) => { const m = this.s[t] as Map<string, unknown>; m.clear(); before[i].forEach((v, k) => m.set(k, v)); });
      throw e;
    }
  }
}

export function data<T>(fn: (s: State) => T): Promise<T> {
  if (!store) return Promise.reject(new SignedOut("no account"));
  return store.update(fn);
}

/* ------------------------------------------------------------------ sync */

let running: Promise<void> | null = null;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let failures = 0;
let counter: ReturnType<typeof setTimeout> | undefined;

async function count() {
  const r = await data((s) => ({ w: waiting(s), r: Object.keys((s.kv.get("rejected") ?? {}) as object).length, at: String(s.kv.get("syncedAt") ?? "") }));
  session.waiting = r.w;
  session.rejected = r.r;
  session.at = r.at;
}

async function once() {
  const st = store, uid = session.uid;
  if (!st) return;
  const work = async () => {
    if (st !== store) return;
    session.sync = "busy";
    // both the data and the token must belong to the account this page shows
    const { data: a, error } = await sb!.auth.getSession();
    // an old pass that could not be renewed because there is no connection is not a sign-out
    if (!a.session) throw error && (isAuthRetryableFetchError(error) || !error.status) ? new Offline(error.message) : new SignedOut("no session");
    if (a.session.user.id !== uid) throw new AccountChanged("other account");
    await syncAll(st, rpc, { newId: uuid, now: () => new Date().toISOString(), onChange: () => onData() });
  };
  // one tab at a time
  await (navigator.locks ? navigator.locks.request("ws-sync-" + uid, work) : work());
}

export function syncNow(): Promise<void> {
  clearTimeout(timer);
  if (running) { again = true; return running; }
  if (session.phase !== "ready") return Promise.resolve();
  running = (async () => {
    try {
      do { again = false; await once(); } while (again);
      session.sync = "idle";
      session.error = "";
      session.confirmed = true;
      failures = 0;
    } catch (e) {
      failures++;
      session.confirmed = false;
      if (e instanceof Offline || !navigator.onLine) session.sync = "offline";
      else if (e instanceof NeedsUpdate) session.phase = "update";
      else if (e instanceof SignedOut) await leave();
      else if (e instanceof AccountChanged) location.reload();
      else { session.sync = "error"; session.error = e instanceof Error ? e.message : String(e); }
      // tried again on its own: after 5 s, 10 s, 20 s … at most 5 minutes
      if (session.phase === "ready") later(Math.min(300_000, 5000 * 2 ** Math.min(6, failures - 1)));
    } finally {
      running = null;
      if (store) await count().catch(() => {});
    }
  })();
  return running;
}

export function later(ms = 1200) {
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), ms);
}

/** Something was changed on this device. */
export function touched() {
  session.waiting = Math.max(1, session.waiting);
  clearTimeout(counter);
  counter = setTimeout(() => void count().catch(() => {}), 250);
  // while the network is down the retry above keeps its own pace
  later(session.sync === "offline" ? 5000 : 1200);
}

/** Everything must be on the server first (before a restore or signing out). */
export async function flush() {
  await syncNow();
  if (session.sync !== "idle") throw new Offline("sync");
}

function watch() {
  const wake = () => { if (document.visibilityState === "visible") void syncNow(); };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") wake();
    else if (session.waiting) void syncNow(); // the phone is being put away: send at once
  });
  window.addEventListener("online", () => { failures = 0; void syncNow(); });
  window.addEventListener("focus", () => later(300));
  setInterval(() => { if (document.visibilityState === "visible" && session.sync === "idle") void syncNow(); }, 60_000);
}

/* ------------------------------------------------------------------ account */

let entered = "";
async function enter(uid: string, email: string) {
  if (entered === uid) return;
  entered = uid;
  store?.close?.();
  try {
    const db = new IdbStore(await openDb(uid), uid);
    db.onForeign = () => { onData(); void count().catch(() => {}); };
    store = db;
    await store.update(() => null); // reads everything once: a broken store shows itself here
    session.volatile = false;
  } catch {
    store = new Volatile();
    session.volatile = true;
  }
  session.uid = uid;
  session.email = email;
  await count().catch(() => {});
  session.phase = "ready";
  void syncNow();
  void navigator.storage?.persist?.().catch(() => {});
}

/** The session ended (not the user's wish): the unsent changes stay here for the next sign-in. */
async function leave() {
  store?.close?.();
  store = null;
  await sb!.auth.signOut({ scope: "local" }).catch(() => {});
  // a fresh page: nothing of this account stays on the screen or in memory
  location.reload();
}

/** Who was signed in here last, read without asking the server: the app has to open without internet too. */
function remembered(key: string): { id: string; email: string } | null {
  try {
    const s = JSON.parse(localStorage.getItem(key) ?? "null");
    return s?.refresh_token && typeof s?.user?.id === "string" ? { id: s.user.id, email: String(s.user.email ?? "") } : null;
  } catch {
    return null;
  }
}

export async function start() {
  if (!/^https?:\/\/[^/]+$/.test(URL_) || !KEY || isSecretKey(KEY)) { session.phase = "setup"; return; }
  // the library's own name for it, so people signed in on the previous version stay signed in
  const storageKey = `sb-${new URL(URL_).hostname.split(".")[0]}-auth-token`;
  const user = remembered(storageKey);
  sb = createClient(URL_, KEY, {
    auth: { storageKey, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    global: { fetch: patient },
  });
  if (user) await enter(user.id, user.email);
  else session.phase = "login";
  sb.auth.onAuthStateChange((event, s) => {
    // not awaited: the library waits for this function
    setTimeout(() => {
      if (event === "SIGNED_OUT") { if (session.phase === "ready") void leave(); }
      else if (s && s.user.id !== entered) { if (entered) location.reload(); else void enter(s.user.id, s.user.email ?? ""); }
    }, 0);
  });
  watch();
}

export type LoginProblem = "wrong" | "many" | "confirm" | "offline" | "other";
export async function signIn(email: string, password: string): Promise<LoginProblem | null> {
  try {
    const { data: a, error } = await sb!.auth.signInWithPassword({ email: email.trim(), password });
    if (!error) { await enter(a.user.id, a.user.email ?? ""); return null; }
    if (error.status === 429) return "many";
    if (error.code === "email_not_confirmed") return "confirm";
    if (!error.status || error.status >= 500) return "offline";
    // never says whether the account exists
    return "wrong";
  } catch {
    return "other";
  }
}

/** Signs out and removes this account's data and the AI keys from this browser. */
export async function signOut() {
  const uid = session.uid;
  clearTimeout(timer);
  session.phase = "loading";
  store?.close?.();
  store = null;
  await sb!.auth.signOut({ scope: "local" }).catch(() => {});
  await new Promise((r) => { const d = indexedDB.deleteDatabase(dbName(uid)); d.onsuccess = d.onerror = d.onblocked = () => r(null); });
  location.reload();
}

/** A lost phone: every other device has to sign in again. Returns false when the server was not reached. */
export async function signOutOthers(): Promise<boolean> {
  const { error } = await sb!.auth.signOut({ scope: "others" }).catch((error: unknown) => ({ error }));
  return !error;
}

/** What the desktop app needs to find this server. Only public values; the password is never part of it. */
export function connectionCode(): string {
  const b = btoa(JSON.stringify({ u: URL_, k: KEY }));
  return "WS1-" + b.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
