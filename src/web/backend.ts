/** Answers the same commands as the desktop app's Rust side, for the browser. */
import type { BackupInfo, KeyState, Prefs, Word } from "../lib/types";
import { Local, uuid } from "./local";
import { data, flush, rpc, syncNow, touched } from "./session.svelte";
import type { State } from "./sync-core";

type Args = Record<string, any>;

let changes = 0;
/** counts what was changed here: a reload that ran at the same time is repeated */
export const changeCount = () => changes;

/** reads and changes the local copy; what changed is sent a moment later */
async function change<T>(fn: (l: Local, s: State) => T): Promise<T> {
  changes++;
  const out = await data((s) => fn(new Local(s), s));
  changes++;
  touched();
  return out;
}
const read = <T>(fn: (l: Local, s: State) => T) => data((s) => fn(new Local(s), s));

/* ------------------------------------------------------------------ settings of this browser */

const PREFS = "ws-prefs";
function prefs(): Prefs {
  try { return JSON.parse(localStorage.getItem(PREFS) ?? "{}"); } catch { return {}; }
}
async function prefsRead(): Promise<Prefs> {
  const p: Prefs = { welcomeDone: true, ...prefs() };
  // the review frequency belongs to the account, not to the browser
  const srs = await read((_l, s) => s.kv.get("srs")).catch(() => undefined);
  if (srs) p.srs = srs as Prefs["srs"]; else delete p.srs;
  return p;
}
async function prefsWrite(patch: Partial<Prefs>) {
  const { srs, ...rest } = patch;
  if (srs) await change((_l, s) => { s.kv.set("srs", JSON.parse(JSON.stringify(srs))); s.kv.set("srsAt", new Date().toISOString()); });
  if (Object.keys(rest).length) localStorage.setItem(PREFS, JSON.stringify({ ...prefs(), ...rest }));
  return prefsRead();
}

/* ------------------------------------------------------------------ AI: straight from the browser to the service */

// the names the previous web version used, so nobody has to enter a key again
const KEYS: Record<string, string> = { gemini: "geminiApiKey", groq: "groqApiKey", elevenlabs: "elevenLabsApiKey" };
const BASE: Record<string, string> = {
  gemini: "https://generativelanguage.googleapis.com/v1beta/",
  groq: "https://api.groq.com/openai/v1/",
  elevenlabs: "https://api.elevenlabs.io/v1/",
};
const getKey = (s: string) => { try { return (localStorage.getItem(KEYS[s]) ?? "").trim(); } catch { return ""; } };
export const forgetKeys = () => { for (const k of Object.values(KEYS)) localStorage.removeItem(k); };
const keyStates = (): KeyState[] =>
  Object.keys(KEYS).map((service) => {
    const k = getKey(service);
    return { service: service as KeyState["service"], set: !!k, masked: k.length > 10 ? `${k.slice(0, 4)}…${k.slice(-4)}` : k ? "••••" : "" };
  });

async function aiRequest(req: Args) {
  const base = BASE[req.service], path = String(req.path ?? "");
  if (!base || !path || path.length > 300 || /\.\.|\/\/|^\//.test(path) || !/^[\w/\-.:?=&%]+$/.test(path)) throw new Error("BAD_REQUEST");
  const key = String(req.key ?? "").trim() || getKey(req.service);
  if (!key) throw new Error("NO_KEY");
  const get = String(req.method ?? "POST").toUpperCase() === "GET";
  const headers: Record<string, string> = req.service === "gemini" ? { "x-goog-api-key": key } : req.service === "groq" ? { Authorization: `Bearer ${key}` } : { "xi-api-key": key };
  if (!get) headers["Content-Type"] = "application/json";
  if (req.binary) headers.Accept = "audio/mpeg";
  const c = new AbortController();
  const timer = setTimeout(() => c.abort(), Math.min(180, Math.max(5, Number(req.timeoutSecs) || 90)) * 1000);
  try {
    const r = await fetch(base + path, { method: get ? "GET" : "POST", headers, body: get ? undefined : JSON.stringify(req.body ?? {}), signal: c.signal, referrerPolicy: "no-referrer", credentials: "omit" });
    const limits: Record<string, string> = {};
    r.headers.forEach((v, k) => { if (k.startsWith("x-ratelimit-") || k === "retry-after") limits[k] = v.slice(0, 40); });
    let body: string;
    if (req.binary && r.status < 300) {
      const b = new Uint8Array(await r.arrayBuffer());
      let s = "";
      for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
      body = btoa(s);
    } else body = await r.text();
    return { status: r.status, body, limits };
  } catch (e) {
    throw new Error("NET:" + (e instanceof Error ? e.message : String(e)));
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ files */

const picked = new Map<string, File>();
function pickOpen(): Promise<string | null> {
  return new Promise((ok) => {
    const i = document.createElement("input");
    i.type = "file";
    // Android greys out files whose kind is not named here, and it has several names for CSV
    i.accept = ".xlsx,.xlsm,.csv,.tsv,.txt,text/csv,text/plain,text/comma-separated-values,application/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    // iPhones may forget an input that is not part of the page
    i.style.display = "none";
    document.querySelectorAll("input[data-pick]").forEach((x) => x.remove());
    i.dataset.pick = "";
    document.body.append(i);
    i.onchange = () => {
      const f = i.files?.[0];
      i.remove();
      if (!f) return ok(null);
      picked.clear();
      picked.set(f.name, f);
      ok(f.name);
    };
    i.oncancel = () => { i.remove(); ok(null); };
    i.click();
  });
}
const files = () => import("./files");

function print(name: string, landscape: boolean): Promise<void> {
  return new Promise((ok) => {
    const title = document.title;
    const page = document.createElement("style");
    page.textContent = `@media print { @page { size: A4 ${landscape ? "landscape" : "portrait"}; } }`;
    document.head.append(page);
    document.title = name.replace(/\.pdf$/i, "");
    let over = false;
    const end = () => { if (over) return; over = true; document.title = title; page.remove(); ok(); };
    window.addEventListener("afterprint", end, { once: true });
    window.print();
    // some phone browsers never say that printing is over
    setTimeout(() => window.addEventListener("pointerdown", end, { once: true }), 1000);
  });
}

/* ------------------------------------------------------------------ commands */

const COMMANDS: Record<string, (a: Args) => unknown> = {
  app_info: () => read((_l, s) => ({
    version: __WS_VERSION__, dataDir: "", dbFile: "", dbSize: 0, prefsFile: "", keysFile: "", backupsDir: "", webviewDir: "", exe: "", installed: true,
    words: s.words.size, days: s.stats.size, stories: s.stories.size,
  })),
  prefs_read: prefsRead,
  prefs_write: (a) => prefsWrite(a.patch),
  startup_link: () => null,

  words_all: () => read((l) => l.all()),
  word_add: (a) => change((l) => l.add(a.input, true)),
  word_update: (a) => change((l) => l.update(a.id, a.patch)),
  words_update: (a) => change((l) => (a.ids as string[]).map((id) => l.update(id, a.patch))),
  words_delete: (a) => change((l) => l.remove(a.ids)),
  word_review: (a) => change((l) => l.review(a.id, a.patch, a.failed)),
  word_review_undo: (a) => change((l) => l.undoReview(a.id, a.before, a.day)),
  word_bump_mistakes: (a) => change((l) => l.bumpMistakes(a.id, a.delta)),

  stats_daily: () => read((_l, s) => [...s.stats.values()].sort((a, b) => (a.date < b.date ? -1 : 1))),
  stats_bump: (a) => change((l) => l.bumpDay(a.review, a.practice, 0)),
  highscores: () => read((_l, s) => [...s.scores.values()]),
  highscore_save: (a) => change((l) => l.saveScore(a.mode, a.score, a.combo)),
  stories_list: () => read((_l, s) => [...s.stories.values()].sort((a, b) => b.id - a.id)),
  story_save: (a) => read((l) => l.saveStory(JSON.parse(JSON.stringify(a.data)))),
  story_delete: (a) => read((_l, s) => void s.stories.delete(String(a.id))),

  ai_keys: keyStates,
  ai_key_set: (a) => {
    const v = String(a.value ?? "").trim();
    if (v) localStorage.setItem(KEYS[a.service], v); else localStorage.removeItem(KEYS[a.service]);
    return keyStates();
  },
  ai_key_reveal: (a) => getKey(a.service),
  ai_request: (a) => aiRequest(a.req),
  net_online: () => navigator.onLine,
  open_url: (a) => void window.open(a.url, "_blank", "noopener"),
  open_path: () => null,

  pick_open: pickOpen,
  pick_save: (a) => a.fileName,
  import_preview: async (a) => {
    const f = picked.get(a.path);
    if (!f) throw new Error("UNSUPPORTED");
    const have = await read((l, s) => ({ words: l.all(), days: new Set(s.stats.keys()) }));
    return (await files()).preview(f, a.owner, have.words, have.days);
  },
  import_commit: (a) => change((l) => l.importRows(a.rows, a.onExisting, a.withProgress)),
  import_stats: (a) => change((l) => l.importStats(a.days)),
  export_excel: async (a) => { const f = await files(); await f.deliver(a.path, f.writeXlsx(a.words as Word[], a.columns, a.sheet) as BlobPart, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"); },
  export_csv: async (a) => { const f = await files(); await f.deliver(a.path, f.writeCsv(a.words as Word[]), "text/csv"); },
  export_pdf: (a) => print(a.path, a.landscape),

  // restore points live on the server, so they also survive a lost phone
  backups_list: async () => (await rpc<{ id: string; kind: BackupInfo["kind"]; words: number; size: number; created: string }[]>("ws_snapshots", {}))
    .map((b): BackupInfo => ({ name: String(b.words), path: b.id, size: b.size, kind: b.kind, tier: "", created: b.created })),
  backup_now: async () => { await flush(); await rpc("ws_snapshot_now", {}); },
  backup_restore: async (a) => { await flush(); await rpc("ws_snapshot_restore", { p_id: a.path }); await syncNow(); },
  backup_delete: (a) => rpc("ws_snapshot_delete", { p_id: a.path }),
  data_health: () => null,
  data_reset: async () => {
    await flush();
    const id = uuid();
    await rpc("ws_upload", { p_upload: id, p_part: 0, p_data: { words: [], stats: [], scores: [] } });
    await rpc("ws_replace", { p_upload: id, p_parts: 1 });
    await data((s) => { s.stories.clear(); s.scores.clear(); s.baseScores.clear(); });
    await syncNow();
  },
};

export async function webCall<T>(cmd: string, args: Args = {}): Promise<T> {
  const f = COMMANDS[cmd];
  if (!f) throw new Error("web: " + cmd);
  const out = (await f(args)) as T;
  // the page gets its own copy: it may change what it shows, never the stored data
  return out && typeof out === "object" ? structuredClone(out) : out;
}

