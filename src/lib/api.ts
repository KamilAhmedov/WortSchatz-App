/**
 * Bridge to the Rust side. Every call goes through `invoke`; in the browser preview
 * (npm run dev, no Tauri) a small in-memory stand-in answers instead, so the screens
 * can be designed and checked without the desktop shell.
 */
import type {
  AppInfo, BackupInfo, DailyStat, Highscore, ImportPreview, ImportResult, ImportRow, KeyState,
  Prefs, ReminderState, Reminders, StatDay, Story, StoryData, Word, WordInput,
} from "./types";
import type { Changes, Data } from "./sync-link";

type InvokeFn = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

export const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** The synchronisation is told about every change made here (and counts them, see sync.svelte.ts). */
export const mutations = { n: 0, done: (_cmd: string) => {} };
const CHANGES = /^(word_(add|update|review|review_undo|bump_mistakes)|words_(update|delete)|stats_bump|highscore_save|import_(commit|stats)|backup_restore|data_reset|prefs_write)$/;

let invokeImpl: InvokeFn | null = null;
async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (__WS_WEB__) return (await import("../web/backend")).webCall<T>(cmd, args);
  if (inTauri) {
    if (!invokeImpl) invokeImpl = (await import("@tauri-apps/api/core")).invoke as InvokeFn;
    if (!CHANGES.test(cmd)) return invokeImpl<T>(cmd, args);
    mutations.n++;
    try {
      return await invokeImpl<T>(cmd, args);
    } finally {
      mutations.n++;
      // of the settings only the review frequency belongs to the account
      if (cmd !== "prefs_write" || "srs" in ((args?.patch ?? {}) as object)) mutations.done(cmd);
    }
  }
  if (__WS_DEMO__) return (await import("./demo")).demoCall<T>(cmd, args ?? {});
  throw new Error("Tauri yok: " + cmd);
}

export const api = {
  appInfo: () => call<AppInfo>("app_info"),
  prefsRead: () => call<Prefs>("prefs_read"),
  prefsWrite: (patch: Partial<Prefs>) => call<Prefs>("prefs_write", { patch }),
  startupLink: () => call<string | null>("startup_link"),

  wordsAll: () => call<Word[]>("words_all"),
  wordAdd: (input: WordInput) => call<Word>("word_add", { input }),
  wordUpdate: (id: string, patch: WordInput) => call<Word>("word_update", { id, patch }),
  wordsUpdate: (ids: string[], patch: WordInput) => call<Word[]>("words_update", { ids, patch }),
  wordsDelete: (ids: string[]) => call<number>("words_delete", { ids }),
  wordReview: (id: string, patch: WordInput, failed: boolean) => call<Word>("word_review", { id, patch, failed }),
  wordReviewUndo: (id: string, before: WordInput, day: string) => call<Word>("word_review_undo", { id, before, day }),
  wordBumpMistakes: (id: string, delta: number) => call<number>("word_bump_mistakes", { id, delta }),

  statsDaily: () => call<DailyStat[]>("stats_daily"),
  statsBump: (review: number, practice: number) => call<void>("stats_bump", { review, practice }),
  highscores: () => call<Highscore[]>("highscores"),
  highscoreSave: (mode: string, score: number, combo: number) => call<boolean>("highscore_save", { mode, score, combo }),
  storiesList: () => call<Story[]>("stories_list"),
  storySave: (data: StoryData) => call<Story>("story_save", { data }),
  storyDelete: (id: number) => call<void>("story_delete", { id }),

  aiKeys: () => call<KeyState[]>("ai_keys"),
  aiKeySet: (service: string, value: string) => call<KeyState[]>("ai_key_set", { service, value }),
  aiKeyReveal: (service: string) => call<string>("ai_key_reveal", { service }),
  aiRequest: (req: { service: string; method?: string; path: string; body?: unknown; binary?: boolean; key?: string; timeoutSecs?: number }) =>
    call<{ status: number; body: string; limits?: Record<string, string> }>("ai_request", { req }),
  netOnline: () => call<boolean>("net_online"),
  openUrl: (url: string) => call<void>("open_url", { url }),
  openPath: (path: string) => call<void>("open_path", { path }),

  pickOpen: (title: string, name: string, exts: string[]) => call<string | null>("pick_open", { title, name, exts }),
  pickSave: (title: string, fileName: string, name: string, ext: string) => call<string | null>("pick_save", { title, fileName, name, ext }),
  importPreview: (path: string, owner?: string | null) => call<ImportPreview>("import_preview", { path, owner: owner ?? null }),
  importCommit: (rows: ImportRow[], onExisting: "skip" | "update" | "add", withProgress: boolean) =>
    call<ImportResult>("import_commit", { rows, onExisting, withProgress }),
  importStats: (days: StatDay[]) => call<ImportResult>("import_stats", { days }),
  exportExcel: (path: string, words: Word[], columns: { key: string; header: string }[], sheet: string) =>
    call<void>("export_excel", { path, words, columns, sheet }),
  exportCsv: (path: string, words: Word[]) => call<void>("export_csv", { path, words }),
  exportPdf: (path: string, landscape: boolean) => call<void>("export_pdf", { path, landscape }),

  backupsList: () => call<BackupInfo[]>("backups_list"),
  backupNow: () => call<BackupInfo>("backup_now"),
  backupRestore: (path: string) => call<void>("backup_restore", { path }),
  backupDelete: (path: string) => call<void>("backup_delete", { path }),
  dataHealth: () => call<string | null>("data_health"),
  dataReset: () => call<void>("data_reset"),

  syncStatus: () => call<{ phase: "off" | "login" | "choose" | "on"; host: string; email: string; uid: string }>("sync_status"),
  syncCode: (code: string) => call<string>("sync_code", { code }),
  syncLogin: (code: string | null, email: string, password: string) => call<unknown>("sync_login", { code, email, password }),
  syncLogout: () => call<void>("sync_logout"),
  syncRpc: (name: string, body: string) => call<string>("sync_rpc", { name, body }),
  syncLoad: (known: string | null) => call<{ rev: string; data: Data | null }>("sync_load", { known }),
  syncSave: (known: string, changes: Changes, safety: boolean) => call<string>("sync_save", { known, changes, safety }),

  remindersGet: () => call<ReminderState>("reminders_get"),
  remindersSet: (settings: Reminders) => call<ReminderState>("reminders_set", { settings }),
  remindersTest: () => call<void>("reminders_test"),
};

/* ---------------------------------------------------------------- window */

export async function win() {
  if (!inTauri) return null;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  return getCurrentWindow();
}

export async function onEvent<T>(name: string, cb: (payload: T) => void): Promise<() => void> {
  if (!inTauri) return () => {};
  const { listen } = await import("@tauri-apps/api/event");
  return listen<T>(name, (e) => cb(e.payload));
}
