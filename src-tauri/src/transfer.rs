//! Import and export of the word list.
//!
//! Import understands three kinds of files:
//! * the web app's Excel export (headers in Turkish, Azerbaijani or German, `-` for
//!   empty cells, categories joined with ", ", no learning progress),
//! * the `words` table downloaded from the Supabase dashboard as CSV (snake_case
//!   headers, categories as a Postgres array `{Genel,"Yiyecek/İçecek"}`, with the
//!   full learning progress),
//! * this app's own Excel / CSV export (both of the above columns).
//!
//! Export writes a styled Excel sheet or a full CSV backup.

use crate::db::{self, Word, WordInput};
use calamine::{open_workbook_auto, Data, Reader};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ImportRow {
    pub word: String,
    pub article: String,
    pub translation: String,
    pub sentence: String,
    pub grammar_info: String,
    pub category: Vec<String>,
    pub repetition: Option<i64>,
    pub interval: Option<i64>,
    pub ease_factor: Option<f64>,
    pub next_review: Option<String>,
    pub difficulty_level: Option<i64>,
    pub mistakes: Option<i64>,
    #[serde(default)]
    pub reviews: Option<i64>,
    #[serde(default)]
    pub lapses: Option<i64>,
    #[serde(default)]
    pub last_review: Option<String>,
    pub created_at: Option<String>,
    /// filled by the preview: the same word (and article) is already in the list
    pub exists: bool,
    /// Supabase `user_id`: whose word it was on the web (empty for Excel files)
    #[serde(default)]
    pub owner: String,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ImportPreview {
    /// "excel" | "supabase" | "csv"
    pub format: String,
    pub file_name: String,
    pub columns: Vec<String>,
    pub has_progress: bool,
    pub rows: Vec<ImportRow>,
    pub skipped_empty: usize,
    pub duplicates_in_file: usize,
    pub existing: usize,
    /// accounts found in a Supabase file, most words first (empty when there is one or none)
    pub owners: Vec<Owner>,
    /// the account whose words `rows` holds
    pub owner: Option<String>,
    /// a Supabase `daily_stats` file: one entry per day (then `rows` is empty)
    pub days: Vec<StatDay>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StatDay {
    pub date: String,
    pub review_count: i64,
    pub practice_count: i64,
    /// the same day already has activity in this app
    #[serde(default)]
    pub exists: bool,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Owner {
    pub id: String,
    pub count: usize,
}

#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub added: usize,
    pub updated: usize,
    pub skipped: usize,
}

/* ------------------------------------------------------------------ header detection */

fn norm_header(s: &str) -> String {
    s.trim().to_lowercase().replace(['_', '-'], " ").split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Which field a header names (None = column ignored).
pub fn header_field(h: &str) -> Option<&'static str> {
    let n = norm_header(h);
    let f = match n.as_str() {
        "almanca kelime" | "almanca söz" | "deutsches wort" | "german word" | "word" | "wort" | "kelime" | "söz" => "word",
        "artikel" | "artikl" | "article" => "article",
        "anlamı" | "anlam" | "mənası" | "məna" | "bedeutung" | "meaning" | "translation" | "übersetzung" => "translation",
        "çoğul / çekim" | "cəm / təsrif" | "plural / konjugation" | "plural / conjugation" | "grammar" | "grammar info"
        | "grammarinfo" | "gramer" | "gramer notu" | "qrammatika" | "grammatik" => "grammar_info",
        "kategori" | "kateqoriya" | "kategorie" | "category" | "categories" => "category",
        "örnek cümle" | "nümunə cümlə" | "beispielsatz" | "example sentence" | "sentence" | "satz" => "sentence",
        "repetition" => "repetition",
        "interval" => "interval",
        "ease factor" => "ease_factor",
        "next review" => "next_review",
        "difficulty level" => "difficulty_level",
        "mistakes" => "mistakes",
        "reviews" => "reviews",
        "lapses" => "lapses",
        "last review" => "last_review",
        "created at" => "created_at",
        "user id" => "owner",
        _ => return None,
    };
    Some(f)
}

/// Cell text: "-" (the web export's empty mark) counts as empty.
fn cell_text(s: &str) -> String {
    let t = s.trim();
    if t == "-" || t == "—" {
        String::new()
    } else {
        t.to_string()
    }
}

/// "Genel, Seyahat" or a Postgres array `{Genel,"Yiyecek/İçecek"}` or JSON `["a","b"]`.
pub fn parse_categories(s: &str) -> Vec<String> {
    let t = s.trim();
    if t.is_empty() || t == "-" {
        return Vec::new();
    }
    if t.starts_with('[') {
        if let Ok(v) = serde_json::from_str::<Vec<String>>(t) {
            return v.into_iter().map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).collect();
        }
    }
    let inner = if t.starts_with('{') && t.ends_with('}') { &t[1..t.len() - 1] } else { t };
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut quoted = false;
    let mut chars = inner.chars().peekable();
    while let Some(ch) = chars.next() {
        match ch {
            '"' => quoted = !quoted,
            '\\' if quoted => {
                if let Some(n) = chars.next() {
                    cur.push(n);
                }
            }
            ',' | ';' if !quoted => {
                let v = cur.trim().to_string();
                if !v.is_empty() {
                    out.push(v);
                }
                cur.clear();
            }
            _ => cur.push(ch),
        }
    }
    let v = cur.trim().to_string();
    if !v.is_empty() {
        out.push(v);
    }
    out
}

fn parse_int(s: &str) -> Option<i64> {
    let t = s.trim();
    t.parse::<i64>().ok().or_else(|| t.replace(',', ".").parse::<f64>().ok().map(|f| f.round() as i64))
}

fn parse_float(s: &str) -> Option<f64> {
    s.trim().replace(',', ".").parse::<f64>().ok()
}

/// Turns a table (first row = headers) into import rows.
pub fn rows_from_table(table: &[Vec<String>]) -> Result<(Vec<String>, Vec<ImportRow>, usize), String> {
    // the header row is the first row in the first 5 that names the word column
    let (hi, header) = table
        .iter()
        .enumerate()
        .take(5)
        .find(|(_, r)| r.iter().any(|c| header_field(c) == Some("word")))
        .ok_or("NO_HEADER")?;
    let map: Vec<Option<&'static str>> = header.iter().map(|h| header_field(h)).collect();
    let mut cols: Vec<String> = Vec::new();
    for c in map.iter().flatten() {
        if !cols.iter().any(|x| x == c) {
            cols.push(c.to_string());
        }
    }
    let mut rows = Vec::new();
    let mut empty = 0;
    for r in table.iter().skip(hi + 1) {
        let mut f: HashMap<&str, String> = HashMap::new();
        for (i, field) in map.iter().enumerate() {
            if let (Some(field), Some(v)) = (field, r.get(i)) {
                // two columns for one field ("Meaning" and "Bedeutung"): the first filled one counts
                if f.get(field).is_none_or(|old| cell_text(old).is_empty()) {
                    f.insert(field, v.clone());
                }
            }
        }
        let get = |k: &str| f.get(k).map(|s| cell_text(s)).unwrap_or_default();
        let word = get("word");
        if word.is_empty() {
            if r.iter().any(|c| !c.trim().is_empty()) {
                empty += 1;
            }
            continue;
        }
        let art = get("article").to_lowercase();
        // a word typed as "der Tisch" with no article column
        let (word, art) = if art.is_empty() {
            let lw = word.to_lowercase();
            match ["der ", "die ", "das "].iter().find(|p| lw.starts_with(**p)) {
                Some(p) if !f.contains_key("article") => (word[p.len()..].trim().to_string(), p.trim().to_string()),
                _ => (word, art),
            }
        } else {
            (word, art)
        };
        rows.push(ImportRow {
            word,
            article: if ["der", "die", "das"].contains(&art.as_str()) { art } else { "none".into() },
            translation: get("translation"),
            sentence: get("sentence"),
            grammar_info: get("grammar_info"),
            category: parse_categories(f.get("category").map(String::as_str).unwrap_or("")),
            repetition: f.get("repetition").and_then(|s| parse_int(s)),
            interval: f.get("interval").and_then(|s| parse_int(s)),
            ease_factor: f.get("ease_factor").and_then(|s| parse_float(s)),
            next_review: f.get("next_review").and_then(|s| db::normalize_date(s)),
            difficulty_level: f.get("difficulty_level").and_then(|s| parse_int(s)),
            mistakes: f.get("mistakes").and_then(|s| parse_int(s)),
            reviews: f.get("reviews").and_then(|s| parse_int(s)),
            lapses: f.get("lapses").and_then(|s| parse_int(s)),
            last_review: f.get("last_review").and_then(|s| db::normalize_date(s)),
            created_at: f.get("created_at").and_then(|s| db::normalize_date(s)),
            exists: false,
            owner: get("owner"),
        });
    }
    Ok((cols, rows, empty))
}

fn data_to_string(d: &Data) -> String {
    match d {
        Data::Empty => String::new(),
        Data::String(s) => s.clone(),
        Data::Float(f) => {
            if f.fract() == 0.0 && f.abs() < 1e15 {
                format!("{}", *f as i64)
            } else {
                f.to_string()
            }
        }
        Data::Int(i) => i.to_string(),
        Data::Bool(b) => b.to_string(),
        Data::DateTime(dt) => dt.as_datetime().map(|d| d.format("%Y-%m-%dT%H:%M:%S").to_string()).unwrap_or_default(),
        Data::DateTimeIso(s) | Data::DurationIso(s) => s.clone(),
        Data::Error(_) => String::new(),
    }
}

fn read_excel(path: &Path) -> Result<Vec<Vec<String>>, String> {
    let mut wb = open_workbook_auto(path).map_err(|e| format!("Excel dosyası açılamadı: {e}"))?;
    let names = wb.sheet_names().to_vec();
    // the first sheet that has a word column
    for name in names {
        let Ok(range) = wb.worksheet_range(&name) else { continue };
        let table: Vec<Vec<String>> = range.rows().map(|r| r.iter().map(data_to_string).collect()).collect();
        if table.iter().take(5).any(|r| r.iter().any(|c| header_field(c) == Some("word"))) {
            return Ok(table);
        }
    }
    Err("NO_HEADER".into())
}

/// Text in Windows' own (non-Unicode) code page, as Excel's plain "CSV" format writes it.
#[cfg(windows)]
fn decode_ansi(bytes: &[u8]) -> String {
    use windows::Win32::Globalization::{GetACP, MultiByteToWideChar, MULTI_BYTE_TO_WIDE_CHAR_FLAGS};
    unsafe {
        // a Windows set to UTF-8 has no code page of its own: Western European then
        let page = match GetACP() {
            65001 => 1252,
            p => p,
        };
        // A file saved on a Turkish Windows and read on a Western one: the two pages differ only
        // in these six bytes, ğ ı ş there and ð ý þ here, letters no German or Turkish word has.
        let page = if page == 1252 && bytes.iter().any(|b| matches!(b, 0xD0 | 0xDD | 0xDE | 0xF0 | 0xFD | 0xFE)) { 1254 } else { page };
        let n = MultiByteToWideChar(page, MULTI_BYTE_TO_WIDE_CHAR_FLAGS(0), bytes, None);
        if n > 0 {
            let mut wide = vec![0u16; n as usize];
            MultiByteToWideChar(page, MULTI_BYTE_TO_WIDE_CHAR_FLAGS(0), bytes, Some(&mut wide));
            return String::from_utf16_lossy(&wide);
        }
    }
    String::from_utf8_lossy(bytes).to_string()
}

#[cfg(not(windows))]
fn decode_ansi(bytes: &[u8]) -> String {
    bytes.iter().map(|b| *b as char).collect()
}

/// The text of a file: UTF-8, UTF-16 (Excel's "Unicode text") or the Windows code page.
/// Reading the last as UTF-8 would turn every ä, ö, ü, ß, ş, ğ into "�" without a word.
fn decode_text(bytes: &[u8]) -> String {
    let utf16 = |b: &[u8], f: fn([u8; 2]) -> u16| String::from_utf16_lossy(&b.chunks_exact(2).map(|c| f([c[0], c[1]])).collect::<Vec<u16>>());
    if let Some(rest) = bytes.strip_prefix(b"\xEF\xBB\xBF") {
        return String::from_utf8_lossy(rest).to_string();
    }
    if let Some(rest) = bytes.strip_prefix(b"\xFF\xFE") {
        return utf16(rest, u16::from_le_bytes);
    }
    if let Some(rest) = bytes.strip_prefix(b"\xFE\xFF") {
        return utf16(rest, u16::from_be_bytes);
    }
    match std::str::from_utf8(bytes) {
        Ok(t) => t.to_string(),
        Err(_) => decode_ansi(bytes),
    }
}

fn read_csv(path: &Path) -> Result<Vec<Vec<String>>, String> {
    let bytes = std::fs::read(path).map_err(|e| format!("Dosya okunamadı: {e}"))?;
    let text = decode_text(&bytes);
    // Excel in Turkish/German saves CSV with ';', "Unicode text" with tabs
    let first = text.lines().next().unwrap_or("");
    let count = |c: char| first.matches(c).count();
    let delim = if count('\t') > count(';').max(count(',')) {
        b'\t'
    } else if count(';') > count(',') {
        b';'
    } else {
        b','
    };
    let mut rd = csv::ReaderBuilder::new().has_headers(false).flexible(true).delimiter(delim).from_reader(text.as_bytes());
    let mut table = Vec::new();
    for rec in rd.records() {
        let rec = rec.map_err(|e| format!("CSV okunamadı: {e}"))?;
        table.push(rec.iter().map(|s| s.to_string()).collect());
    }
    Ok(table)
}

fn key_of(word: &str, article: &str) -> String {
    format!("{}|{}", article.to_lowercase(), word.trim().to_lowercase())
}

/// Accounts in the rows, most words first; empty unless there are two or more.
pub fn owners_of<'a>(ids: impl IntoIterator<Item = &'a str>) -> Vec<Owner> {
    let mut m: HashMap<&str, usize> = HashMap::new();
    for id in ids {
        *m.entry(id).or_default() += 1;
    }
    if m.len() < 2 {
        return Vec::new();
    }
    let mut v: Vec<Owner> = m.into_iter().map(|(id, count)| Owner { id: id.to_string(), count }).collect();
    v.sort_by(|a, b| b.count.cmp(&a.count).then(a.id.cmp(&b.id)));
    v
}

/// `owner`: for a Supabase file holding several accounts, whose words to take
/// (None = the account with the most words).
pub fn preview(c: &Connection, path: &Path, owner: Option<String>) -> Result<ImportPreview, String> {
    let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    let table = match ext.as_str() {
        "xlsx" | "xlsm" | "xls" | "ods" => read_excel(path)?,
        "csv" | "txt" | "tsv" => read_csv(path)?,
        _ => return Err("UNSUPPORTED".into()),
    };
    if let Some(p) = stats_preview(c, &table, owner.clone())? {
        return Ok(ImportPreview { file_name: path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(), ..p });
    }
    let (mut columns, mut rows, skipped_empty) = rows_from_table(&table)?;
    columns.retain(|c| c != "owner");
    let owners = owners_of(rows.iter().map(|r| r.owner.as_str()));
    let owner = if owners.is_empty() {
        None
    } else {
        let pick = owner.filter(|o| owners.iter().any(|x| &x.id == o)).unwrap_or_else(|| owners[0].id.clone());
        rows.retain(|r| r.owner == pick);
        Some(pick)
    };
    let has_progress = columns.iter().any(|c| c == "next_review" || c == "repetition");
    let format = if ext == "csv" && has_progress && columns.iter().any(|c| c == "ease_factor") {
        "supabase"
    } else if ext == "csv" {
        "csv"
    } else {
        "excel"
    };
    let existing_keys: std::collections::HashSet<String> =
        db::all_words(c)?.iter().map(|w| key_of(&w.word, &w.article)).collect();
    let mut seen = std::collections::HashSet::new();
    let mut dup_in_file = 0;
    let mut unique = Vec::new();
    for mut r in rows.drain(..) {
        let k = key_of(&r.word, &r.article);
        if !seen.insert(k.clone()) {
            dup_in_file += 1;
            continue;
        }
        r.exists = existing_keys.contains(&k);
        unique.push(r);
    }
    let existing = unique.iter().filter(|r| r.exists).count();
    Ok(ImportPreview {
        format: format.into(),
        file_name: path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(),
        columns,
        has_progress,
        rows: unique,
        skipped_empty,
        duplicates_in_file: dup_in_file,
        existing,
        owners,
        owner,
        days: Vec::new(),
    })
}

/* ------------------------------------------------------------------ daily stats (Supabase daily_stats.csv) */

/// The web version's `daily_stats` table: date, review_count, practice_count (and user_id).
/// None when the table is something else.
pub fn stats_preview(c: &Connection, table: &[Vec<String>], owner: Option<String>) -> Result<Option<ImportPreview>, String> {
    let Some(head) = table.first() else { return Ok(None) };
    let h: Vec<String> = head.iter().map(|x| norm_header(x)).collect();
    let col = |n: &str| h.iter().position(|x| x == n);
    let (Some(di), Some(ri)) = (col("date"), col("review count")) else { return Ok(None) };
    if h.iter().any(|x| header_field(x) == Some("word")) {
        return Ok(None);
    }
    let pi = col("practice count");
    let ui = col("user id");
    let cell = |r: &Vec<String>, i: Option<usize>| i.and_then(|i| r.get(i)).map(|s| s.trim().to_string()).unwrap_or_default();
    let mut all: Vec<(String, StatDay)> = Vec::new();
    for r in table.iter().skip(1) {
        let d = cell(r, Some(di));
        // "2026-10-09" or "2026-10-09 00:00:00+00": the day part
        let date = d.get(..10).unwrap_or("").to_string();
        if chrono::NaiveDate::parse_from_str(&date, "%Y-%m-%d").is_err() {
            continue;
        }
        let n = |i: Option<usize>| parse_int(&cell(r, i)).unwrap_or(0).max(0);
        all.push((cell(r, ui), StatDay { date, review_count: n(Some(ri)), practice_count: n(pi), exists: false }));
    }
    let owners = owners_of(all.iter().map(|(o, _)| o.as_str()));
    let pick = if owners.is_empty() {
        None
    } else {
        Some(owner.filter(|o| owners.iter().any(|x| &x.id == o)).unwrap_or_else(|| owners[0].id.clone()))
    };
    let have: std::collections::HashSet<String> = db::daily_stats(c)?.into_iter().map(|s| s.date).collect();
    // one entry per day: a day listed twice is added up
    let mut by_day: std::collections::BTreeMap<String, StatDay> = std::collections::BTreeMap::new();
    let mut dup = 0;
    for (o, d) in all {
        if pick.as_ref().is_some_and(|p| p != &o) {
            continue;
        }
        match by_day.get_mut(&d.date) {
            Some(e) => {
                dup += 1;
                e.review_count += d.review_count;
                e.practice_count += d.practice_count;
            }
            None => {
                by_day.insert(d.date.clone(), d);
            }
        }
    }
    let mut days: Vec<StatDay> = by_day.into_values().collect();
    for d in &mut days {
        d.exists = have.contains(&d.date);
    }
    Ok(Some(ImportPreview {
        format: "stats".into(),
        file_name: String::new(),
        columns: vec!["date".into(), "review_count".into(), "practice_count".into()],
        has_progress: false,
        rows: Vec::new(),
        skipped_empty: 0,
        duplicates_in_file: dup,
        existing: days.iter().filter(|d| d.exists).count(),
        owners,
        owner: pick,
        days,
    }))
}

/// Writes the days. A day that already has activity here keeps the larger count
/// of each kind, so importing the same file twice never doubles anything.
pub fn commit_stats(c: &mut Connection, days: &[StatDay]) -> Result<ImportResult, String> {
    let tx = c.transaction().map_err(|e| e.to_string())?;
    let mut res = ImportResult::default();
    for d in days {
        let had: Option<(i64, i64)> = tx
            .query_row("SELECT review_count, practice_count FROM daily_stats WHERE date = ?1", [&d.date], |r| Ok((r.get(0)?, r.get(1)?)))
            .ok();
        match had {
            None => {
                tx.execute(
                    "INSERT INTO daily_stats (date, review_count, practice_count, new_words) VALUES (?1, ?2, ?3, 0)",
                    rusqlite::params![d.date, d.review_count, d.practice_count],
                )
                .map_err(|e| e.to_string())?;
                res.added += 1;
            }
            Some((rv, pr)) if d.review_count > rv || d.practice_count > pr => {
                tx.execute(
                    "UPDATE daily_stats SET review_count = MAX(review_count, ?2), practice_count = MAX(practice_count, ?3) WHERE date = ?1",
                    rusqlite::params![d.date, d.review_count, d.practice_count],
                )
                .map_err(|e| e.to_string())?;
                res.updated += 1;
            }
            Some(_) => res.skipped += 1,
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(res)
}

fn to_input(r: &ImportRow, with_progress: bool) -> WordInput {
    WordInput {
        word: Some(r.word.clone()),
        article: Some(r.article.clone()),
        translation: Some(r.translation.clone()),
        sentence: Some(r.sentence.clone()),
        grammar_info: Some(r.grammar_info.clone()),
        category: Some(r.category.clone()),
        repetition: if with_progress { r.repetition } else { None },
        interval: if with_progress { r.interval } else { None },
        ease_factor: if with_progress { r.ease_factor } else { None },
        next_review: if with_progress { r.next_review.clone() } else { None },
        difficulty_level: if with_progress { r.difficulty_level } else { None },
        mistakes: if with_progress { r.mistakes } else { None },
        reviews: if with_progress { r.reviews } else { None },
        lapses: if with_progress { r.lapses } else { None },
        last_review: if with_progress { r.last_review.clone() } else { None },
        created_at: r.created_at.clone(),
        ..Default::default()
    }
}

/// `on_existing`: "skip" keeps the word already in the list, "update" overwrites it
/// with the file's values, "add" adds the file's row as a second word.
pub fn commit(c: &mut Connection, rows: &[ImportRow], on_existing: &str, with_progress: bool) -> Result<ImportResult, String> {
    let mut existing: HashMap<String, String> =
        db::all_words(c)?.into_iter().map(|w| (key_of(&w.word, &w.article), w.id)).collect();
    let tx = c.transaction().map_err(|e| e.to_string())?;
    let mut res = ImportResult::default();
    for r in rows {
        if r.word.trim().is_empty() {
            res.skipped += 1;
            continue;
        }
        let input = to_input(r, with_progress);
        match existing.get(&key_of(&r.word, &r.article)) {
            Some(id) if on_existing == "skip" => {
                let _ = id;
                res.skipped += 1;
            }
            Some(id) if on_existing == "update" => {
                let mut p = input;
                p.created_at = None;
                // empty cells never wipe what is already there
                if r.translation.is_empty() {
                    p.translation = None;
                }
                if r.sentence.is_empty() {
                    p.sentence = None;
                }
                if r.grammar_info.is_empty() {
                    p.grammar_info = None;
                }
                if r.category.is_empty() {
                    p.category = None;
                }
                db::update_word(&tx, id, &p)?;
                res.updated += 1;
            }
            _ => {
                let w = db::add_word(&tx, &input, false)?;
                // the same word further down the file is then "existing" too, so "skip" and
                // "update" never add it twice
                if on_existing != "add" {
                    existing.insert(key_of(&w.word, &w.article), w.id);
                }
                res.added += 1;
            }
        }
    }
    tx.commit().map_err(|e| format!("İçe aktarma kaydedilemedi: {e}"))?;
    Ok(res)
}

/* ------------------------------------------------------------------ export */

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ExportColumn {
    /// article | word | translation | grammarInfo | category | sentence | progress fields
    pub key: String,
    pub header: String,
}

fn word_cell(w: &Word, key: &str) -> String {
    match key {
        "article" => if w.article == "none" { "-".into() } else { w.article.clone() },
        "word" => w.word.clone(),
        "translation" => w.translation.clone(),
        "grammarInfo" => if w.grammar_info.is_empty() { "-".into() } else { w.grammar_info.clone() },
        "category" => w.category.join(", "),
        "sentence" => if w.sentence.is_empty() { "-".into() } else { w.sentence.clone() },
        "repetition" => w.repetition.to_string(),
        "interval" => w.interval.to_string(),
        "ease_factor" => format!("{:.2}", w.ease_factor),
        "next_review" => w.next_review.clone(),
        "difficulty_level" => w.difficulty_level.to_string(),
        "mistakes" => w.mistakes.to_string(),
        "created_at" => w.created_at.clone(),
        _ => String::new(),
    }
}

pub fn export_excel(path: &Path, words: &[Word], cols: &[ExportColumn], sheet: &str) -> Result<(), String> {
    use rust_xlsxwriter::{Color, Format, FormatAlign, FormatBorder, Workbook};
    let mut wb = Workbook::new();
    let ws = wb.add_worksheet();
    let name: String = sheet.chars().filter(|c| !"[]:*?/\\".contains(*c)).take(31).collect();
    ws.set_name(if name.is_empty() { "WortSchatz" } else { &name }).map_err(|e| e.to_string())?;
    let head = Format::new()
        .set_bold()
        .set_font_color(Color::White)
        .set_background_color(Color::RGB(0x2383E2))
        .set_align(FormatAlign::Center)
        .set_align(FormatAlign::VerticalCenter)
        .set_border(FormatBorder::Thin)
        .set_border_color(Color::RGB(0x1A6FC4))
        .set_font_name("Segoe UI")
        .set_font_size(11);
    let cell = Format::new()
        .set_text_wrap()
        .set_align(FormatAlign::VerticalCenter)
        .set_border(FormatBorder::Thin)
        .set_border_color(Color::RGB(0xD9DDE5))
        .set_font_name("Segoe UI")
        .set_font_size(10.5);
    let zebra = cell.clone().set_background_color(Color::RGB(0xF4F6FA));
    for (i, c) in cols.iter().enumerate() {
        let col = i as u16;
        ws.write_string_with_format(0, col, &c.header, &head).map_err(|e| e.to_string())?;
        let width = match c.key.as_str() {
            "article" => 10.0,
            "word" | "translation" => 26.0,
            "grammarInfo" | "category" => 24.0,
            "sentence" => 56.0,
            "next_review" | "created_at" => 25.0,
            _ => 12.0,
        };
        ws.set_column_width(col, width).map_err(|e| e.to_string())?;
    }
    ws.set_row_height(0, 26).map_err(|e| e.to_string())?;
    for (ri, w) in words.iter().enumerate() {
        let row = (ri + 1) as u32;
        let f = if ri % 2 == 1 { &zebra } else { &cell };
        for (ci, c) in cols.iter().enumerate() {
            ws.write_string_with_format(row, ci as u16, word_cell(w, &c.key), f).map_err(|e| e.to_string())?;
        }
    }
    ws.set_freeze_panes(1, 0).map_err(|e| e.to_string())?;
    if !cols.is_empty() {
        ws.autofilter(0, 0, words.len() as u32, (cols.len() - 1) as u16).map_err(|e| e.to_string())?;
    }
    wb.save(path).map_err(|e| format!("Excel dosyası yazılamadı (açık olabilir): {e}"))
}

/// Full backup as CSV: every field, Supabase-compatible column names.
pub fn export_csv(path: &Path, words: &[Word]) -> Result<(), String> {
    let mut wr = csv::Writer::from_path(path).map_err(|e| format!("CSV yazılamadı: {e}"))?;
    let keys = [
        "word", "article", "translation", "sentence", "grammar_info", "category", "repetition", "interval",
        "ease_factor", "next_review", "difficulty_level", "mistakes", "created_at", "reviews", "lapses", "last_review",
    ];
    wr.write_record(keys).map_err(|e| e.to_string())?;
    for w in words {
        wr.write_record([
            w.word.clone(),
            w.article.clone(),
            w.translation.clone(),
            w.sentence.clone(),
            w.grammar_info.clone(),
            serde_json::to_string(&w.category).unwrap_or_default(),
            w.repetition.to_string(),
            w.interval.to_string(),
            format!("{}", w.ease_factor),
            w.next_review.clone(),
            w.difficulty_level.to_string(),
            w.mistakes.to_string(),
            w.created_at.clone(),
            w.reviews.to_string(),
            w.lapses.to_string(),
            w.last_review.clone().unwrap_or_default(),
        ])
        .map_err(|e| e.to_string())?;
    }
    wr.flush().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn csv_files_in_other_encodings_keep_their_letters() {
        let dir = std::env::temp_dir().join(format!("ws-enc-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let text = "word;translation\r\nTür;kapı\r\ngrüßen;selamlamak\r\n";
        // Excel's plain CSV: one byte a letter. ü, ß are the same in 1252 and 1254.
        let ansi: Vec<u8> = "word;translation\r\nT\u{fc}r;door\r\ngr\u{fc}\u{df}en;greet\r\n".chars().map(|c| c as u32 as u8).collect();
        let mut utf16 = vec![0xFF, 0xFE];
        utf16.extend(text.replace(';', "\t").encode_utf16().flat_map(u16::to_le_bytes));
        let mut bom = b"\xEF\xBB\xBF".to_vec();
        bom.extend(text.as_bytes());
        for (name, bytes) in [("ansi.csv", ansi), ("unicode.txt", utf16), ("bom.csv", bom), ("plain.csv", text.as_bytes().to_vec())] {
            let p = dir.join(name);
            std::fs::write(&p, bytes).unwrap();
            let (_, rows, _) = rows_from_table(&read_csv(&p).unwrap()).unwrap();
            assert_eq!(rows.iter().map(|r| r.word.as_str()).collect::<Vec<_>>(), vec!["Tür", "grüßen"], "{name}");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    #[cfg(windows)]
    fn a_turkish_csv_keeps_its_letters_on_a_western_windows() {
        // "Tür;kapı", "Baum;ağaç", "Schule;İş" as a Turkish Windows writes them
        let text = decode_text(b"T\xFCr;kap\xFD\nBaum;a\xF0a\xE7\nx;\xDD\xFE");
        if matches!(unsafe { windows::Win32::Globalization::GetACP() }, 1252 | 1254 | 65001) {
            assert_eq!(text, "Tür;kapı\nBaum;ağaç\nx;İş");
        }
    }

    #[test]
    fn two_columns_for_one_field_are_listed_once_and_the_filled_one_counts() {
        let row = |a: &[&str]| a.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let (cols, rows, _) = rows_from_table(&[row(&["word", "meaning", "artikel", "bedeutung"]), row(&["Haus", "ev", "das", ""]), row(&["Tür", "", "die", "kapı"])]).unwrap();
        assert_eq!(cols, vec!["word", "translation", "article"]);
        assert_eq!(rows[0].translation, "ev");
        assert_eq!(rows[1].translation, "kapı");
    }

    fn t(rows: &[&[&str]]) -> Vec<Vec<String>> {
        rows.iter().map(|r| r.iter().map(|s| s.to_string()).collect()).collect()
    }

    #[test]
    fn web_excel_export_in_turkish_is_read() {
        let table = t(&[
            &["Artikel", "Almanca Kelime", "Anlamı", "Çoğul / Çekim", "Kategori", "Örnek Cümle"],
            &["das", "Haus", "ev", "Plural: die Häuser", "Genel, Ev/Eşyalar", "Das Haus ist groß."],
            &["-", "gehen", "gitmek", "-", "Fiiller", "-"],
            &["", "", "", "", "", ""],
        ]);
        let (cols, rows, empty) = rows_from_table(&table).unwrap();
        assert_eq!(cols.len(), 6);
        assert_eq!(empty, 0);
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].article, "das");
        assert_eq!(rows[0].category, vec!["Genel", "Ev/Eşyalar"]);
        assert_eq!(rows[1].article, "none");
        assert_eq!(rows[1].grammar_info, "");
        assert_eq!(rows[1].sentence, "");
        assert!(rows[0].next_review.is_none());
    }

    #[test]
    fn azerbaijani_and_german_headers_are_known() {
        for h in ["Almanca söz", "Deutsches Wort"] {
            assert_eq!(header_field(h), Some("word"));
        }
        assert_eq!(header_field("Mənası"), Some("translation"));
        assert_eq!(header_field("Cəm / Təsrif"), Some("grammar_info"));
        assert_eq!(header_field("Beispielsatz"), Some("sentence"));
        assert_eq!(header_field("ease_factor"), Some("ease_factor"));
        assert_eq!(header_field("user_id"), Some("owner"));
        assert_eq!(header_field("legacy_id"), None);
    }

    #[test]
    fn supabase_csv_keeps_progress() {
        let table = t(&[
            &["id", "user_id", "legacy_id", "word", "article", "translation", "sentence", "grammar_info", "category",
              "repetition", "interval", "ease_factor", "next_review", "difficulty_level", "mistakes", "created_at"],
            &["u1", "x", "", "Tisch", "der", "masa", "", "Plural: die Tische", "{Genel,\"Ev/Eşyalar\"}",
              "3", "6", "2.36", "2026-09-01 08:00:00+00", "20", "1", "2026-08-01 10:00:00.5+00"],
        ]);
        let (_, rows, _) = rows_from_table(&table).unwrap();
        let r = &rows[0];
        assert_eq!(r.category, vec!["Genel", "Ev/Eşyalar"]);
        assert_eq!(r.repetition, Some(3));
        assert_eq!(r.interval, Some(6));
        assert_eq!(r.ease_factor, Some(2.36));
        assert_eq!(r.next_review.as_deref(), Some("2026-09-01T08:00:00.000Z"));
        assert_eq!(r.created_at.as_deref(), Some("2026-08-01T10:00:00.500Z"));
    }

    #[test]
    fn a_file_with_several_accounts_names_them_most_words_first() {
        let h: &[&str] = &["user_id", "word", "article", "translation"];
        let table = t(&[h, &["me", "Tisch", "der", "masa"], &["me", "Haus", "das", "ev"], &["other", "Tisch", "der", "stol"]]);
        let (_, rows, _) = rows_from_table(&table).unwrap();
        let o = owners_of(rows.iter().map(|r| r.owner.as_str()));
        assert_eq!(o, vec![Owner { id: "me".into(), count: 2 }, Owner { id: "other".into(), count: 1 }]);
        // one account: nothing to choose
        assert!(owners_of(rows[..2].iter().map(|r| r.owner.as_str())).is_empty());
    }

    #[test]
    fn daily_stats_take_one_account_and_never_double() {
        let mut c = Connection::open_in_memory().unwrap();
        db::migrate(&c).unwrap();
        let table = t(&[
            &["id", "user_id", "date", "review_count", "practice_count"],
            &["1", "me", "2026-10-09", "57", "0"],
            &["2", "me", "2026-10-10", "12", "5"],
            &["3", "other", "2026-10-09", "3", "3"],
        ]);
        let p = stats_preview(&c, &table, None).unwrap().unwrap();
        assert_eq!(p.format, "stats");
        assert_eq!(p.owner.as_deref(), Some("me"));
        assert_eq!(p.days.len(), 2);
        assert_eq!(p.days[0].review_count, 57);
        let r = commit_stats(&mut c, &p.days).unwrap();
        assert_eq!((r.added, r.updated, r.skipped), (2, 0, 0));
        // the same file again changes nothing
        let r = commit_stats(&mut c, &p.days).unwrap();
        assert_eq!((r.added, r.updated, r.skipped), (0, 0, 2));
        let s = db::daily_stats(&c).unwrap();
        assert_eq!((s[0].review_count, s[1].practice_count), (57, 5));
        // a word table is not a stats table
        assert!(stats_preview(&c, &t(&[&["word", "date", "review_count"]]), None).unwrap().is_none());
    }

    /// Checks real export files: `WS_WORDS=... WS_STATS=... cargo test --lib real_files -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn real_files() {
        let mut c = Connection::open_in_memory().unwrap();
        db::migrate(&c).unwrap();
        if let Ok(p) = std::env::var("WS_WORDS") {
            let pv = preview(&c, Path::new(&p), None).unwrap();
            println!("words: format={} rows={} owners={:?} dup={} empty={}", pv.format, pv.rows.len(), pv.owners.iter().map(|o| o.count).collect::<Vec<_>>(), pv.duplicates_in_file, pv.skipped_empty);
            let r = commit(&mut c, &pv.rows, "skip", true).unwrap();
            println!("words imported: added={} updated={} skipped={}", r.added, r.updated, r.skipped);
            let all = db::all_words(&c).unwrap();
            let learned = all.iter().filter(|w| w.interval >= 10).count();
            let nocat = all.iter().filter(|w| w.category.is_empty()).count();
            println!("in db: {} words, {} learned, {} without category", all.len(), learned, nocat);
        }
        if let Ok(p) = std::env::var("WS_STATS") {
            let pv = preview(&c, Path::new(&p), None).unwrap();
            println!("stats: format={} days={} owners={:?} first={:?} last={:?}", pv.format, pv.days.len(), pv.owners.iter().map(|o| o.count).collect::<Vec<_>>(), pv.days.first().map(|d| &d.date), pv.days.last().map(|d| &d.date));
            let r = commit_stats(&mut c, &pv.days).unwrap();
            let tot: i64 = db::daily_stats(&c).unwrap().iter().map(|d| d.review_count + d.practice_count).sum();
            println!("stats imported: added={} updated={} skipped={} total answers={}", r.added, r.updated, r.skipped, tot);
        }
    }

    /// What this app exports (Excel in each interface language, and the full CSV) comes back unchanged.
    #[test]
    fn own_exports_import_back() {
        let c = Connection::open_in_memory().unwrap();
        db::migrate(&c).unwrap();
        db::add_word(&c, &WordInput { word: Some("Tisch".into()), article: Some("der".into()), translation: Some("masa".into()),
            sentence: Some("Der Tisch ist groß.".into()), grammar_info: Some("Plural: die Tische".into()),
            category: Some(vec!["Ev/Eşyalar".into(), "Genel".into()]), ..Default::default() }, false).unwrap();
        db::add_word(&c, &WordInput { word: Some("gehen".into()), article: Some("none".into()), translation: Some("gitmek".into()), ..Default::default() }, false).unwrap();
        let words = db::all_words(&c).unwrap();
        let dir = std::env::temp_dir().join(format!("ws-rt-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let heads: [[&str; 6]; 4] = [
            ["Artikel", "Almanca Kelime", "Anlamı", "Çoğul / Çekim", "Kategori", "Örnek Cümle"],
            ["Article", "German word", "Meaning", "Plural / Conjugation", "Category", "Example sentence"],
            ["Artikel", "Deutsches Wort", "Bedeutung", "Plural / Konjugation", "Kategorie", "Beispielsatz"],
            ["Artikl", "Almanca söz", "Mənası", "Cəm / Təsrif", "Kateqoriya", "Nümunə cümlə"],
        ];
        let keys = ["article", "word", "translation", "grammarInfo", "category", "sentence"];
        let check = |rows: &[ImportRow]| {
            let t = rows.iter().find(|r| r.word == "Tisch").expect("Tisch");
            assert_eq!((t.article.as_str(), t.translation.as_str(), t.grammar_info.as_str()), ("der", "masa", "Plural: die Tische"));
            assert_eq!(t.category, vec!["Ev/Eşyalar", "Genel"]);
            assert_eq!(t.sentence, "Der Tisch ist groß.");
            let g = rows.iter().find(|r| r.word == "gehen").expect("gehen");
            assert_eq!((g.article.as_str(), g.sentence.as_str()), ("none", ""));
        };
        for (i, h) in heads.iter().enumerate() {
            let cols: Vec<ExportColumn> = keys.iter().zip(h).map(|(k, h)| ExportColumn { key: k.to_string(), header: h.to_string() }).collect();
            let p = dir.join(format!("x{i}.xlsx"));
            export_excel(&p, &words, &cols, "Kelimeler").unwrap();
            let pv = preview(&c, &p, None).unwrap();
            assert_eq!(pv.format, "excel");
            check(&pv.rows);
        }
        let p = dir.join("full.csv");
        export_csv(&p, &words).unwrap();
        let pv = preview(&c, &p, None).unwrap();
        assert!(pv.has_progress);
        assert!(pv.owners.is_empty());
        check(&pv.rows);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_file_without_known_headers_is_refused() {
        assert!(rows_from_table(&t(&[&["a", "b"], &["1", "2"]])).is_err());
    }

    #[test]
    fn article_inside_the_word_is_split_off() {
        let (_, rows, _) = rows_from_table(&t(&[&["Word", "Meaning"], &["die Lampe", "lamba"]])).unwrap();
        assert_eq!((rows[0].article.as_str(), rows[0].word.as_str()), ("die", "Lampe"));
    }

    #[test]
    fn import_skips_or_updates_existing_words() {
        let mut c = Connection::open_in_memory().unwrap();
        db::migrate(&c).unwrap();
        db::add_word(&c, &WordInput { word: Some("Haus".into()), article: Some("das".into()), translation: Some("ev".into()), ..Default::default() }, false).unwrap();
        let rows = vec![
            ImportRow { word: "haus".into(), article: "das".into(), translation: "bina".into(), ..Default::default() },
            ImportRow { word: "Baum".into(), article: "der".into(), translation: "ağaç".into(), ..Default::default() },
        ];
        let r = commit(&mut c, &rows, "skip", false).unwrap();
        assert_eq!((r.added, r.updated, r.skipped), (1, 0, 1));
        let r = commit(&mut c, &rows[..1], "update", false).unwrap();
        assert_eq!(r.updated, 1);
        let all = db::all_words(&c).unwrap();
        assert_eq!(all.len(), 2);
        assert!(all.iter().any(|w| w.translation == "bina"));
    }

    #[test]
    fn a_csv_backup_keeps_reviews_and_the_last_review() {
        let mut c = Connection::open_in_memory().unwrap();
        db::migrate(&c).unwrap();
        let w = db::add_word(&c, &WordInput { word: Some("Haus".into()), article: Some("das".into()), translation: Some("ev".into()), ..Default::default() }, false).unwrap();
        let good = WordInput { repetition: Some(1), interval: Some(1), next_review: Some("2030-01-02T00:00:00.000Z".into()), ..Default::default() };
        db::review_word(&mut c, &w.id, &good, true).unwrap();
        let w = db::review_word(&mut c, &w.id, &good, false).unwrap();
        let dir = std::env::temp_dir().join(format!("ws-csv-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("yedek.csv");
        export_csv(&f, &[w.clone()]).unwrap();
        let mut c2 = Connection::open_in_memory().unwrap();
        db::migrate(&c2).unwrap();
        let p = preview(&c2, &f, None).unwrap();
        assert!(p.has_progress);
        commit(&mut c2, &p.rows, "skip", true).unwrap();
        let back = db::all_words(&c2).unwrap().remove(0);
        assert_eq!((back.reviews, back.lapses, back.mistakes, back.difficulty_level), (2, 1, 1, 50));
        assert_eq!(back.last_review, w.last_review);
        assert_eq!(back.next_review, w.next_review);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_word_twice_in_one_file_is_added_once() {
        let mut c = Connection::open_in_memory().unwrap();
        db::migrate(&c).unwrap();
        let rows = vec![
            ImportRow { word: "Haus".into(), article: "das".into(), translation: "ev".into(), ..Default::default() },
            ImportRow { word: "haus".into(), article: "das".into(), translation: "bina".into(), ..Default::default() },
        ];
        let r = commit(&mut c, &rows, "skip", false).unwrap();
        assert_eq!((r.added, r.skipped), (1, 1));
        let r = commit(&mut c, &rows, "update", false).unwrap();
        assert_eq!((r.added, r.updated), (0, 2));
        assert_eq!(db::all_words(&c).unwrap().len(), 1);
        // "add" means: every row becomes a word, on purpose
        let r = commit(&mut c, &rows, "add", false).unwrap();
        assert_eq!(r.added, 2);
        assert_eq!(db::all_words(&c).unwrap().len(), 3);
        // imports never count as words added today
        assert!(db::daily_stats(&c).unwrap().iter().all(|d| d.new_words == 0));
    }
}
