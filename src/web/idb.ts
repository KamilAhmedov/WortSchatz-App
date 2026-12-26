/** The local copy of the data in the browser (IndexedDB), one database per account. */
import { State, TABLES, type Store } from "./sync-core";

const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

export const dbName = (uid: string) => "wortschatz-" + uid;

export function openDb(uid: string): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open(dbName(uid), 1);
    r.onupgradeneeded = () => { for (const t of TABLES) r.result.createObjectStore(t); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
    r.onblocked = () => no(new Error("blocked"));
  });
}

export class IdbStore implements Store {
  private s = new State();
  private rev = -1;
  private queue: Promise<unknown> = Promise.resolve();
  /** other tabs of the same account are told when something was written here */
  private bus = "BroadcastChannel" in globalThis ? new BroadcastChannel("ws-data") : null;
  onForeign: (() => void) | null = null;

  private closed = false;

  constructor(private db: IDBDatabase, private uid: string) {
    if (this.bus) this.bus.onmessage = (e) => { if (e.data === this.db.name) this.onForeign?.(); };
    this.guard();
  }

  /** another tab signs out (deletes this) or updates it: do not stand in its way */
  private guard() {
    this.db.onversionchange = () => { this.closed = true; this.db.close(); };
  }

  close() {
    this.closed = true;
    this.bus?.close();
    this.db.close();
  }

  update<T>(fn: (s: State) => T): Promise<T> {
    const run = this.queue.then(() => this.run(fn).catch(async (e: unknown) => {
      // phones drop the connection to the database of a page that slept: open it again, once
      if (this.closed || !(e instanceof DOMException) || !["InvalidStateError", "UnknownError"].includes(e.name)) throw e;
      this.db = await openDb(this.uid);
      this.guard();
      this.rev = -1;
      return this.run(fn);
    }));
    this.queue = run.catch(() => {});
    return run;
  }

  private run<T>(fn: (s: State) => T): Promise<T> {
    return new Promise<T>((ok, no) => {
      const tx = this.db.transaction([...TABLES], "readwrite", { durability: "strict" });
      let out: T, failed: unknown = null;
      const fail = (e: unknown) => { failed ??= e; this.rev = -1; try { tx.abort(); } catch { /* already over */ } };
      tx.oncomplete = () => ok(out);
      tx.onabort = () => { this.rev = -1; no(failed ?? tx.error ?? new Error("storage")); };
      const work = () => {
        try {
          for (const t of TABLES) this.s[t].touched.clear();
          out = fn(this.s);
          let wrote = false;
          for (const t of TABLES) {
            const tab = this.s[t], os = tx.objectStore(t);
            for (const k of tab.touched) { if (tab.has(k)) os.put(tab.get(k), k); else os.delete(k); wrote = true; }
          }
          if (wrote) {
            this.rev++;
            tx.objectStore("kv").put(this.rev, "rev");
            tx.addEventListener("complete", () => this.bus?.postMessage(this.db.name));
          }
        } catch (e) { fail(e); }
      };
      // another tab may have written since: then everything is read again first
      req(tx.objectStore("kv").get("rev") as IDBRequest<number | undefined>).then((rev) => {
        if (this.rev >= 0 && (rev ?? 0) === this.rev) return work();
        this.s = new State();
        let left = TABLES.length;
        for (const t of TABLES) {
          const os = tx.objectStore(t), keys = os.getAllKeys(), vals = os.getAll();
          vals.onsuccess = () => {
            keys.result.forEach((k, i) => (this.s[t] as Map<string, unknown>).set(String(k), vals.result[i]));
            if (--left === 0) { this.s.kv.delete("rev"); this.rev = rev ?? 0; work(); }
          };
        }
      }).catch(fail);
    });
  }
}
