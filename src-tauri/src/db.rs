//! The word database: one SQLite file (`Documents\WortSchatz\wortschatz.db`).
//!
//! Same data as the web version's Supabase tables (words, daily_stats, highscores),
//! without accounts: the file belongs to whoever uses this Windows user.
//! Dates are stored as RFC 3339 UTC text (`next_review`, `created_at`); the daily
//! statistics use the local calendar day (`YYYY-MM-DD`), like the web app.

use chrono::{DateTime, Local, Utc};
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::Mutex;

pub struct Db(pub Mutex<Connection>);

const SCHEMA_VERSION: i64 = 1;

pub fn open(path: &Path) -> Result<Connection, String> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("Veri klasörü oluşturulamadı: {e}"))?;
    }
    let conn = Connection::open(path).map_err(|e| format!("Veritabanı açılamadı: {e}"))?;
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = FULL;
         PRAGMA foreign_keys = ON;
         PRAGMA busy_timeout = 3000;
         PRAGMA journal_size_limit = 4194304;",
    )
    .map_err(|e| e.to_string())?;
    migrate(&conn)?;
    Ok(conn)
}

/// Housekeeping when the app starts. Changes first collect in wortschatz.db-wal; this writes
/// them back into wortschatz.db, so that file alone is always a complete copy of the words.
/// SQLite also refreshes its query statistics, and when many deletions left a lot of empty
/// space, the file is compacted.
pub fn tidy(c: &Connection) {
    let _ = c.execute_batch("PRAGMA wal_checkpoint(TRUNCATE); PRAGMA optimize;");
    let pages: i64 = c.query_row("PRAGMA page_count", [], |r| r.get(0)).unwrap_or(0);
    let free: i64 = c.query_row("PRAGMA freelist_count", [], |r| r.get(0)).unwrap_or(0);
    if free > 256 && free * 4 > pages {
        let _ = c.execute_batch("VACUUM; PRAGMA wal_checkpoint(TRUNCATE);");
    }
}

/// When the app closes: everything back into wortschatz.db (the -wal file is emptied).
pub fn checkpoint(c: &Connection) {
    let _ = c.execute_batch("PRAGMA optimize; PRAGMA wal_checkpoint(TRUNCATE);");
}

/// Read-only connection for the reminder process (never changes the file).
pub fn open_read_only(path: &Path) -> Option<Connection> {
    if !path.exists() {
        return None;
    }
    Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).ok()
}

pub(crate) fn migrate(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS words (
            id               TEXT PRIMARY KEY,
            word             TEXT NOT NULL,
            article          TEXT NOT NULL DEFAULT 'none',
            translation      TEXT NOT NULL DEFAULT '',
            sentence         TEXT NOT NULL DEFAULT '',
            grammar_info     TEXT NOT NULL DEFAULT '',
            category         TEXT NOT NULL DEFAULT '["Genel"]',
            repetition       INTEGER NOT NULL DEFAULT 0,
            interval         INTEGER NOT NULL DEFAULT 1,
            ease_factor      REAL NOT NULL DEFAULT 2.5,
            next_review      TEXT NOT NULL,
            difficulty_level INTEGER NOT NULL DEFAULT 0,
            mistakes         INTEGER NOT NULL DEFAULT 0,
            reviews          INTEGER NOT NULL DEFAULT 0,
            last_review      TEXT,
            created_at       TEXT NOT NULL,
            updated_at       TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS words_next_review_idx ON words (next_review);
        CREATE INDEX IF NOT EXISTS words_created_idx ON words (created_at DESC);
        CREATE INDEX IF NOT EXISTS words_word_idx ON words (word COLLATE NOCASE);
        CREATE TABLE IF NOT EXISTS daily_stats (
            date           TEXT PRIMARY KEY,
            review_count   INTEGER NOT NULL DEFAULT 0,
            practice_count INTEGER NOT NULL DEFAULT 0,
            new_words      INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS highscores (
            mode       TEXT PRIMARY KEY,
            best_score INTEGER NOT NULL DEFAULT 0,
            best_combo INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT
        );
        CREATE TABLE IF NOT EXISTS stories (
            id         INTEGER PRIMARY KEY AUTOINCREMENT,
            created_at TEXT NOT NULL,
            data       TEXT NOT NULL
        );
        "#,
    )
    .map_err(|e| format!("Veritabanı hazırlanamadı: {e}"))?;
    // 1.0.4: words added by hand are marked, so deleting an imported word never lowers
    // today's "new words" (imports never raised it)
    let has_counted: bool = conn
        .prepare("SELECT 1 FROM pragma_table_info('words') WHERE name = 'counted'")
        .and_then(|mut st| st.exists([]))
        .map_err(|e| e.to_string())?;
    if !has_counted {
        conn.execute_batch("ALTER TABLE words ADD COLUMN counted INTEGER NOT NULL DEFAULT 0;")
            .map_err(|e| format!("Veritabanı güncellenemedi: {e}"))?;
        // words from today keep the old behaviour once
        conn.execute("UPDATE words SET counted = 1 WHERE created_at >= ?1", params![start_of_today_utc()])
            .map_err(|e| e.to_string())?;
    }
    // 1.0.6: failed reviews are counted apart from practice mistakes, so the difficulty shown
    // for a word comes from reviews alone (practice and imported mistakes no longer inflate it)
    let has_lapses: bool = conn
        .prepare("SELECT 1 FROM pragma_table_info('words') WHERE name = 'lapses'")
        .and_then(|mut st| st.exists([]))
        .map_err(|e| e.to_string())?;
    if !has_lapses {
        conn.execute_batch(
            "ALTER TABLE words ADD COLUMN lapses INTEGER NOT NULL DEFAULT 0;
             UPDATE words SET lapses = MIN(mistakes, reviews);",
        )
        .map_err(|e| format!("Veritabanı güncellenemedi: {e}"))?;
    }
    // 1.1.0: when the text of a word (not its schedule) was last changed. Triggers keep it, so no
    // part of the app can forget it, and an older version working on the same file keeps it too.
    let has_edited: bool = conn
        .prepare("SELECT 1 FROM pragma_table_info('words') WHERE name = 'edited_at'")
        .and_then(|mut st| st.exists([]))
        .map_err(|e| e.to_string())?;
    if !has_edited {
        conn.execute_batch("BEGIN; ALTER TABLE words ADD COLUMN edited_at TEXT; UPDATE words SET edited_at = updated_at; COMMIT;")
            .map_err(|e| format!("Veritabanı güncellenemedi: {e}"))?;
    }
    conn.execute_batch(
        "CREATE TRIGGER IF NOT EXISTS words_added AFTER INSERT ON words WHEN NEW.edited_at IS NULL
         BEGIN UPDATE words SET edited_at = NEW.updated_at WHERE id = NEW.id; END;
         CREATE TRIGGER IF NOT EXISTS words_edited AFTER UPDATE OF word, article, translation, sentence, grammar_info, category ON words
           WHEN NEW.edited_at IS OLD.edited_at AND (NEW.word IS NOT OLD.word OR NEW.article IS NOT OLD.article OR NEW.translation IS NOT OLD.translation
             OR NEW.sentence IS NOT OLD.sentence OR NEW.grammar_info IS NOT OLD.grammar_info OR NEW.category IS NOT OLD.category)
         BEGIN UPDATE words SET edited_at = NEW.updated_at WHERE id = NEW.id; END;",
    )
    .map_err(|e| format!("Veritabanı güncellenemedi: {e}"))?;
    conn.execute_batch(crate::sync::TABLES).map_err(|e| format!("Veritabanı güncellenemedi: {e}"))?;
    conn.execute(
        "INSERT OR IGNORE INTO meta (key, value) VALUES ('schema', ?1)",
        params![SCHEMA_VERSION.to_string()],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/* ------------------------------------------------------------------ types */

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Word {
    pub id: String,
    pub word: String,
    pub article: String,
    pub translation: String,
    pub sentence: String,
    pub grammar_info: String,
    pub category: Vec<String>,
    pub repetition: i64,
    pub interval: i64,
    pub ease_factor: f64,
    pub next_review: String,
    pub difficulty_level: i64,
    pub mistakes: i64,
    pub reviews: i64,
    /// failed reviews ("Again"); the difficulty is lapses / reviews
    pub lapses: i64,
    pub last_review: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

/// A new word, or the fields an edit changes (everything optional).
#[derive(Deserialize, Default, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct WordInput {
    pub word: Option<String>,
    pub article: Option<String>,
    pub translation: Option<String>,
    pub sentence: Option<String>,
    pub grammar_info: Option<String>,
    pub category: Option<Vec<String>>,
    pub repetition: Option<i64>,
    pub interval: Option<i64>,
    pub ease_factor: Option<f64>,
    pub next_review: Option<String>,
    pub difficulty_level: Option<i64>,
    pub mistakes: Option<i64>,
    pub reviews: Option<i64>,
    pub lapses: Option<i64>,
    pub last_review: Option<String>,
    pub created_at: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DailyStat {
    pub date: String,
    pub review_count: i64,
    pub practice_count: i64,
    pub new_words: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Highscore {
    pub mode: String,
    pub best_score: i64,
    pub best_combo: i64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Story {
    pub id: i64,
    pub created_at: String,
    pub data: serde_json::Value,
}

/* ------------------------------------------------------------------ helpers */

pub fn now_iso() -> String {
    Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

pub fn today_local() -> String {
    Local::now().format("%Y-%m-%d").to_string()
}

/// Local midnight at the start of today, as stored-format UTC text.
pub fn start_of_today_utc() -> String {
    let start = Local::now().date_naive().and_hms_opt(0, 0, 0).expect("valid time");
    match start.and_local_timezone(Local) {
        chrono::LocalResult::Single(t) | chrono::LocalResult::Ambiguous(t, _) => t.with_timezone(&Utc).to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
        chrono::LocalResult::None => now_iso(),
    }
}

/// The last millisecond of today (local time), as stored-format UTC text.
pub fn end_of_today_utc() -> String {
    let end = Local::now().date_naive().and_hms_milli_opt(23, 59, 59, 999).expect("valid time");
    match end.and_local_timezone(Local) {
        chrono::LocalResult::Single(t) | chrono::LocalResult::Ambiguous(t, _) => t.with_timezone(&Utc).to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
        chrono::LocalResult::None => now_iso(),
    }
}

/// The local calendar day (YYYY-MM-DD) of a stored RFC 3339 time.
fn local_day(iso: &str) -> Option<String> {
    DateTime::parse_from_rfc3339(iso).ok().map(|d| d.with_timezone(&Local).format("%Y-%m-%d").to_string())
}

/// Accepts any RFC 3339 / ISO date (also a bare `YYYY-MM-DD` or Supabase's
/// `2026-08-27 10:11:12.123+00`) and returns it as UTC RFC 3339.
pub fn normalize_date(s: &str) -> Option<String> {
    let t = s.trim();
    if t.is_empty() {
        return None;
    }
    if let Ok(d) = DateTime::parse_from_rfc3339(t) {
        return Some(d.with_timezone(&Utc).to_rfc3339_opts(chrono::SecondsFormat::Millis, true));
    }
    // Postgres text output: "2026-08-27 10:11:12.123456+00"
    let pg = t.replacen(' ', "T", 1);
    let pg = if pg.ends_with("+00") || pg.ends_with("-00") { format!("{pg}:00") } else { pg };
    if let Ok(d) = DateTime::parse_from_rfc3339(&pg) {
        return Some(d.with_timezone(&Utc).to_rfc3339_opts(chrono::SecondsFormat::Millis, true));
    }
    for f in ["%Y-%m-%dT%H:%M:%S%.f", "%Y-%m-%d %H:%M:%S%.f", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M:%S"] {
        if let Ok(n) = chrono::NaiveDateTime::parse_from_str(t, f) {
            return Some(n.and_utc().to_rfc3339_opts(chrono::SecondsFormat::Millis, true));
        }
    }
    if let Ok(d) = chrono::NaiveDate::parse_from_str(t, "%Y-%m-%d") {
        return Some(d.and_hms_opt(0, 0, 0)?.and_utc().to_rfc3339_opts(chrono::SecondsFormat::Millis, true));
    }
    None
}

fn clean_article(a: &str) -> String {
    match a.trim().to_lowercase().as_str() {
        "der" => "der".into(),
        "die" => "die".into(),
        "das" => "das".into(),
        _ => "none".into(),
    }
}

fn clean_categories(c: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for x in c {
        // letters outside ASCII too ("Öğe" = "öğe"), like the web app
        let t: String = x.trim().chars().take(40).collect();
        if !t.is_empty() && !out.iter().any(|o| o.to_lowercase() == t.to_lowercase()) {
            out.push(t);
        }
    }
    if out.is_empty() {
        out.push("Genel".into());
    }
    out
}

pub(crate) fn row_to_word(r: &Row) -> rusqlite::Result<Word> {
    let cat: String = r.get("category")?;
    Ok(Word {
        id: r.get("id")?,
        word: r.get("word")?,
        article: r.get("article")?,
        translation: r.get("translation")?,
        sentence: r.get("sentence")?,
        grammar_info: r.get("grammar_info")?,
        category: serde_json::from_str(&cat).unwrap_or_else(|_| vec!["Genel".into()]),
        repetition: r.get("repetition")?,
        interval: r.get("interval")?,
        ease_factor: r.get("ease_factor")?,
        next_review: r.get("next_review")?,
        difficulty_level: r.get("difficulty_level")?,
        mistakes: r.get("mistakes")?,
        reviews: r.get("reviews")?,
        lapses: r.get("lapses")?,
        last_review: r.get("last_review")?,
        created_at: r.get("created_at")?,
        updated_at: r.get("updated_at")?,
    })
}

pub(crate) const SELECT_WORD: &str = "SELECT id, word, article, translation, sentence, grammar_info, category, repetition, interval, \
     ease_factor, next_review, difficulty_level, mistakes, reviews, lapses, last_review, created_at, updated_at FROM words";

/* ------------------------------------------------------------------ words */

pub fn all_words(c: &Connection) -> Result<Vec<Word>, String> {
    let mut st = c
        .prepare(&format!("{SELECT_WORD} ORDER BY created_at DESC, id"))
        .map_err(|e| e.to_string())?;
    let rows = st.query_map([], row_to_word).map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

pub fn get_word(c: &Connection, id: &str) -> Result<Word, String> {
    c.query_row(&format!("{SELECT_WORD} WHERE id = ?1"), params![id], row_to_word)
        .map_err(|e| format!("Kelime bulunamadı: {e}"))
}

/// Inserts a word. `bump_stats` counts it as added today (not for imports).
pub fn add_word(c: &Connection, input: &WordInput, bump_stats: bool) -> Result<Word, String> {
    let word = input.word.as_deref().unwrap_or("").trim().to_string();
    if word.is_empty() {
        return Err("Kelime boş olamaz.".into());
    }
    let now = now_iso();
    let id = uuid::Uuid::new_v4().to_string();
    let cats = clean_categories(input.category.as_deref().unwrap_or(&[]));
    let next = input.next_review.as_deref().and_then(normalize_date).unwrap_or_else(|| now.clone());
    let created = input.created_at.as_deref().and_then(normalize_date).unwrap_or_else(|| now.clone());
    let last = input.last_review.as_deref().and_then(normalize_date);
    c.execute(
        "INSERT INTO words (id, word, article, translation, sentence, grammar_info, category, repetition, interval,
            ease_factor, next_review, difficulty_level, mistakes, reviews, last_review, created_at, updated_at, counted, lapses)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19)",
        params![
            id,
            word,
            clean_article(input.article.as_deref().unwrap_or("none")),
            input.translation.as_deref().unwrap_or("").trim(),
            input.sentence.as_deref().unwrap_or("").trim(),
            input.grammar_info.as_deref().unwrap_or("").trim(),
            serde_json::to_string(&cats).unwrap(),
            input.repetition.unwrap_or(0).max(0),
            input.interval.unwrap_or(1).clamp(0, 3650),
            input.ease_factor.unwrap_or(2.5).clamp(1.3, 5.0),
            next,
            input.difficulty_level.unwrap_or(0).clamp(0, 100),
            input.mistakes.unwrap_or(0).max(0),
            input.reviews.unwrap_or(0).max(0),
            last,
            created,
            now,
            bump_stats as i64,
            input.lapses.unwrap_or(0).clamp(0, input.reviews.unwrap_or(0).max(0)),
        ],
    )
    .map_err(|e| format!("Kelime eklenemedi: {e}"))?;
    if bump_stats {
        bump_daily(c, 0, 0, 1)?;
    }
    get_word(c, &id)
}

pub fn update_word(c: &Connection, id: &str, p: &WordInput) -> Result<Word, String> {
    let mut sets: Vec<String> = Vec::new();
    let mut vals: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();
    let mut push = |col: &str, v: Box<dyn rusqlite::ToSql>| {
        vals.push(v);
        sets.push(format!("{col} = ?{}", vals.len()));
    };
    if let Some(v) = &p.word {
        let v = v.trim().to_string();
        if v.is_empty() {
            return Err("Kelime boş olamaz.".into());
        }
        push("word", Box::new(v));
    }
    if let Some(v) = &p.article {
        push("article", Box::new(clean_article(v)));
    }
    if let Some(v) = &p.translation {
        push("translation", Box::new(v.trim().to_string()));
    }
    if let Some(v) = &p.sentence {
        push("sentence", Box::new(v.trim().to_string()));
    }
    if let Some(v) = &p.grammar_info {
        push("grammar_info", Box::new(v.trim().to_string()));
    }
    if let Some(v) = &p.category {
        push("category", Box::new(serde_json::to_string(&clean_categories(v)).unwrap()));
    }
    if let Some(v) = p.repetition {
        push("repetition", Box::new(v.max(0)));
    }
    if let Some(v) = p.interval {
        push("interval", Box::new(v.clamp(0, 3650)));
    }
    if let Some(v) = p.ease_factor {
        push("ease_factor", Box::new(v.clamp(1.3, 5.0)));
    }
    if let Some(v) = &p.next_review {
        let d = normalize_date(v).ok_or("Tarih anlaşılamadı.")?;
        push("next_review", Box::new(d));
    }
    if let Some(v) = p.difficulty_level {
        push("difficulty_level", Box::new(v.clamp(0, 100)));
    }
    if let Some(v) = p.mistakes {
        push("mistakes", Box::new(v.max(0)));
    }
    if let Some(v) = p.reviews {
        push("reviews", Box::new(v.max(0)));
    }
    if let Some(v) = p.lapses {
        push("lapses", Box::new(v.max(0)));
    }
    if let Some(v) = &p.last_review {
        push("last_review", Box::new(normalize_date(v)));
    }
    push("updated_at", Box::new(now_iso()));
    vals.push(Box::new(id.to_string()));
    let sql = format!("UPDATE words SET {} WHERE id = ?{}", sets.join(", "), vals.len());
    let n = c
        .execute(&sql, rusqlite::params_from_iter(vals.iter().map(|b| b.as_ref())))
        .map_err(|e| format!("Kelime güncellenemedi: {e}"))?;
    if n == 0 {
        return Err("Kelime bulunamadı.".into());
    }
    get_word(c, id)
}

pub fn delete_words(c: &mut Connection, ids: &[String]) -> Result<usize, String> {
    let tx = c.transaction().map_err(|e| e.to_string())?;
    let today = today_local();
    let mut n = 0;
    let mut added_today = 0;
    for id in ids {
        // a word added by hand today and deleted again should not stay in today's "new words";
        // an imported one never counted, so it takes nothing off
        let row: Option<(String, i64)> = tx
            .query_row("SELECT created_at, counted FROM words WHERE id = ?1", params![id], |r| Ok((r.get(0)?, r.get(1)?)))
            .ok();
        crate::sync::bury(&tx, id)?;
        let removed = tx.execute("DELETE FROM words WHERE id = ?1", params![id]).map_err(|e| e.to_string())?;
        if removed > 0 && row.as_ref().is_some_and(|(c, n)| *n == 1 && local_day(c).as_deref() == Some(today.as_str())) {
            added_today += 1;
        }
        n += removed;
    }
    if added_today > 0 {
        tx.execute(
            "UPDATE daily_stats SET new_words = MAX(0, new_words - ?1) WHERE date = ?2",
            params![added_today, today],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(n)
}

/// One review answer: the SRS fields the app computed, plus today's counter.
pub fn review_word(c: &mut Connection, id: &str, p: &WordInput, failed: bool) -> Result<Word, String> {
    let tx = c.transaction().map_err(|e| e.to_string())?;
    let mut patch = p.clone();
    let cur = get_word(&tx, id)?;
    patch.reviews = Some(cur.reviews + 1);
    patch.last_review = Some(now_iso());
    let lapses = cur.lapses.min(cur.reviews) + failed as i64;
    patch.lapses = Some(lapses);
    if failed {
        patch.mistakes = Some(cur.mistakes + 1);
    }
    // difficulty index: share of failed reviews among all reviews (0-100); practice
    // mistakes count elsewhere, so they never make a word look harder than its reviews say
    let total = (cur.reviews + 1) as f64;
    patch.difficulty_level = Some(((lapses as f64 / total) * 100.0).round().clamp(0.0, 100.0) as i64);
    let w = update_word(&tx, id, &patch)?;
    bump_daily(&tx, 1, 0, 0)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(w)
}

/// Takes one review back: the word gets its fields from before the answer (also an empty
/// "last review") and the day the answer was counted on loses it again.
pub fn undo_review(c: &mut Connection, id: &str, before: &WordInput, day: &str) -> Result<Word, String> {
    let tx = c.transaction().map_err(|e| e.to_string())?;
    let mut patch = before.clone();
    patch.last_review = None;
    update_word(&tx, id, &patch)?;
    let last = before.last_review.as_deref().and_then(normalize_date);
    tx.execute("UPDATE words SET last_review = ?1 WHERE id = ?2", params![last, id]).map_err(|e| e.to_string())?;
    tx.execute("UPDATE daily_stats SET review_count = MAX(0, review_count - 1) WHERE date = ?1", params![day])
        .map_err(|e| e.to_string())?;
    let w = get_word(&tx, id)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(w)
}

pub fn bump_mistakes(c: &Connection, id: &str, delta: i64) -> Result<i64, String> {
    c.execute(
        "UPDATE words SET mistakes = MAX(0, mistakes + ?1), updated_at = ?2 WHERE id = ?3",
        params![delta, now_iso(), id],
    )
    .map_err(|e| e.to_string())?;
    c.query_row("SELECT mistakes FROM words WHERE id = ?1", params![id], |r| r.get(0))
        .map_err(|e| e.to_string())
}

/* ------------------------------------------------------------------ statistics */

pub fn bump_daily(c: &Connection, review: i64, practice: i64, new_words: i64) -> Result<(), String> {
    c.execute(
        "INSERT INTO daily_stats (date, review_count, practice_count, new_words) VALUES (?1, MAX(0, ?2), MAX(0, ?3), MAX(0, ?4))
         ON CONFLICT(date) DO UPDATE SET review_count = MAX(0, review_count + ?2),
             practice_count = MAX(0, practice_count + ?3), new_words = MAX(0, new_words + ?4)",
        params![today_local(), review, practice, new_words],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn daily_stats(c: &Connection) -> Result<Vec<DailyStat>, String> {
    let mut st = c
        .prepare("SELECT date, review_count, practice_count, new_words FROM daily_stats ORDER BY date")
        .map_err(|e| e.to_string())?;
    let rows = st
        .query_map([], |r| {
            Ok(DailyStat { date: r.get(0)?, review_count: r.get(1)?, practice_count: r.get(2)?, new_words: r.get(3)? })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

pub fn highscores(c: &Connection) -> Result<Vec<Highscore>, String> {
    let mut st = c.prepare("SELECT mode, best_score, best_combo FROM highscores").map_err(|e| e.to_string())?;
    let rows = st
        .query_map([], |r| Ok(Highscore { mode: r.get(0)?, best_score: r.get(1)?, best_combo: r.get(2)? }))
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

/// Keeps the better of the stored and the new score / combo. Returns true when a record was broken.
pub fn save_highscore(c: &Connection, mode: &str, score: i64, combo: i64) -> Result<bool, String> {
    let old: Option<(i64, i64)> = c
        .query_row("SELECT best_score, best_combo FROM highscores WHERE mode = ?1", params![mode], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .optional()
        .map_err(|e| e.to_string())?;
    let (os, oc) = old.unwrap_or((0, 0));
    if score <= os && combo <= oc {
        return Ok(false);
    }
    c.execute(
        "INSERT INTO highscores (mode, best_score, best_combo, updated_at) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(mode) DO UPDATE SET best_score = ?2, best_combo = ?3, updated_at = ?4",
        params![mode, score.max(os), combo.max(oc), now_iso()],
    )
    .map_err(|e| e.to_string())?;
    Ok(score > os)
}

/* ------------------------------------------------------------------ stories */

pub fn stories(c: &Connection) -> Result<Vec<Story>, String> {
    let mut st = c
        .prepare("SELECT id, created_at, data FROM stories ORDER BY id DESC LIMIT 50")
        .map_err(|e| e.to_string())?;
    let rows = st
        .query_map([], |r| {
            let d: String = r.get(2)?;
            Ok(Story { id: r.get(0)?, created_at: r.get(1)?, data: serde_json::from_str(&d).unwrap_or(serde_json::Value::Null) })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

pub fn save_story(c: &Connection, data: &serde_json::Value) -> Result<Story, String> {
    let now = now_iso();
    c.execute("INSERT INTO stories (created_at, data) VALUES (?1, ?2)", params![now, data.to_string()])
        .map_err(|e| e.to_string())?;
    let id = c.last_insert_rowid();
    // keep the 50 newest
    c.execute("DELETE FROM stories WHERE id NOT IN (SELECT id FROM stories ORDER BY id DESC LIMIT 50)", [])
        .map_err(|e| e.to_string())?;
    Ok(Story { id, created_at: now, data: data.clone() })
}

pub fn delete_story(c: &Connection, id: i64) -> Result<(), String> {
    c.execute("DELETE FROM stories WHERE id = ?1", params![id]).map_err(|e| e.to_string())?;
    Ok(())
}

/* ------------------------------------------------------------------ reminder queries */

pub struct Summary {
    pub due: i64,
    pub today_activity: i64,
    pub streak: i64,
}

pub fn summary(c: &Connection) -> Summary {
    // due from the start of its day, like the app (srs.ts isDue)
    let until = end_of_today_utc();
    let due: i64 = c
        .query_row("SELECT COUNT(*) FROM words WHERE next_review <= ?1", params![until], |r| r.get(0))
        .unwrap_or(0);
    let stats = daily_stats(c).unwrap_or_default();
    let active = |d: &str| stats.iter().any(|s| s.date == d && s.review_count + s.practice_count > 0);
    let today = today_local();
    let today_activity = stats.iter().find(|s| s.date == today).map(|s| s.review_count + s.practice_count).unwrap_or(0);
    let mut streak = 0;
    let today_d = Local::now().date_naive();
    for i in 0..400 {
        let d = (today_d - chrono::Duration::days(i)).format("%Y-%m-%d").to_string();
        if active(&d) {
            streak += 1;
        } else if i > 0 {
            break;
        }
    }
    Summary { due, today_activity, streak }
}

/* ------------------------------------------------------------------ maintenance */

pub fn counts(c: &Connection) -> (i64, i64, i64) {
    let w = c.query_row("SELECT COUNT(*) FROM words", [], |r| r.get(0)).unwrap_or(0);
    let d = c.query_row("SELECT COUNT(*) FROM daily_stats", [], |r| r.get(0)).unwrap_or(0);
    let s = c.query_row("SELECT COUNT(*) FROM stories", [], |r| r.get(0)).unwrap_or(0);
    (w, d, s)
}

/// Deletes all words, statistics, records and stories (after a backup was made).
pub fn wipe(c: &Connection) -> Result<(), String> {
    crate::sync::forget(c)?;
    c.execute_batch("DELETE FROM words; DELETE FROM daily_stats; DELETE FROM highscores; DELETE FROM stories; VACUUM;")
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mem() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        migrate(&c).unwrap();
        c
    }

    #[test]
    fn tidy_folds_the_wal_back_and_compacts() {
        let path = std::env::temp_dir().join(format!("ws-tidy-{}.db", std::process::id()));
        let wal = path.with_extension("db-wal");
        let _ = std::fs::remove_file(&path);
        {
            let mut c = open(&path).unwrap();
            for i in 0..3000 {
                add_word(&c, &WordInput { word: Some(format!("Wort{i}")), translation: Some("x".repeat(400)), ..Default::default() }, false).unwrap();
            }
            let ids: Vec<String> = all_words(&c).unwrap().into_iter().map(|w| w.id).collect();
            delete_words(&mut c, &ids).unwrap();
            assert!(std::fs::metadata(&wal).map(|m| m.len()).unwrap_or(0) > 0);
            let before: i64 = c.query_row("PRAGMA freelist_count", [], |r| r.get(0)).unwrap();
            tidy(&c);
            let after: i64 = c.query_row("PRAGMA freelist_count", [], |r| r.get(0)).unwrap();
            assert!(before > 256 && after < before, "{before} -> {after}");
            assert_eq!(std::fs::metadata(&wal).map(|m| m.len()).unwrap_or(0), 0);
        }
        for f in [path.clone(), wal, path.with_extension("db-shm")] {
            let _ = std::fs::remove_file(f);
        }
    }

    #[test]
    fn deleting_a_word_added_today_lowers_todays_new_words() {
        let mut c = mem();
        let w = add_word(&c, &WordInput { word: Some("Haus".into()), ..Default::default() }, true).unwrap();
        assert_eq!(daily_stats(&c).unwrap()[0].new_words, 1);
        delete_words(&mut c, &[w.id]).unwrap();
        assert_eq!(daily_stats(&c).unwrap()[0].new_words, 0);
    }

    #[test]
    fn deleting_an_imported_word_leaves_todays_new_words_alone() {
        let mut c = mem();
        add_word(&c, &WordInput { word: Some("Haus".into()), ..Default::default() }, true).unwrap();
        add_word(&c, &WordInput { word: Some("Baum".into()), ..Default::default() }, true).unwrap();
        let imported: Vec<String> = (0..5)
            .map(|i| add_word(&c, &WordInput { word: Some(format!("Wort{i}")), ..Default::default() }, false).unwrap().id)
            .collect();
        delete_words(&mut c, &imported).unwrap();
        assert_eq!(daily_stats(&c).unwrap()[0].new_words, 2);
    }

    #[test]
    fn undo_takes_the_review_back_completely() {
        let mut c = mem();
        let w = add_word(&c, &WordInput { word: Some("Haus".into()), ..Default::default() }, false).unwrap();
        let before = WordInput {
            repetition: Some(w.repetition), interval: Some(w.interval), ease_factor: Some(w.ease_factor),
            next_review: Some(w.next_review.clone()), mistakes: Some(w.mistakes), reviews: Some(w.reviews), lapses: Some(w.lapses),
            last_review: w.last_review.clone(), difficulty_level: Some(w.difficulty_level), ..Default::default()
        };
        let answer = WordInput { repetition: Some(0), interval: Some(1), ease_factor: Some(1.7), next_review: Some("2030-01-02T00:00:00.000Z".into()), ..Default::default() };
        let r = review_word(&mut c, &w.id, &answer, true).unwrap();
        assert_eq!((r.reviews, r.mistakes, r.difficulty_level), (1, 1, 100));
        assert!(r.last_review.is_some());
        assert_eq!(daily_stats(&c).unwrap()[0].review_count, 1);
        let u = undo_review(&mut c, &w.id, &before, &today_local()).unwrap();
        assert_eq!((u.reviews, u.mistakes, u.difficulty_level, u.repetition, u.interval), (0, 0, 0, 0, 1));
        assert_eq!(u.next_review, w.next_review);
        assert_eq!(u.ease_factor, w.ease_factor);
        assert_eq!(u.last_review, None);
        assert_eq!(u.lapses, 0);
        assert_eq!(daily_stats(&c).unwrap()[0].review_count, 0);
        // a second undo on the same day never goes below zero
        undo_review(&mut c, &w.id, &before, &today_local()).unwrap();
        assert_eq!(daily_stats(&c).unwrap()[0].review_count, 0);
    }

    #[test]
    fn difficulty_comes_from_reviews_not_from_practice_or_imported_mistakes() {
        let mut c = mem();
        // imported from the web app: 4 mistakes, no reviews here yet
        let w = add_word(&c, &WordInput { word: Some("Haus".into()), mistakes: Some(4), ..Default::default() }, false).unwrap();
        bump_mistakes(&c, &w.id, 3).unwrap(); // practice
        let good = WordInput { repetition: Some(1), interval: Some(1), next_review: Some("2030-01-02T00:00:00.000Z".into()), ..Default::default() };
        let r = review_word(&mut c, &w.id, &good, false).unwrap();
        assert_eq!((r.reviews, r.lapses, r.difficulty_level, r.mistakes), (1, 0, 0, 7));
        let r = review_word(&mut c, &w.id, &good, true).unwrap();
        assert_eq!((r.reviews, r.lapses, r.difficulty_level), (2, 1, 50));
        let r = review_word(&mut c, &w.id, &good, false).unwrap();
        assert_eq!(r.difficulty_level, 33);
    }

    #[test]
    fn daily_counters_can_go_down_but_not_below_zero() {
        let c = mem();
        bump_daily(&c, 2, 1, 0).unwrap();
        bump_daily(&c, -1, -3, -1).unwrap();
        let d = &daily_stats(&c).unwrap()[0];
        assert_eq!((d.review_count, d.practice_count, d.new_words), (1, 0, 0));
    }

    #[test]
    fn an_older_database_gets_the_counted_column() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(
            "CREATE TABLE words (id TEXT PRIMARY KEY, word TEXT NOT NULL, article TEXT NOT NULL DEFAULT 'none',
             translation TEXT NOT NULL DEFAULT '', sentence TEXT NOT NULL DEFAULT '', grammar_info TEXT NOT NULL DEFAULT '',
             category TEXT NOT NULL DEFAULT '[\"Genel\"]', repetition INTEGER NOT NULL DEFAULT 0, interval INTEGER NOT NULL DEFAULT 1,
             ease_factor REAL NOT NULL DEFAULT 2.5, next_review TEXT NOT NULL, difficulty_level INTEGER NOT NULL DEFAULT 0,
             mistakes INTEGER NOT NULL DEFAULT 0, reviews INTEGER NOT NULL DEFAULT 0, last_review TEXT,
             created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
             INSERT INTO words (id, word, next_review, created_at, updated_at) VALUES ('a', 'alt', '2020-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z');",
        )
        .unwrap();
        c.execute("INSERT INTO words (id, word, next_review, created_at, updated_at) VALUES ('b', 'heute', ?1, ?1, ?1)", params![now_iso()]).unwrap();
        migrate(&c).unwrap();
        migrate(&c).unwrap();
        let n = |id: &str| c.query_row("SELECT counted FROM words WHERE id = ?1", params![id], |r| r.get::<_, i64>(0)).unwrap();
        assert_eq!((n("a"), n("b")), (0, 1));
        let l = |id: &str| c.query_row("SELECT lapses FROM words WHERE id = ?1", params![id], |r| r.get::<_, i64>(0)).unwrap();
        assert_eq!(l("a"), 0);
        assert_eq!(all_words(&c).unwrap().len(), 2);
    }

    #[test]
    fn add_update_delete_roundtrip() {
        let mut c = mem();
        let w = add_word(
            &c,
            &WordInput {
                word: Some("  Haus ".into()),
                article: Some("DAS".into()),
                translation: Some("ev".into()),
                category: Some(vec!["Ev/Eşyalar".into(), "ev/eşyalar".into(), " ".into()]),
                ..Default::default()
            },
            true,
        )
        .unwrap();
        assert_eq!(w.word, "Haus");
        assert_eq!(w.article, "das");
        assert_eq!(w.category, vec!["Ev/Eşyalar".to_string()]);
        let u = update_word(&c, &w.id, &WordInput { translation: Some("bina, ev".into()), ..Default::default() }).unwrap();
        assert_eq!(u.translation, "bina, ev");
        assert_eq!(u.word, "Haus");
        assert!(update_word(&c, &w.id, &WordInput { word: Some(" ".into()), ..Default::default() }).is_err());
        assert_eq!(all_words(&c).unwrap().len(), 1);
        assert_eq!(daily_stats(&c).unwrap()[0].new_words, 1);
        assert_eq!(delete_words(&mut c, &[w.id.clone()]).unwrap(), 1);
        assert!(all_words(&c).unwrap().is_empty());
    }

    #[test]
    fn review_counts_and_difficulty() {
        let mut c = mem();
        let w = add_word(&c, &WordInput { word: Some("gehen".into()), ..Default::default() }, false).unwrap();
        let r = review_word(&mut c, &w.id, &WordInput { repetition: Some(0), interval: Some(1), ..Default::default() }, true).unwrap();
        assert_eq!(r.reviews, 1);
        assert_eq!(r.mistakes, 1);
        assert_eq!(r.difficulty_level, 100);
        let r = review_word(&mut c, &w.id, &WordInput { repetition: Some(1), ..Default::default() }, false).unwrap();
        assert_eq!(r.difficulty_level, 50);
        assert!(r.last_review.is_some());
        assert_eq!(daily_stats(&c).unwrap()[0].review_count, 2);
        assert_eq!(bump_mistakes(&c, &w.id, -5).unwrap(), 0);
    }

    #[test]
    fn highscore_keeps_the_best() {
        let c = mem();
        assert!(save_highscore(&c, "quiz", 100, 5).unwrap());
        assert!(!save_highscore(&c, "quiz", 50, 3).unwrap());
        assert!(!save_highscore(&c, "quiz", 90, 9).unwrap()); // combo better, score not
        let h = highscores(&c).unwrap();
        assert_eq!((h[0].best_score, h[0].best_combo), (100, 9));
    }

    #[test]
    fn dates_from_supabase_are_understood() {
        assert_eq!(normalize_date("2026-08-27T10:11:12.5+04:00").unwrap(), "2026-08-27T06:11:12.500Z");
        assert_eq!(normalize_date("2026-08-27 10:11:12.123456+00").unwrap(), "2026-08-27T10:11:12.123Z");
        assert_eq!(normalize_date("2026-08-27").unwrap(), "2026-08-27T00:00:00.000Z");
        assert!(normalize_date("dün").is_none());
    }
}
