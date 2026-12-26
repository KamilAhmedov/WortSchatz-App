/**
 * Stands in for Supabase while developing: the real migrations on a Postgres in memory, behind the few
 * addresses the app uses. Two sample accounts; everything is gone when the process ends.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { bare, rpcFor, SQL_INIT, SQL_SYNC, user } from "../test/server";
import type { DailyStat, Word } from "../../src/lib/types";

const USERS: Record<string, string> = { "deneme@example.test": "deneme", "ikinci@example.test": "ikinci" };

export async function fakeSupabase() {
  const db = await bare();
  await db.exec(SQL_INIT);
  const ids: Record<string, string> = {};
  for (const email of Object.keys(USERS)) ids[email] = await user(db, email);
  // the words were there before the update, as they are for real users
  // (the sample words come from the desktop preview, which expects a browser)
  (globalThis as { localStorage?: unknown }).localStorage ??= { getItem: () => null, setItem: () => {} };
  const { demoCall } = await import("../../src/lib/demo");
  const words = await demoCall<Word[]>("words_all", {}), stats = await demoCall<DailyStat[]>("stats_daily", {});
  for (const w of words)
    await db.query("insert into public.words (user_id, word, article, translation, sentence, grammar_info, category, repetition, interval, ease_factor, next_review, difficulty_level, mistakes, created_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)",
      [ids["deneme@example.test"], w.word, w.article, w.translation, w.sentence, w.grammarInfo, w.category, w.repetition, w.interval, w.easeFactor, w.nextReview, w.difficultyLevel, w.mistakes, w.createdAt]);
  for (const s of stats) await db.query("insert into public.daily_stats (user_id, date, review_count, practice_count) values ($1,$2,$3,$4)", [ids["deneme@example.test"], s.date, s.reviewCount, s.practiceCount]);
  await db.exec(SQL_SYNC);

  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const refresh = new Map<string, string>();
  const grant = (email: string) => {
    const now = Math.floor(Date.now() / 1000), r = randomUUID();
    refresh.set(r, email);
    const u = { id: ids[email], aud: "authenticated", role: "authenticated", email, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
    return { access_token: `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: ids[email], role: "authenticated", exp: now + 3600, iat: now })}.sample`, token_type: "bearer", expires_in: 3600, expires_at: now + 3600, refresh_token: r, user: u };
  };
  const uidOf = (q: IncomingMessage) => {
    try {
      const c = JSON.parse(Buffer.from((q.headers.authorization ?? "").split(".")[1], "base64url").toString());
      return Object.values(ids).includes(c.sub) ? String(c.sub) : null;
    } catch { return null; }
  };

  return async (q: IncomingMessage, s: ServerResponse, next: () => void) => {
    const u = new URL(q.url ?? "/", "http://localhost");
    if (!/^\/(auth|rest)\/v1\//.test(u.pathname)) return next();
    // a second address of this computer plays a second device
    s.setHeader("access-control-allow-origin", "*");
    s.setHeader("access-control-allow-headers", "*");
    if (q.method === "OPTIONS") return void s.end();
    const send = (code: number, body: unknown) => { s.statusCode = code; s.setHeader("content-type", "application/json"); s.end(body === undefined ? "" : JSON.stringify(body)); };
    const parts: Buffer[] = [];
    for await (const c of q) parts.push(c as Buffer);
    let body: Record<string, any> = {};
    try { body = JSON.parse(Buffer.concat(parts).toString() || "{}"); } catch { return send(400, { message: "bad json" }); }
    if (u.pathname === "/auth/v1/token") {
      const email = u.searchParams.get("grant_type") === "refresh_token" ? refresh.get(body.refresh_token) : USERS[body.email] === body.password && USERS[body.email] ? String(body.email) : undefined;
      return email ? send(200, grant(email)) : send(400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" });
    }
    if (u.pathname === "/auth/v1/logout") return send(204, undefined);
    const fn = /^\/rest\/v1\/rpc\/(ws_\w+)$/.exec(u.pathname)?.[1];
    if (!fn) return send(404, { message: "not found" });
    try {
      send(200, await rpcFor(db, uidOf(q))(fn, body));
    } catch (e) {
      const x = e as { code?: string; message?: string };
      send(x.code === "28000" || x.code === "42501" ? 401 : 400, { code: x.code, message: x.message });
    }
  };
}
