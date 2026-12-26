//! Optional synchronisation with the user's own web version (off unless it is set up).
//!
//! The rules live in one place for both apps, `src/web/sync-core.ts`; this file only does what the
//! page must not or cannot do itself:
//!   - the session: `baglanti.dat`, encrypted for this Windows user. The password is never stored,
//!     and neither the password nor a token ever reaches the page again.
//!   - the requests, to the one address the user has connected to
//!   - reading the data, and writing what a synchronisation changed in ONE transaction, and only if
//!     nothing was changed since it was read.

use crate::{ai::protect, backup, db, db::Db, paths};
use base64::Engine;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::io::Read;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::State;

type Res<T> = Result<T, String>;

/* ------------------------------------------------------------------ session */

#[derive(Serialize, Deserialize, Clone, Default)]
struct Session {
    url: String,
    key: String,
    uid: String,
    email: String,
    /// empty: the server ended the session, the user has to sign in again
    refresh: String,
    access: String,
    /// Unix seconds
    expires: i64,
}

/// One thread at a time reads or renews the session: a refresh token works only once.
static SESSION: Mutex<()> = Mutex::new(());

fn file() -> std::path::PathBuf {
    paths::link_file()
}

fn load() -> Res<Option<Session>> {
    let Some(raw) = paths::read_file(&file())? else { return Ok(None) };
    // encrypted by another Windows user or computer: as if there were none
    Ok(protect(&raw, false).ok().and_then(|p| serde_json::from_slice(&p).ok()))
}

fn save(s: &Session) -> Res<()> {
    paths::ensure_data_dir()?;
    let enc = protect(&serde_json::to_vec(s).map_err(|e| e.to_string())?, true)?;
    paths::write_file(&file(), "dat.yeni", &enc).map_err(|e| e.to_string())
}

/* ------------------------------------------------------------------ connection code */

fn b64(s: &str) -> Option<Vec<u8>> {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(s.trim_end_matches('=')).ok()
}

/// A key that opens everything to everybody; it must never be in an app.
fn is_secret(key: &str) -> bool {
    key.starts_with("sb_secret_")
        || key
            .split('.')
            .nth(1)
            .and_then(b64)
            .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
            .is_some_and(|v| v["role"] == "service_role")
}

/// The address must be a plain `https://host`: no user name, port tricks, path or question mark.
fn host_of(url: &str) -> Option<String> {
    let plain = |h: &str| !h.is_empty() && h.len() < 254 && h.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.');
    if let Some(h) = url.strip_prefix("https://") {
        return (plain(h) && h.contains('.')).then(|| h.to_string());
    }
    // the sample server on this computer, only in builds for testing
    #[cfg(debug_assertions)]
    if let Some(h) = url.strip_prefix("http://") {
        let (name, port) = h.split_once(':')?;
        return ((name == "localhost" || name == "127.0.0.1") && port.parse::<u16>().is_ok()).then(|| h.to_string());
    }
    None
}

/// `WS1-` + base64url of `{"u": address, "k": public key}`, as shown by the web version.
fn parse_code(code: &str) -> Res<(String, String, String)> {
    let c: String = code.chars().filter(|c| !c.is_whitespace()).collect();
    if c.len() > 4000 {
        return Err("CODE".into());
    }
    let v: Value = c.strip_prefix("WS1-").and_then(b64).and_then(|b| serde_json::from_slice(&b).ok()).ok_or("CODE")?;
    let url = v["u"].as_str().ok_or("CODE")?.trim_end_matches('/').to_string();
    let key = v["k"].as_str().ok_or("CODE")?.to_string();
    if key.is_empty() || !key.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c)) {
        return Err("CODE".into());
    }
    if is_secret(&key) {
        return Err("SECRET".into());
    }
    let host = host_of(&url).ok_or("CODE")?;
    Ok((url, key, host))
}

/* ------------------------------------------------------------------ requests */

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(8))
        .timeout(Duration::from_secs(60))
        // never follow the server to another address with the password or the token
        .redirects(0)
        .user_agent(concat!("WortSchatz-Desktop/", env!("CARGO_PKG_VERSION")))
        .build()
}

/// Status and body; an error only when there was no answer at all.
fn post(url: &str, key: &str, token: Option<&str>, body: &str) -> Res<(u16, String)> {
    let mut r = agent().post(url).set("apikey", key).set("Content-Type", "application/json");
    if let Some(t) = token {
        r = r.set("Authorization", &format!("Bearer {t}"));
    }
    let resp = match r.send_string(body) {
        Ok(resp) => resp,
        Err(ureq::Error::Status(_, resp)) => resp,
        Err(ureq::Error::Transport(_)) => return Err("OFFLINE".into()),
    };
    let status = resp.status();
    let mut buf = Vec::new();
    resp.into_reader().take(64 * 1024 * 1024).read_to_end(&mut buf).map_err(|_| "OFFLINE")?;
    Ok((status, String::from_utf8_lossy(&buf).into_owned()))
}

fn now() -> i64 {
    chrono::Utc::now().timestamp()
}

/// Takes the tokens out of the server's answer.
fn take_tokens(s: &mut Session, body: &str) -> Res<()> {
    let v: Value = serde_json::from_str(body).map_err(|_| "SERVER:")?;
    let get = |k: &str| v[k].as_str().filter(|x| !x.is_empty()).map(str::to_string).ok_or("SERVER:");
    s.access = get("access_token")?;
    s.refresh = get("refresh_token")?;
    s.expires = now() + v["expires_in"].as_i64().unwrap_or(3600);
    if let Some(e) = v["user"]["email"].as_str() {
        s.email = e.to_string();
    }
    if let Some(id) = v["user"]["id"].as_str() {
        if !s.uid.is_empty() && s.uid != id {
            return Err("OTHER_ACCOUNT".into());
        }
        s.uid = id.to_string();
    }
    if s.uid.is_empty() {
        return Err("SERVER:".into());
    }
    Ok(())
}

/// A session whose pass is still valid. `stale`: the pass the server has just refused.
fn fresh(stale: Option<&str>) -> Res<Session> {
    let _one = SESSION.lock().unwrap_or_else(|p| p.into_inner());
    let mut s = load()?.ok_or("SIGNED_OUT")?;
    if s.refresh.is_empty() {
        return Err("SIGNED_OUT".into());
    }
    if s.expires > now() + 60 && stale != Some(s.access.as_str()) {
        return Ok(s);
    }
    let (status, body) = post(&format!("{}/auth/v1/token?grant_type=refresh_token", s.url), &s.key, None, &json!({ "refresh_token": s.refresh }).to_string())?;
    match status {
        200 => take_tokens(&mut s, &body)?,
        // only an answer of the server itself ends the session, not the page of something in between
        400 | 401 | 403 | 404 if serde_json::from_str::<Value>(&body).is_ok_and(|v| v.is_object()) => {
            s.refresh.clear();
            s.access.clear();
            save(&s)?;
            return Err("SIGNED_OUT".into());
        }
        _ => return Err("OFFLINE".into()),
    }
    save(&s)?;
    Ok(s)
}

const CALLS: [&str; 4] = ["ws_info", "ws_sync", "ws_upload", "ws_replace"];

fn rpc(name: &str, body: &str) -> Res<String> {
    if !CALLS.contains(&name) {
        return Err("SERVER:".into());
    }
    let mut stale: Option<String> = None;
    loop {
        let s = fresh(stale.as_deref())?;
        let (status, text) = post(&format!("{}/rest/v1/rpc/{name}", s.url), &s.key, Some(&s.access), body)?;
        if (200..300).contains(&status) {
            return Ok(text);
        }
        let v: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
        let code = v["code"].as_str().unwrap_or("");
        if code == "PGRST202" || code == "42883" {
            return Err("NEEDS_UPDATE".into());
        }
        if status == 401 && stale.is_none() {
            // the clock of this computer may be wrong and the pass out of date: once more with a new one
            stale = Some(s.access);
            continue;
        }
        if status == 429 || status >= 500 && v.is_null() {
            return Err("OFFLINE".into());
        }
        let msg = v["message"].as_str().map(|m| m.chars().take(300).collect::<String>()).unwrap_or_else(|| format!("HTTP {status}"));
        return Err(format!("SERVER:{msg}"));
    }
}

/* ------------------------------------------------------------------ local tables */

/// Empty for everybody who does not synchronise. Text columns hold what sync-core.ts keeps, untouched.
pub(crate) const TABLES: &str = "
    CREATE TABLE IF NOT EXISTS sync_base        (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS sync_base_stats  (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS sync_base_scores (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS sync_kv          (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS sync_buried      (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID;";

pub(crate) const CLEAR: &str =
    "DELETE FROM sync_base; DELETE FROM sync_base_stats; DELETE FROM sync_base_scores; DELETE FROM sync_kv; DELETE FROM sync_buried;";

/// Raised by changes that SQLite's own counter does not see (another file put in place, the settings file).
static EPOCH: AtomicU64 = AtomicU64::new(0);
pub(crate) fn bump() {
    EPOCH.fetch_add(1, Ordering::SeqCst);
}

fn rev(c: &Connection) -> Res<String> {
    let n: i64 = c.query_row("SELECT total_changes()", [], |r| r.get(0)).map_err(|e| e.to_string())?;
    Ok(format!("{}:{n}", EPOCH.load(Ordering::SeqCst)))
}

/// Ends the link between this database and the account (the words stay). Needed whenever the data
/// is replaced from outside: otherwise "everything is gone" would be sent as "delete everything".
pub(crate) fn forget(c: &Connection) -> Res<()> {
    bump();
    c.execute_batch(&format!("BEGIN IMMEDIATE; {CLEAR} COMMIT;")).map_err(|e| {
        let _ = c.execute_batch("ROLLBACK");
        e.to_string()
    })
}

pub(crate) fn linked(c: &Connection) -> bool {
    c.query_row("SELECT 1 FROM sync_kv WHERE k = 'linked'", [], |_| Ok(())).is_ok()
}

fn kv(c: &Connection, k: &str) -> Option<Value> {
    c.query_row("SELECT v FROM sync_kv WHERE k = ?1", params![k], |r| r.get::<_, String>(0)).ok().and_then(|v| serde_json::from_str(&v).ok())
}

/// The review frequency lives in the settings file; when it was changed matters on another device.
pub(crate) fn srs_changed(c: &Connection) {
    bump();
    if linked(c) {
        let _ = c.execute("INSERT OR REPLACE INTO sync_kv (k, v) VALUES ('srsAt', ?1)", params![json!(db::now_iso()).to_string()]);
    }
}

/// Keeps the last state of a word that is being deleted: answers not sent yet go out with the delete.
pub(crate) fn bury(c: &Connection, id: &str) -> Res<()> {
    if !linked(c) {
        return Ok(());
    }
    if let Some(row) = rows(c, Some(id))?.pop() {
        c.execute("INSERT OR REPLACE INTO sync_buried (k, v) VALUES (?1, ?2)", params![id, serde_json::to_string(&row).map_err(|e| e.to_string())?])
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Follows a word that got another id (the same word was added on two devices) while a page still shows the old one.
pub(crate) fn real_id(c: &Connection, id: String) -> String {
    let there = |id: &str| c.query_row("SELECT 1 FROM words WHERE id = ?1", params![id], |_| Ok(())).optional().ok().flatten().is_some();
    if there(&id) {
        return id;
    }
    let Some(alias) = kv(c, "aliases") else { return id };
    let mut at = id.clone();
    for _ in 0..5 {
        match alias[&at].as_str() {
            Some(to) => at = to.to_string(),
            None => break,
        }
        if there(&at) {
            return at;
        }
    }
    id
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SyncRow {
    #[serde(flatten)]
    word: db::Word,
    edited_at: String,
    counted: bool,
}

fn rows(c: &Connection, id: Option<&str>) -> Res<Vec<SyncRow>> {
    let sql = format!("{} WHERE ?1 IS NULL OR id = ?1", db::SELECT_WORD.replace(" FROM words", ", edited_at, counted FROM words"));
    let mut st = c.prepare(&sql).map_err(|e| e.to_string())?;
    let list = st
        .query_map(params![id], |r| {
            let word = db::row_to_word(r)?;
            let edited_at = r.get::<_, Option<String>>("edited_at")?.unwrap_or_else(|| word.updated_at.clone());
            Ok(SyncRow { word, edited_at, counted: r.get::<_, i64>("counted")? != 0 })
        })
        .map_err(|e| e.to_string())?;
    list.collect::<Result<_, _>>().map_err(|e| e.to_string())
}

fn pairs(c: &Connection, table: &str) -> Res<Vec<(String, String)>> {
    let mut st = c.prepare(&format!("SELECT k, v FROM {table}")).map_err(|e| e.to_string())?;
    let list = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(|e| e.to_string())?;
    list.collect::<Result<_, _>>().map_err(|e| e.to_string())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Data {
    words: Vec<SyncRow>,
    stats: Vec<db::DailyStat>,
    scores: Vec<db::Highscore>,
    base: Vec<(String, String)>,
    base_stats: Vec<(String, String)>,
    base_scores: Vec<(String, String)>,
    kv: Vec<(String, String)>,
    buried: Vec<(String, String)>,
    srs: Option<Value>,
}

#[derive(Serialize)]
pub struct Loaded {
    rev: String,
    /// nothing when the page already has this state
    data: Option<Data>,
}

fn read(c: &Connection, known: Option<&str>) -> Res<Loaded> {
    let rev = rev(c)?;
    if known == Some(rev.as_str()) {
        return Ok(Loaded { rev, data: None });
    }
    Ok(Loaded {
        data: Some(Data {
            words: rows(c, None)?,
            stats: db::daily_stats(c)?,
            scores: db::highscores(c)?,
            base: pairs(c, "sync_base")?,
            base_stats: pairs(c, "sync_base_stats")?,
            base_scores: pairs(c, "sync_base_scores")?,
            kv: pairs(c, "sync_kv")?,
            buried: pairs(c, "sync_buried")?,
            srs: paths::read_prefs_strict()?.get("srs").filter(|v| v.is_object()).cloned(),
        }),
        rev,
    })
}

#[derive(Deserialize)]
pub struct Part<T> {
    set: Vec<T>,
    del: Vec<String>,
}

impl<T> Default for Part<T> {
    fn default() -> Self {
        Part { set: Vec::new(), del: Vec::new() }
    }
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Changes {
    words: Part<SyncRow>,
    stats: Part<db::DailyStat>,
    scores: Part<db::Highscore>,
    base: Part<(String, String)>,
    base_stats: Part<(String, String)>,
    base_scores: Part<(String, String)>,
    kv: Part<(String, String)>,
    /// the review frequency another device has set
    srs: Option<Value>,
}

/// All of it or nothing, and only on top of the state `known`; otherwise `CHANGED`, and the page starts over.
fn write(c: &mut Connection, known: &str, ch: &Changes, safety: bool) -> Res<String> {
    if rev(c)? != known {
        return Err("CHANGED".into());
    }
    if safety {
        backup::make_safety(c)?;
    }
    // The settings are another file. Written first: if the rest fails, the new value is still
    // different from the noted one and is simply sent, instead of the old one coming back.
    if let Some(srs) = ch.srs.as_ref().filter(|v| v.is_object()) {
        let mut p = paths::read_prefs_strict()?;
        p["srs"] = srs.clone();
        paths::write_prefs(&p)?;
    }
    let e = |e: rusqlite::Error| e.to_string();
    let tx = c.transaction().map_err(e)?;
    for id in &ch.words.del {
        tx.execute("DELETE FROM words WHERE id = ?1", params![id]).map_err(e)?;
    }
    for r in &ch.words.set {
        let w = &r.word;
        for d in [Some(&w.next_review), w.last_review.as_ref(), Some(&w.created_at), Some(&w.updated_at), Some(&r.edited_at)].into_iter().flatten() {
            if db::normalize_date(d).is_none() {
                return Err(format!("SERVER:{}: {d}", w.word));
            }
        }
        if w.id.is_empty() || w.word.trim().is_empty() {
            return Err("SERVER:".into());
        }
        tx.execute(
            "INSERT OR REPLACE INTO words (id, word, article, translation, sentence, grammar_info, category, repetition, interval, ease_factor,
                next_review, difficulty_level, mistakes, reviews, lapses, last_review, created_at, updated_at, edited_at, counted)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20)",
            params![
                w.id, w.word, w.article, w.translation, w.sentence, w.grammar_info, serde_json::to_string(&w.category).map_err(|e| e.to_string())?,
                w.repetition, w.interval, w.ease_factor, w.next_review, w.difficulty_level, w.mistakes, w.reviews, w.lapses, w.last_review,
                w.created_at, w.updated_at, r.edited_at, r.counted as i64
            ],
        )
        .map_err(e)?;
    }
    for d in &ch.stats.del {
        tx.execute("DELETE FROM daily_stats WHERE date = ?1", params![d]).map_err(e)?;
    }
    for d in &ch.stats.set {
        tx.execute("INSERT OR REPLACE INTO daily_stats (date, review_count, practice_count, new_words) VALUES (?1, ?2, ?3, ?4)", params![d.date, d.review_count, d.practice_count, d.new_words])
            .map_err(e)?;
    }
    for m in &ch.scores.del {
        tx.execute("DELETE FROM highscores WHERE mode = ?1", params![m]).map_err(e)?;
    }
    for h in &ch.scores.set {
        tx.execute("INSERT OR REPLACE INTO highscores (mode, best_score, best_combo, updated_at) VALUES (?1, ?2, ?3, ?4)", params![h.mode, h.best_score, h.best_combo, db::now_iso()])
            .map_err(e)?;
    }
    for (table, part) in [("sync_base", &ch.base), ("sync_base_stats", &ch.base_stats), ("sync_base_scores", &ch.base_scores), ("sync_kv", &ch.kv)] {
        let mut del = tx.prepare(&format!("DELETE FROM {table} WHERE k = ?1")).map_err(e)?;
        for k in &part.del {
            del.execute(params![k]).map_err(e)?;
        }
        let mut set = tx.prepare(&format!("INSERT OR REPLACE INTO {table} (k, v) VALUES (?1, ?2)")).map_err(e)?;
        for (k, v) in &part.set {
            set.execute(params![k, v]).map_err(e)?;
        }
    }
    // the page has taken these in with the state it read
    tx.execute("DELETE FROM sync_buried", []).map_err(e)?;
    tx.commit().map_err(e)?;
    rev(c)
}

/* ------------------------------------------------------------------ commands */

fn lock<'a>(db: &'a State<'_, Db>) -> std::sync::MutexGuard<'a, Connection> {
    db.0.lock().unwrap_or_else(|p| p.into_inner())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    /// "off", "login" (the session ended), "choose" (signed in, but these words are not linked), "on"
    phase: &'static str,
    host: String,
    email: String,
    uid: String,
}

fn status(c: &Connection) -> Res<Status> {
    let s = load()?;
    let phase = match &s {
        None => "off",
        Some(s) if s.refresh.is_empty() => "login",
        Some(_) if !linked(c) => "choose",
        Some(_) => "on",
    };
    let s = s.unwrap_or_default();
    Ok(Status { phase, host: host_of(&s.url).unwrap_or_default(), email: s.email, uid: s.uid })
}

#[tauri::command(async)]
pub fn sync_status(db: State<'_, Db>) -> Res<Status> {
    status(&lock(&db))
}

/// The address in a connection code, to show it before a password is typed.
#[tauri::command]
pub fn sync_code(code: String) -> Res<String> {
    parse_code(&code).map(|x| x.2)
}

/// Signs in. Without a code: again on the address and account that are already connected.
#[tauri::command(async)]
pub fn sync_login(db: State<'_, Db>, code: Option<String>, email: String, password: String) -> Res<Status> {
    {
        let _one = SESSION.lock().unwrap_or_else(|p| p.into_inner());
        let old = load()?;
        let mut s = match (&code, old) {
            (Some(code), _) => {
                let (url, key, _) = parse_code(code)?;
                Session { url, key, ..Default::default() }
            }
            (None, Some(o)) => Session { refresh: String::new(), access: String::new(), ..o },
            (None, None) => return Err("CODE".into()),
        };
        // the words here belong to one account until the user ends that link
        if let Some(uid) = kv(&lock(&db), "uid").as_ref().and_then(Value::as_str) {
            s.uid = uid.to_string();
        } else {
            s.uid.clear();
        }
        let body = json!({ "email": email.trim(), "password": password }).to_string();
        let (status, text) = post(&format!("{}/auth/v1/token?grant_type=password", s.url), &s.key, None, &body)?;
        match status {
            200 => take_tokens(&mut s, &text)?,
            429 => return Err("MANY".into()),
            400..=499 => {
                let v: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
                return Err(match v["error_code"].as_str() {
                    Some("email_not_confirmed") => "CONFIRM",
                    Some("invalid_credentials") => "WRONG",
                    _ if status == 400 => "WRONG",
                    _ => "KEY", // the address answers, but does not know this public key
                }
                .into());
            }
            _ => return Err("OFFLINE".into()),
        }
        save(&s)?;
    }
    status(&lock(&db))
}

/// Ends the connection. The words stay here and on the server.
#[tauri::command(async)]
pub fn sync_logout(db: State<'_, Db>) -> Res<()> {
    let old = {
        let _one = SESSION.lock().unwrap_or_else(|p| p.into_inner());
        let old = load().ok().flatten();
        forget(&lock(&db))?;
        match std::fs::remove_file(file()) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.to_string()),
            _ => {}
        }
        old
    };
    // the server forgets this device too, if it can be reached
    if let Some(s) = old.filter(|s| !s.access.is_empty()) {
        let _ = post(&format!("{}/auth/v1/logout?scope=local", s.url), &s.key, Some(&s.access), "");
    }
    Ok(())
}

/// Bodies go through as text: no number is read and written again on the way.
#[tauri::command(async)]
pub fn sync_rpc(name: String, body: String) -> Res<String> {
    rpc(&name, &body)
}

#[tauri::command(async)]
pub fn sync_load(db: State<'_, Db>, known: Option<String>) -> Res<Loaded> {
    read(&lock(&db), known.as_deref())
}

#[tauri::command(async)]
pub fn sync_save(db: State<'_, Db>, known: String, changes: Changes, safety: bool) -> Res<String> {
    write(&mut lock(&db), &known, &changes, safety)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn code(u: &str, k: &str) -> String {
        format!("WS1-{}", base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(json!({ "u": u, "k": k }).to_string()))
    }

    #[test]
    fn a_connection_code_gives_the_address_and_nothing_dangerous_passes() {
        let (url, key, host) = parse_code(&format!("  {}\n", code("https://abc.supabase.co/", "sb_publishable_x1"))).unwrap();
        assert_eq!((url.as_str(), key.as_str(), host.as_str()), ("https://abc.supabase.co", "sb_publishable_x1", "abc.supabase.co"));
        assert_eq!(parse_code(&code("https://abc.supabase.co", "sb_secret_x1")).unwrap_err(), "SECRET");
        let jwt = format!("a.{}.c", base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(r#"{"role":"service_role"}"#));
        assert_eq!(parse_code(&code("https://abc.supabase.co", &jwt)).unwrap_err(), "SECRET");
        for u in ["http://abc.supabase.co", "https://a.co@evil.example", "https://a.co/x", "https://a.co?x", "https://a.co:8443", "https://", "https://localhost", "file://x", "http://localhost.evil.example:80"] {
            assert_eq!(parse_code(&code(u, "k")).unwrap_err(), "CODE", "{u}");
        }
        for c in ["", "WS1-", "WS1-???", "WS2-e30", "e30", "WS1-e30"] {
            assert_eq!(parse_code(c).unwrap_err(), "CODE", "{c}");
        }
        assert_eq!(parse_code(&code("https://abc.supabase.co", "a b\r\nX: y")).unwrap_err(), "CODE");
    }

    fn mem() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        db::migrate(&c).unwrap();
        c
    }
    fn add(c: &Connection, w: &str) -> db::Word {
        db::add_word(c, &db::WordInput { word: Some(w.into()), ease_factor: Some(2.3600000000000003), ..Default::default() }, true).unwrap()
    }
    fn link(c: &Connection) {
        c.execute("INSERT INTO sync_kv (k, v) VALUES ('linked', 'true')", []).unwrap();
    }

    #[test]
    fn a_change_made_meanwhile_is_never_overwritten() {
        let mut c = mem();
        let w = add(&c, "Haus");
        let l = read(&c, None).unwrap();
        assert!(read(&c, Some(&l.rev)).unwrap().data.is_none());
        db::bump_mistakes(&c, &w.id, 1).unwrap();
        let mut row = l.data.unwrap().words.pop().unwrap();
        row.word.translation = "ev".into();
        let mut ch = Changes::default();
        ch.words.set.push(row);
        assert_eq!(write(&mut c, &l.rev, &ch, false).unwrap_err(), "CHANGED");
        assert_eq!(db::get_word(&c, &w.id).unwrap().mistakes, 1);
        assert_eq!(db::get_word(&c, &w.id).unwrap().translation, "");
    }

    #[test]
    fn a_failed_save_leaves_nothing_behind() {
        let mut c = mem();
        let w = add(&c, "Haus");
        let l = read(&c, None).unwrap();
        let mut bad = l.data.unwrap().words.pop().unwrap();
        bad.word.id = "x".into();
        bad.word.next_review = "gestern".into();
        let mut ch = Changes::default();
        ch.words.del.push(w.id.clone());
        ch.words.set.push(bad);
        ch.base.set.push(("x".into(), "{}".into()));
        assert!(write(&mut c, &l.rev, &ch, false).is_err());
        assert!(db::get_word(&c, &w.id).is_ok());
        assert!(pairs(&c, "sync_base").unwrap().is_empty());
    }

    #[test]
    fn numbers_and_times_come_back_exactly() {
        let mut c = mem();
        add(&c, "Haus");
        let l = read(&c, None).unwrap();
        // the way through the page: text, parsed, text
        let text = serde_json::to_string(&l.data.unwrap().words).unwrap();
        let back: Vec<SyncRow> = serde_json::from_str(&text).unwrap();
        let ch = Changes { words: Part { set: back, del: vec![] }, ..Default::default() };
        write(&mut c, &l.rev, &ch, false).unwrap();
        assert_eq!(serde_json::to_string(&read(&c, None).unwrap().data.unwrap().words).unwrap(), text);
        assert!(text.contains("2.3600000000000003"));
    }

    #[test]
    fn only_a_changed_text_counts_as_an_edit() {
        let mut c = mem();
        let w = add(&c, "Haus");
        let edited = |c: &Connection| rows(c, Some(&w.id)).unwrap().pop().unwrap().edited_at;
        assert_eq!(edited(&c), w.updated_at);
        std::thread::sleep(Duration::from_millis(5));
        db::review_word(&mut c, &w.id, &db::WordInput::default(), true).unwrap();
        db::update_word(&c, &w.id, &db::WordInput { translation: Some("".into()), word: Some("Haus".into()), ..Default::default() }).unwrap();
        assert_eq!(edited(&c), w.updated_at);
        let u = db::update_word(&c, &w.id, &db::WordInput { translation: Some("ev".into()), ..Default::default() }).unwrap();
        assert_eq!(edited(&c), u.updated_at);
        assert_ne!(u.updated_at, w.updated_at);
    }

    #[test]
    fn a_deleted_word_is_kept_for_its_last_answers_only_when_linked() {
        let mut c = mem();
        let (a, b) = (add(&c, "Haus"), add(&c, "Baum"));
        db::delete_words(&mut c, &[a.id]).unwrap();
        assert!(pairs(&c, "sync_buried").unwrap().is_empty());
        link(&c);
        db::delete_words(&mut c, &[b.id.clone()]).unwrap();
        assert_eq!(pairs(&c, "sync_buried").unwrap()[0].0, b.id);
        let l = read(&c, None).unwrap();
        write(&mut c, &l.rev, &Changes::default(), false).unwrap();
        assert!(pairs(&c, "sync_buried").unwrap().is_empty());
    }

    #[test]
    fn deleting_everything_ends_the_link_first() {
        let c = mem();
        add(&c, "Haus");
        link(&c);
        let before = rev(&c).unwrap();
        db::wipe(&c).unwrap();
        assert!(!linked(&c));
        assert_ne!(rev(&c).unwrap(), before);
    }

    #[test]
    fn an_old_id_leads_to_the_word() {
        let c = mem();
        let w = add(&c, "Haus");
        c.execute("INSERT INTO sync_kv (k, v) VALUES ('aliases', ?1)", params![json!({ "a": "b", "b": w.id }).to_string()]).unwrap();
        assert_eq!(real_id(&c, "a".into()), w.id);
        assert_eq!(real_id(&c, "zzz".into()), "zzz");
        assert_eq!(real_id(&c, w.id.clone()), w.id);
    }
}
