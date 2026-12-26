/**
 * A real Postgres in memory (PGlite) with just enough of Supabase around it: auth.users, auth.uid(),
 * the roles anon / authenticated and row level security. The migrations run on it unchanged.
 */
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { State, TABLES, type Rpc, type Store } from "../../src/web/sync-core";

const sql = (f: string) => readFileSync(new URL("../supabase/migrations/" + f, import.meta.url), "utf8");
export const SQL_INIT = sql("0001_init.sql");
export const SQL_SYNC = sql("0002_sync.sql");

export async function bare(dataDir?: string) {
  const db = await PGlite.create(dataDir);
  await db.exec(`
    do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
      if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then create publication supabase_realtime; end if;
    end $$;
    create schema if not exists auth;
    create table if not exists auth.users (id uuid primary key default gen_random_uuid(), email text unique);
    create or replace function auth.uid() returns uuid language sql stable
      as $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid $$;
    grant usage on schema auth, public to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
  `);
  return db;
}

export async function server() {
  const db = await bare();
  await db.exec(SQL_INIT);
  await db.exec(SQL_SYNC);
  return db;
}

export async function user(db: PGlite, email: string): Promise<string> {
  return (await db.query<{ id: string }>("insert into auth.users (email) values ($1) returning id", [email])).rows[0].id;
}

/** Runs something as a signed-in user (or as nobody), the way the Supabase API does. */
export function as<T>(db: PGlite, uid: string | null, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${uid ? "authenticated" : "anon"}`);
    await tx.query("select set_config('request.jwt.claims', $1, true)", [uid ? JSON.stringify({ sub: uid, role: "authenticated" }) : ""]);
    return fn(tx);
  });
}

const ARGS: Record<string, string> = {
  ws_sync: "p => $1::jsonb", ws_info: "", ws_upload: "p_upload => $1::uuid, p_part => $2::int, p_data => $3::jsonb",
  ws_replace: "p_upload => $1::uuid, p_parts => $2::int", ws_snapshots: "", ws_snapshot_now: "",
  ws_snapshot_restore: "p_id => $1::uuid", ws_snapshot_delete: "p_id => $1::uuid",
};
export const rpcFor = (db: PGlite, uid: string | null): Rpc => async <T>(fn: string, args: Record<string, unknown> = {}) => {
  const vals = Object.values(args).map((v) => (typeof v === "object" && v !== null ? JSON.stringify(v) : v));
  const r = await as(db, uid, (tx) => tx.query<{ r: T }>(`select public.${fn}(${ARGS[fn]}) as r`, vals));
  return r.rows[0].r;
};

export class MemoryStore implements Store {
  constructor(public s = new State()) {}
  async update<T>(fn: (s: State) => T): Promise<T> {
    const before = TABLES.map((t) => new Map(this.s[t] as Map<string, unknown>));
    try {
      return fn(this.s);
    } catch (e) {
      TABLES.forEach((t, i) => {
        const tab = this.s[t] as Map<string, unknown>;
        tab.clear();
        before[i].forEach((v, k) => tab.set(k, v));
      });
      throw e;
    }
  }
}
