//! Backups of the database in `Documents\WortSchatz\Yedekler`.
//!
//! - Every backup is a consistent copy made with SQLite's backup API, written under a
//!   temporary name and renamed only when complete, then checked: a half-written or damaged
//!   copy never looks like a real backup. The preferences travel inside it (`yedek_ayarlar`).
//! - Automatic backups: once a day, and only when the live database passes its health check.
//!   A damaged database is never copied over the healthy backups, and nothing is pruned
//!   while it is damaged.
//! - Clean-up keeps history without piling up: the newest `keep` daily backups, then one per
//!   week for 8 more weeks and one per month for 12 more months. Older ones are deleted.
//!   Safety backups (before a restore, a reset or an import) are kept apart: the newest 5,
//!   and any from the last 3 days, at most 10. Manual backups are never deleted by the app.
//! - Restoring checks the whole backup first, keeps the current state as a safety backup,
//!   and brings the backed-up settings back (but not the reminders, which live in Windows).
//! - At start a database that cannot be read is offered to be replaced by the newest healthy
//!   backup; the damaged file is kept beside it, never deleted.

use crate::paths;
use chrono::{Datelike, Local, NaiveDateTime};
use rusqlite::{Connection, DatabaseName, OpenFlags};
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub name: String,
    pub path: String,
    pub size: u64,
    /// "auto" | "manual" | "safety"
    pub kind: String,
    /// for automatic backups, why it is kept: "daily" | "weekly" | "monthly"
    pub tier: String,
    pub created: String,
}

/// Daily backups are followed by this many weekly and monthly ones.
const KEEP_WEEKS: usize = 8;
const KEEP_MONTHS: usize = 12;
const KEEP_SAFETY: usize = 5;
const KEEP_SAFETY_MAX: usize = 10;
const SAFETY_RECENT_DAYS: i64 = 3;
const STAMP: &str = "%Y-%m-%d_%H-%M-%S";
const SETTINGS_TABLE: &str = "yedek_ayarlar";

/* ------------------------------------------------------------------ health */

/// The last health problem found in the live database (None = healthy).
static HEALTH: Mutex<Option<String>> = Mutex::new(None);

fn set_health(problem: Option<String>) {
    if let Ok(mut h) = HEALTH.lock() {
        *h = problem;
    }
}

pub fn health() -> Option<String> {
    HEALTH.lock().ok().and_then(|h| h.clone())
}

/// SQLite's integrity check. `full` reads every page and index (for a backup about to be
/// restored); the quick one is for the daily check of the live file.
pub fn check(c: &Connection, full: bool) -> Result<(), String> {
    let sql = if full { "PRAGMA integrity_check(20)" } else { "PRAGMA quick_check(20)" };
    let rows: Vec<String> = c
        .prepare(sql)
        .and_then(|mut st| st.query_map([], |r| r.get::<_, String>(0))?.collect())
        .map_err(|e| e.to_string())?;
    if rows.len() == 1 && rows[0] == "ok" {
        Ok(())
    } else {
        Err(rows.join("; "))
    }
}

/// An error that means the file itself is damaged (not merely busy or unreachable).
pub fn is_damage(e: &str) -> bool {
    let e = e.to_lowercase();
    ["malformed", "not a database", "corrupt", "disk image", "file is encrypted", "integrity"].iter().any(|k| e.contains(k))
}

/* ------------------------------------------------------------------ names */

fn tag(kind: &str) -> &'static str {
    match kind {
        "auto" => "otomatik",
        "safety" => "guvenlik",
        _ => "elle",
    }
}

fn kind_of(name: &str) -> &'static str {
    if name.contains("-otomatik-") {
        "auto"
    } else if name.contains("-guvenlik-") {
        "safety"
    } else {
        "manual"
    }
}

/// "wortschatz-otomatik-2026-12-21_15-00-04-2.db" → its time, and the number added when two
/// backups were made in the same second.
fn stamp_of(name: &str) -> Option<(NaiveDateTime, u32)> {
    let rest = name.strip_suffix(".db")?.splitn(3, '-').nth(2)?;
    let (ts, n) = match rest.get(19..) {
        Some("") | None => (rest, 1),
        Some(extra) => (&rest[..19], extra.strip_prefix('-')?.parse().ok()?),
    };
    NaiveDateTime::parse_from_str(ts, STAMP).ok().map(|t| (t, n))
}

/// A name no other backup has: the time, and "-2", "-3"… for a second backup in the same second.
fn target(kind: &str) -> PathBuf {
    let dir = paths::backups_dir();
    let base = format!("wortschatz-{}-{}", tag(kind), Local::now().format(STAMP));
    (1..)
        .map(|n| dir.join(if n == 1 { format!("{base}.db") } else { format!("{base}-{n}.db") }))
        .find(|p| !p.exists() && !p.with_extension("db.yeni").exists())
        .expect("a free name")
}

/* ------------------------------------------------------------------ list */

fn info(path: &Path, tier: &str) -> BackupInfo {
    let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let meta = std::fs::metadata(path).ok();
    // the time in the name: copying the folder elsewhere does not change it
    let created = stamp_of(&name)
        .and_then(|(t, _)| t.and_local_timezone(Local).single())
        .map(|t| t.to_rfc3339())
        .or_else(|| meta.as_ref().and_then(|m| m.modified().ok()).map(|t| chrono::DateTime::<Local>::from(t).to_rfc3339()))
        .unwrap_or_default();
    BackupInfo {
        kind: kind_of(&name).into(),
        tier: tier.into(),
        name,
        path: path.display().to_string(),
        size: meta.map(|m| m.len()).unwrap_or(0),
        created,
    }
}

/// Removes a backup with the files SQLite may keep beside it.
fn remove_backup(path: &Path) -> std::io::Result<()> {
    for side in ["-wal", "-shm", "-journal"] {
        let _ = std::fs::remove_file(with_suffix(path, side));
    }
    std::fs::remove_file(path)
}

fn files() -> Vec<PathBuf> {
    std::fs::read_dir(paths::backups_dir())
        .map(|rd| {
            rd.flatten()
                .map(|e| e.path())
                .filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("db")))
                .collect()
        })
        .unwrap_or_default()
}

pub fn list() -> Vec<BackupInfo> {
    let keep = paths::read_prefs().get("backupKeep").and_then(|v| v.as_u64()).unwrap_or(14) as usize;
    let all = files();
    let autos: Vec<(String, NaiveDateTime)> = all
        .iter()
        .filter_map(|p| {
            let n = p.file_name()?.to_string_lossy().to_string();
            (kind_of(&n) == "auto").then(|| stamp_of(&n).map(|(t, _)| (n, t)))?
        })
        .collect();
    let tiers = auto_tiers(&autos, keep.max(1));
    let mut out: Vec<BackupInfo> = all
        .iter()
        .map(|p| {
            let n = p.file_name().map(|x| x.to_string_lossy().to_string()).unwrap_or_default();
            info(p, tiers.iter().find(|(name, _)| *name == n).map(|(_, t)| *t).unwrap_or(""))
        })
        .collect();
    out.sort_by(|a, b| b.created.cmp(&a.created).then(b.name.cmp(&a.name)));
    out
}

/* ------------------------------------------------------------------ clean-up */

/// Which automatic backups stay, and why. Newest first: the newest `keep` (daily), then the
/// newest of each older week (8 weeks), then the newest of each older month (12 months).
/// Pure, for tests: everything not returned is deleted.
pub fn auto_tiers(autos: &[(String, NaiveDateTime)], keep: usize) -> Vec<(String, &'static str)> {
    let mut sorted: Vec<&(String, NaiveDateTime)> = autos.iter().collect();
    sorted.sort_by(|a, b| b.1.cmp(&a.1).then(b.0.cmp(&a.0)));
    let (mut weeks, mut months) = (HashSet::new(), HashSet::new());
    let (mut w_kept, mut m_kept) = (0, 0);
    let mut out = Vec::new();
    for (i, (name, t)) in sorted.into_iter().enumerate() {
        let week = (t.iso_week().year(), t.iso_week().week());
        let month = (t.year(), t.month());
        let tier = if i < keep {
            Some("daily")
        } else if !weeks.contains(&week) && w_kept < KEEP_WEEKS {
            w_kept += 1;
            Some("weekly")
        } else if !months.contains(&month) && m_kept < KEEP_MONTHS {
            m_kept += 1;
            Some("monthly")
        } else {
            None
        };
        if let Some(tier) = tier {
            weeks.insert(week);
            months.insert(month);
            out.push((name.clone(), tier));
        }
    }
    out
}

/// Which safety backups stay: the newest 5, plus any from the last 3 days, at most 10.
pub fn safety_kept(safety: &[(String, NaiveDateTime)], now: NaiveDateTime) -> Vec<String> {
    let mut sorted: Vec<&(String, NaiveDateTime)> = safety.iter().collect();
    sorted.sort_by(|a, b| b.1.cmp(&a.1).then(b.0.cmp(&a.0)));
    sorted
        .into_iter()
        .enumerate()
        .filter(|(i, (_, t))| *i < KEEP_SAFETY || (*i < KEEP_SAFETY_MAX && now.signed_duration_since(*t).num_days() < SAFETY_RECENT_DAYS))
        .map(|(_, (n, _))| n.clone())
        .collect()
}

fn prune(keep: usize) {
    let all = files();
    let stamped = |kind: &str| -> Vec<(String, NaiveDateTime)> {
        all.iter()
            .filter_map(|p| {
                let n = p.file_name()?.to_string_lossy().to_string();
                (kind_of(&n) == kind).then(|| stamp_of(&n).map(|(t, _)| (n, t)))?
            })
            .collect()
    };
    let autos = stamped("auto");
    let safety = stamped("safety");
    let mut stay: HashSet<String> = auto_tiers(&autos, keep).into_iter().map(|(n, _)| n).collect();
    stay.extend(safety_kept(&safety, Local::now().naive_local()));
    for (name, _) in autos.iter().chain(safety.iter()) {
        if !stay.contains(name) {
            let _ = remove_backup(&paths::backups_dir().join(name));
        }
    }
    // a temporary file left by a backup that was cut off (power loss, crash)
    if let Ok(rd) = std::fs::read_dir(paths::backups_dir()) {
        for e in rd.flatten() {
            let old = e.metadata().ok().and_then(|m| m.modified().ok()).and_then(|t| t.elapsed().ok()).is_some_and(|d| d.as_secs() > 3600);
            if e.file_name().to_string_lossy().ends_with(".db.yeni") && old {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }
}

/* ------------------------------------------------------------------ make */

/// Writes the copy as a single self-contained file, adds the settings and checks it.
fn seal(path: &Path) -> Result<(), String> {
    let c = Connection::open(path).map_err(|e| e.to_string())?;
    c.execute_batch(&format!(
        "PRAGMA journal_mode = DELETE;
         CREATE TABLE IF NOT EXISTS {SETTINGS_TABLE} (json TEXT NOT NULL);
         DELETE FROM {SETTINGS_TABLE};"
    ))
    .map_err(|e| e.to_string())?;
    // The state of the synchronisation belongs to the living database only. An old copy of it, brought
    // back later, would send changes a second time; without it the app asks how to connect again.
    if crate::sync::linked(&c) {
        c.execute_batch(&format!("{} VACUUM;", crate::sync::CLEAR)).map_err(|e| e.to_string())?;
    }
    c.execute(&format!("INSERT INTO {SETTINGS_TABLE} (json) VALUES (?1)"), [paths::read_prefs().to_string()])
        .map_err(|e| e.to_string())?;
    check(&c, false)
}

pub fn make(conn: &Connection, kind: &str) -> Result<BackupInfo, String> {
    std::fs::create_dir_all(paths::backups_dir()).map_err(|e| format!("Yedek klasörü oluşturulamadı: {e}"))?;
    let path = target(kind);
    let tmp = path.with_extension("db.yeni");
    if let Err(e) = conn.backup(DatabaseName::Main, &tmp, None) {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("Yedek alınamadı: {e}"));
    }
    if let Err(e) = seal(&tmp) {
        // a safety copy that fails its check is still kept: the database it comes from is
        // damaged, and the copy may hold words no other backup has (a restore checks it in
        // full before using it). Automatic and manual backups must be sound.
        if kind != "safety" {
            let _ = remove_backup(&tmp);
            return Err(format!("Yedek alınamadı: {e}"));
        }
    }
    std::fs::rename(&tmp, &path).map_err(|e| format!("Yedek kaydedilemedi: {e}"))?;
    Ok(info(&path, if kind == "auto" { "daily" } else { "" }))
}

/// A safety copy before a risky step. If even SQLite cannot copy the database (badly
/// damaged), the raw file is copied, so a restore is never blocked by a broken current state.
pub fn make_safety(conn: &Connection) -> Result<BackupInfo, String> {
    make(conn, "safety").or_else(|e| {
        let path = target("safety");
        std::fs::copy(paths::db_file(), &path).map_err(|c| format!("{e} ({c})"))?;
        // the newest changes may still be in the -wal file: it goes along
        let wal = with_suffix(&paths::db_file(), "-wal");
        if wal.exists() {
            let _ = std::fs::copy(&wal, with_suffix(&path, "-wal"));
        }
        Ok(info(&path, ""))
    })
}

/// A new automatic backup is due when the newest one is 20 hours old. Backups dated in the
/// future (the clock was wrong when they were made) are left out, or the app would make one
/// every hour until that date and push the real daily backups out.
pub fn due(times: &[NaiveDateTime], now: NaiveDateTime) -> bool {
    match times.iter().filter(|t| **t <= now).max() {
        Some(t) => now.signed_duration_since(*t) >= chrono::Duration::hours(20),
        None => true,
    }
}

/// Once a day: check the live database, back it up, then clean up. A damaged database is
/// neither copied nor allowed to push the healthy backups out.
pub fn auto_daily(conn: &Connection, keep: usize) -> Option<BackupInfo> {
    if let Err(e) = check(conn, false) {
        set_health(Some(e));
        return None;
    }
    set_health(None);
    let words: i64 = conn.query_row("SELECT COUNT(*) FROM words", [], |r| r.get(0)).unwrap_or(0);
    if words == 0 {
        return None;
    }
    let times: Vec<NaiveDateTime> = files()
        .iter()
        .filter_map(|p| p.file_name().map(|n| n.to_string_lossy().to_string()))
        .filter(|n| kind_of(n) == "auto")
        .filter_map(|n| stamp_of(&n).map(|(t, _)| t))
        .collect();
    let made = if due(&times, Local::now().naive_local()) { make(conn, "auto").ok() } else { None };
    prune(keep.max(1));
    made
}

/* ------------------------------------------------------------------ restore */

fn same_file(a: &Path, b: &Path) -> bool {
    match (std::fs::canonicalize(a), std::fs::canonicalize(b)) {
        (Ok(x), Ok(y)) => x == y,
        _ => false,
    }
}

fn inside_backups(path: &Path) -> bool {
    match (std::fs::canonicalize(path), std::fs::canonicalize(paths::backups_dir())) {
        (Ok(p), Ok(d)) => p.starts_with(d),
        _ => false,
    }
}

/// The settings a backup carries, merged into the current ones. Reminders stay as they are
/// (they are Windows tasks), and so does what the app already showed (welcome, tour).
fn restore_prefs(json: &str) {
    let Ok(serde_json::Value::Object(mut saved)) = serde_json::from_str::<serde_json::Value>(json) else { return };
    let Ok(current) = paths::read_prefs_strict() else { return };
    for k in ["reminders", "tour", "welcomeDone"] {
        match current.get(k) {
            Some(v) => {
                saved.insert(k.into(), v.clone());
            }
            None => {
                saved.remove(k);
            }
        }
    }
    let _ = paths::write_prefs(&serde_json::Value::Object(saved));
}

/// Replaces the open database with a backup (any .db file the user picked). The backup is
/// checked in full first; the current state is kept as a safety backup.
pub fn restore(conn: &mut Connection, from: &Path) -> Result<(), String> {
    if same_file(from, &paths::db_file()) {
        return Err("Bu dosya şu an kullanılan veritabanının kendisi. Geri yüklemek için Yedekler klasöründen bir yedek seç.".into());
    }
    let settings: Option<String> = {
        let probe = Connection::open_with_flags(from, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|e| format!("Yedek açılamadı: {e}"))?;
        probe
            .query_row("SELECT COUNT(*) FROM words", [], |r| r.get::<_, i64>(0))
            .map_err(|_| "Bu dosya bir WortSchatz yedeği değil.".to_string())?;
        check(&probe, true).map_err(|_| "Bu yedek hasarlı, geri yüklenmedi. Başka bir yedek seç.".to_string())?;
        probe.query_row(&format!("SELECT json FROM {SETTINGS_TABLE} LIMIT 1"), [], |r| r.get(0)).ok()
    };
    make_safety(conn)?;
    conn.restore(DatabaseName::Main, from, None::<fn(rusqlite::backup::Progress)>)
        .map_err(|e| format!("Yedek geri yüklenemedi: {e}"))?;
    let _ = conn.execute_batch(&format!("PRAGMA journal_mode = WAL; DROP TABLE IF EXISTS {SETTINGS_TABLE};"));
    crate::db::migrate(conn)?;
    crate::sync::forget(conn)?;
    set_health(check(conn, false).err());
    if let Some(json) = settings {
        restore_prefs(&json);
    }
    Ok(())
}

pub fn delete(path: &Path) -> Result<(), String> {
    if !inside_backups(path) {
        return Err("Yalnızca yedek klasöründeki dosyalar silinebilir.".into());
    }
    remove_backup(path).map_err(|e| format!("Yedek silinemedi: {e}"))
}

/* ------------------------------------------------------------------ start */

/// The newest backup that passes a full check and holds words (any kind; a safety copy
/// taken before a reset of an already empty list is no help).
fn newest_healthy() -> Option<BackupInfo> {
    list().into_iter().find(|b| {
        Connection::open_with_flags(&b.path, OpenFlags::SQLITE_OPEN_READ_ONLY)
            .ok()
            .is_some_and(|c| c.query_row("SELECT COUNT(*) FROM words", [], |r| r.get::<_, i64>(0)).is_ok_and(|n| n > 0) && check(&c, true).is_ok())
    })
}

fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    PathBuf::from(format!("{}{suffix}", path.display()))
}

/// Puts a healthy backup in place of the damaged database. The backup is copied next to it
/// first; the damaged file (and its -wal) is then moved aside as `aside`, kept, never deleted.
/// Every step that fails undoes the ones before, so the database is never left missing.
fn swap_in(path: &Path, backup: &Path, aside: &Path) -> Result<(), String> {
    let fail = |e: std::io::Error| format!("Yedek yerine konamadı: {e}");
    let tmp = with_suffix(path, ".yeni");
    let _ = std::fs::remove_file(&tmp);
    // copied by SQLite, not as a file: a backup that still has a -wal beside it comes over whole
    if let Err(e) = Connection::open_with_flags(backup, OpenFlags::SQLITE_OPEN_READ_ONLY).and_then(|c| c.backup(DatabaseName::Main, &tmp, None)) {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("Yedek kopyalanamadı: {e}"));
    }
    let (wal, shm) = (with_suffix(path, "-wal"), with_suffix(path, "-shm"));
    let wal_aside = with_suffix(aside, "-wal");
    if wal.exists() {
        if let Err(e) = std::fs::rename(&wal, &wal_aside) {
            let _ = std::fs::remove_file(&tmp);
            return Err(fail(e));
        }
    }
    let _ = std::fs::remove_file(&shm); // only an index, rebuilt by SQLite
    let undo_wal = || {
        if wal_aside.exists() {
            let _ = std::fs::rename(&wal_aside, &wal);
        }
    };
    if let Err(e) = std::fs::rename(path, aside) {
        undo_wal();
        let _ = std::fs::remove_file(&tmp);
        return Err(fail(e));
    }
    if let Err(e) = std::fs::rename(&tmp, path) {
        let _ = std::fs::rename(aside, path);
        undo_wal();
        let _ = std::fs::remove_file(&tmp);
        return Err(fail(e));
    }
    Ok(())
}

/// Rebuilds the indexes (a copy of the file is kept first). True when the database is healthy again.
fn rebuild_indexes(c: &Connection) -> bool {
    make_safety(c).is_ok() && c.execute_batch("REINDEX;").is_ok() && check(c, true).is_ok()
}

struct StartTexts {
    title: &'static str,
    damaged: &'static str,
    offer: &'static str,
    no_backup: &'static str,
    cannot_open: &'static str,
}

fn start_texts(lang: &str) -> StartTexts {
    match lang {
        "en" => StartTexts {
            title: "WortSchatz – data check",
            damaged: "The word database is damaged and cannot be used safely.",
            offer: "Restore the newest healthy backup ({d})?\n\nThe damaged file is kept in the data folder as {f}.\n\nYes: restore the backup.   No: open the damaged database as it is.",
            no_backup: "No healthy backup was found. The app opens the database as it is; copy the folder Documents\\WortSchatz somewhere safe.",
            cannot_open: "The word database could not be opened:\n{e}\n\nYour data is in Documents\\WortSchatz.",
        },
        "de" => StartTexts {
            title: "WortSchatz – Datenprüfung",
            damaged: "Die Wortdatenbank ist beschädigt und kann nicht sicher verwendet werden.",
            offer: "Die neueste intakte Sicherung ({d}) wiederherstellen?\n\nDie beschädigte Datei bleibt im Datenordner als {f} erhalten.\n\nJa: Sicherung wiederherstellen.   Nein: die beschädigte Datenbank so öffnen.",
            no_backup: "Keine intakte Sicherung gefunden. Die App öffnet die Datenbank so, wie sie ist; kopiere den Ordner Dokumente\\WortSchatz an einen sicheren Ort.",
            cannot_open: "Die Wortdatenbank konnte nicht geöffnet werden:\n{e}\n\nDeine Daten liegen in Dokumente\\WortSchatz.",
        },
        "az" => StartTexts {
            title: "WortSchatz – məlumat yoxlaması",
            damaged: "Söz bazası zədələnib və təhlükəsiz istifadə edilə bilməz.",
            offer: "Ən yeni sağlam yedək ({d}) bərpa edilsin?\n\nZədələnmiş fayl məlumat qovluğunda {f} adı ilə saxlanılır.\n\nBəli: yedəyi bərpa et.   Xeyr: zədələnmiş bazanı olduğu kimi aç.",
            no_backup: "Sağlam yedək tapılmadı. Tətbiq bazanı olduğu kimi açır; Sənədlər\\WortSchatz qovluğunu təhlükəsiz yerə köçür.",
            cannot_open: "Söz bazası açıla bilmədi:\n{e}\n\nMəlumatların Sənədlər\\WortSchatz qovluğundadır.",
        },
        "ru" => StartTexts {
            title: "WortSchatz — проверка данных",
            damaged: "База слов повреждена, и использовать её небезопасно.",
            offer: "Восстановить последнюю исправную резервную копию ({d})?\n\nПовреждённый файл сохранится в папке данных как {f}.\n\nДа — восстановить копию.   Нет — открыть повреждённую базу как есть.",
            no_backup: "Исправная резервная копия не найдена. Приложение откроет базу как есть; скопируйте папку Документы\\WortSchatz в надёжное место.",
            cannot_open: "Не удалось открыть базу слов:\n{e}\n\nВаши данные находятся в папке Документы\\WortSchatz.",
        },
        _ => StartTexts {
            title: "WortSchatz – veri kontrolü",
            damaged: "Kelime veritabanı hasarlı ve güvenle kullanılamıyor.",
            offer: "En yeni sağlam yedek ({d}) geri yüklensin mi?\n\nHasarlı dosya veri klasöründe {f} adıyla saklanır.\n\nEvet: yedeği geri yükle.   Hayır: hasarlı veritabanını olduğu gibi aç.",
            no_backup: "Sağlam bir yedek bulunamadı. Uygulama veritabanını olduğu gibi açıyor; Belgeler\\WortSchatz klasörünü güvenli bir yere kopyala.",
            cannot_open: "Kelime veritabanı açılamadı:\n{e}\n\nVerilerin Belgeler\\WortSchatz klasöründe.",
        },
    }
}

#[cfg(windows)]
fn message(title: &str, text: &str, ask: bool) -> bool {
    use windows::core::HSTRING;
    use windows::Win32::UI::WindowsAndMessaging::{MessageBoxW, IDYES, MB_ICONWARNING, MB_OK, MB_SETFOREGROUND, MB_TOPMOST, MB_YESNO};
    let style = MB_ICONWARNING | MB_SETFOREGROUND | MB_TOPMOST | if ask { MB_YESNO } else { MB_OK };
    unsafe { MessageBoxW(None, &HSTRING::from(text), &HSTRING::from(title), style) == IDYES }
}

#[cfg(not(windows))]
fn message(title: &str, text: &str, _ask: bool) -> bool {
    eprintln!("{title}: {text}");
    false
}

/// Opens the database when the app starts. A file that cannot be read, or fails its health
/// check, is offered to be replaced by the newest healthy backup. Only damage leads here: a
/// file that is merely busy or out of reach is reported, never replaced.
pub fn open_at_start(path: &Path) -> Result<Connection, String> {
    let first = crate::db::open(path);
    let problem = match &first {
        Ok(c) => check(c, false).err().map(|e| format!("integrity: {e}")),
        Err(e) => Some(e.clone()),
    };
    let Some(problem) = problem else { return first };
    let lang = paths::read_prefs().get("lang").and_then(|v| v.as_str()).unwrap_or("tr").to_string();
    let tx = start_texts(&lang);
    let cannot_open = |e: &str| message(tx.title, &tx.cannot_open.replace("{e}", e), false);
    if !is_damage(&problem) {
        // busy, locked or out of reach: reported, never replaced
        if let Err(e) = &first {
            cannot_open(e);
        }
        return first;
    }
    set_health(Some(problem.clone()));
    // a second start while the app is open (it only brings the open window forward and
    // quits): the open app owns the file, so nothing is asked or replaced from here
    #[cfg(windows)]
    if crate::setup::app_running() {
        return first;
    }
    // often only an index is damaged: it is rebuilt from the words, and nothing is lost
    if let Ok(c) = &first {
        if rebuild_indexes(c) {
            set_health(None);
            return first;
        }
    }
    let Some(b) = newest_healthy() else {
        match &first {
            Ok(_) => {
                message(tx.title, &format!("{}\n\n{}", tx.damaged, tx.no_backup), false);
            }
            Err(e) => {
                cannot_open(e);
            }
        }
        return first;
    };
    let when = stamp_of(&b.name).map(|(t, _)| t.format("%d.%m.%Y %H:%M").to_string()).unwrap_or(b.name.clone());
    let aside = path.with_file_name(format!("wortschatz-hasarli-{}.db", Local::now().format(STAMP)));
    let aside_name = aside.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let text = format!("{}\n\n{}", tx.damaged, tx.offer.replace("{d}", &when).replace("{f}", &aside_name));
    if !message(tx.title, &text, true) {
        if let Err(e) = &first {
            cannot_open(e);
        }
        return first;
    }
    drop(first);
    let swapped = swap_in(path, Path::new(&b.path), &aside).and_then(|_| crate::db::open(path)).and_then(|c| crate::sync::forget(&c).map(|_| c));
    match swapped {
        Ok(c) => {
            let _ = c.execute_batch(&format!("DROP TABLE IF EXISTS {SETTINGS_TABLE};"));
            set_health(check(&c, false).err());
            Ok(c)
        }
        Err(e) => {
            cannot_open(&e);
            crate::db::open(path)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn t(s: &str) -> NaiveDateTime {
        NaiveDateTime::parse_from_str(s, STAMP).unwrap()
    }

    #[test]
    fn names_carry_their_time_and_order() {
        assert_eq!(stamp_of("wortschatz-otomatik-2026-12-21_15-00-04.db"), Some((t("2026-12-21_15-00-04"), 1)));
        assert_eq!(stamp_of("wortschatz-guvenlik-2026-12-21_15-00-04-3.db"), Some((t("2026-12-21_15-00-04"), 3)));
        assert_eq!(stamp_of("wortschatz-elle-bozuk.db"), None);
        assert_eq!(kind_of("wortschatz-guvenlik-2026-12-21_15-00-04-2.db"), "safety");
    }

    #[test]
    fn a_year_of_daily_backups_shrinks_to_daily_weekly_monthly() {
        // one backup a day for 400 days
        let start = t("2025-11-17_15-00-00");
        let autos: Vec<(String, NaiveDateTime)> = (0..400)
            .map(|d| {
                let at = start + chrono::Duration::days(d);
                (format!("wortschatz-otomatik-{}.db", at.format(STAMP)), at)
            })
            .collect();
        let kept = auto_tiers(&autos, 14);
        let count = |tier: &str| kept.iter().filter(|(_, x)| *x == tier).count();
        assert_eq!(count("daily"), 14);
        assert_eq!(count("weekly"), KEEP_WEEKS);
        assert_eq!(count("monthly"), KEEP_MONTHS);
        // the newest is always kept, and the oldest kept one reaches back about a year
        let newest = &autos[399].0;
        assert!(kept.iter().any(|(n, _)| n == newest));
        let oldest = kept.iter().filter_map(|(n, _)| stamp_of(n)).map(|(t, _)| t).min().unwrap();
        assert!(autos[399].1.signed_duration_since(oldest).num_days() > 330);
        // a second run keeps exactly the same set (nothing new is lost on every clean-up)
        let again: Vec<(String, NaiveDateTime)> = kept.iter().map(|(n, _)| (n.clone(), stamp_of(n).unwrap().0)).collect();
        assert_eq!(auto_tiers(&again, 14).len(), kept.len());
    }

    #[test]
    fn cleaning_up_every_day_still_keeps_a_year_of_history() {
        // as in the app: one new backup a day, cleaned up right after
        let start = t("2025-11-17_15-00-00");
        let mut kept: Vec<(String, NaiveDateTime)> = Vec::new();
        for d in 0..500 {
            let at = start + chrono::Duration::days(d);
            kept.push((format!("wortschatz-otomatik-{}.db", at.format(STAMP)), at));
            let stay: HashSet<String> = auto_tiers(&kept, 14).into_iter().map(|(n, _)| n).collect();
            kept.retain(|(n, _)| stay.contains(n));
            assert!(kept.len() <= 14 + KEEP_WEEKS + KEEP_MONTHS);
        }
        let newest = kept.iter().map(|(_, t)| *t).max().unwrap();
        let oldest = kept.iter().map(|(_, t)| *t).min().unwrap();
        assert_eq!(kept.len(), 14 + KEEP_WEEKS + KEEP_MONTHS);
        assert!(newest.signed_duration_since(oldest).num_days() > 330, "{}", newest.signed_duration_since(oldest).num_days());
        // the last two weeks day by day, no gap
        let mut days: Vec<_> = kept.iter().map(|(_, t)| t.date()).collect();
        days.sort();
        days.reverse();
        for w in days[..14].windows(2) {
            assert_eq!(w[0].signed_duration_since(w[1]).num_days(), 1);
        }
    }

    #[test]
    fn a_backup_dated_in_the_future_does_not_cause_hourly_backups() {
        let now = t("2026-12-21_12-00-00");
        assert!(due(&[], now));
        assert!(!due(&[t("2026-12-21_08-00-00")], now));
        assert!(due(&[t("2026-12-20_15-00-00")], now));
        // made while the clock said 2027: ignored, the real newest one decides
        assert!(!due(&[t("2027-06-01_10-00-00"), t("2026-12-21_08-00-00")], now));
        assert!(due(&[t("2027-06-01_10-00-00"), t("2026-12-19_08-00-00")], now));
    }

    #[test]
    fn few_backups_are_all_kept() {
        let autos = vec![
            ("a".to_string(), t("2026-12-19_03-05-00")),
            ("b".to_string(), t("2026-12-20_15-00-05")),
            ("c".to_string(), t("2026-12-21_15-00-04")),
        ];
        assert_eq!(auto_tiers(&autos, 14).len(), 3);
        // with 1 daily: Dec 20 stays for its week; Dec 19 is in that same week and goes
        assert_eq!(auto_tiers(&autos, 1).iter().map(|(n, _)| n.as_str()).collect::<Vec<_>>(), vec!["c", "b"]);
    }

    #[test]
    fn safety_backups_keep_recent_ones_up_to_ten() {
        let now = t("2026-12-21_12-00-00");
        let many: Vec<(String, NaiveDateTime)> = (0..14).map(|i| (format!("s{i:02}"), now - chrono::Duration::hours(i))).collect();
        assert_eq!(safety_kept(&many, now).len(), KEEP_SAFETY_MAX);
        let old: Vec<(String, NaiveDateTime)> = (0..14).map(|i| (format!("s{i:02}"), now - chrono::Duration::days(10 + i))).collect();
        assert_eq!(safety_kept(&old, now), vec!["s00", "s01", "s02", "s03", "s04"]);
    }

    #[test]
    fn damage_is_told_apart_from_a_busy_file() {
        assert!(is_damage("database disk image is malformed"));
        assert!(is_damage("file is not a database"));
        assert!(!is_damage("database is locked"));
        assert!(!is_damage("unable to open database file"));
    }

    /// Runs against real files in a temporary data folder.
    #[test]
    #[ignore = "uses a temporary data folder through WORTSCHATZ_DATA; run alone"]
    fn backup_restore_and_damage_end_to_end() {
        let dir = std::env::temp_dir().join(format!("ws-backup-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::env::set_var("WORTSCHATZ_DATA", &dir);
        paths::write_prefs(&serde_json::json!({ "lang": "de", "dailyGoal": 40, "reminders": { "enabled": true } })).unwrap();

        let mut c = crate::db::open(&paths::db_file()).unwrap();
        c.execute("INSERT INTO words (id, word, next_review, created_at, updated_at) VALUES ('1','Haus','x','x','x')", []).unwrap();
        c.execute("INSERT INTO daily_stats (date, review_count) VALUES ('2026-12-20', 33)", []).unwrap();

        // two backups in the same second get two files
        let a = make(&c, "safety").unwrap();
        let b = make(&c, "safety").unwrap();
        assert_ne!(a.path, b.path);
        assert!(!a.path.ends_with(".yeni") && Path::new(&a.path).exists());

        // the backup carries words, statistics and settings, and is one self-contained file
        let m = make(&c, "manual").unwrap();
        assert!(!PathBuf::from(format!("{}-wal", m.path)).exists());
        {
            let p = Connection::open_with_flags(&m.path, OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
            assert_eq!(p.query_row("SELECT review_count FROM daily_stats", [], |r| r.get::<_, i64>(0)).unwrap(), 33);
            let s: String = p.query_row("SELECT json FROM yedek_ayarlar", [], |r| r.get(0)).unwrap();
            assert!(s.contains("\"dailyGoal\":40"));
        }

        // change things, then restore: words, statistics and settings come back, reminders stay
        c.execute("DELETE FROM words", []).unwrap();
        paths::write_prefs(&serde_json::json!({ "lang": "de", "dailyGoal": 10, "reminders": { "enabled": false } })).unwrap();
        restore(&mut c, Path::new(&m.path)).unwrap();
        assert_eq!(c.query_row("SELECT COUNT(*) FROM words", [], |r| r.get::<_, i64>(0)).unwrap(), 1);
        assert!(c.prepare("SELECT 1 FROM yedek_ayarlar").is_err());
        let prefs = paths::read_prefs();
        assert_eq!(prefs["dailyGoal"], 40);
        assert_eq!(prefs["reminders"]["enabled"], false);

        // the live database cannot be restored onto itself, a broken file is refused
        assert!(restore(&mut c, &paths::db_file()).is_err());
        let junk = dir.join("Yedekler").join("wortschatz-elle-2026-01-01_00-00-00.db");
        std::fs::write(&junk, vec![7u8; 8192]).unwrap();
        assert!(restore(&mut c, &junk).is_err());
        assert_eq!(c.query_row("SELECT COUNT(*) FROM words", [], |r| r.get::<_, i64>(0)).unwrap(), 1);
        std::fs::remove_file(&junk).unwrap();

        // a damaged live file is found at start; without a person to answer, it opens as it is
        // damage one index page: the file still opens, but fails its check
        let root: usize = c.query_row("SELECT rootpage FROM sqlite_master WHERE name = 'words_word_idx'", [], |r| r.get::<_, i64>(0)).unwrap() as usize;
        let size: usize = c.query_row("PRAGMA page_size", [], |r| r.get::<_, i64>(0)).unwrap() as usize;
        drop(c);
        let mut bytes = std::fs::read(paths::db_file()).unwrap();
        for x in bytes.iter_mut().skip((root - 1) * size).take(size) {
            *x = 0x5a;
        }
        std::fs::write(paths::db_file(), &bytes).unwrap();
        let _ = std::fs::remove_file(format!("{}-wal", paths::db_file().display()));
        let _ = std::fs::remove_file(format!("{}-shm", paths::db_file().display()));
        let opened = crate::db::open(&paths::db_file());
        let broken = match &opened {
            Ok(c) => check(c, false).is_err(),
            Err(e) => is_damage(e),
        };
        assert!(broken);

        // the daily backup refuses the damaged file and deletes no healthy backup
        let before = files().len();
        let damaged = opened.as_ref().expect("an index page does not stop the file from opening");
        assert!(auto_daily(damaged, 1).is_none());
        assert!(health().is_some());
        assert_eq!(files().len(), before);

        // the newest healthy backup is put in its place; the damaged file is kept aside
        let good = newest_healthy().unwrap();
        drop(opened);
        let aside = dir.join("wortschatz-hasarli-test.db");
        swap_in(&paths::db_file(), Path::new(&good.path), &aside).unwrap();
        assert!(aside.exists());
        assert!(!dir.join("wortschatz.db.yeni").exists());
        let c = crate::db::open(&paths::db_file()).unwrap();
        check(&c, true).unwrap();
        assert_eq!(c.query_row("SELECT COUNT(*) FROM words", [], |r| r.get::<_, i64>(0)).unwrap(), 1);
        drop(c);

        // only an index damaged: it is rebuilt in place, today's work stays
        let c = crate::db::open(&paths::db_file()).unwrap();
        c.execute("UPDATE words SET translation = 'yeni'", []).unwrap();
        let root: usize = c.query_row("SELECT rootpage FROM sqlite_master WHERE name = 'words_word_idx'", [], |r| r.get::<_, i64>(0)).unwrap() as usize;
        c.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);").unwrap();
        drop(c);
        let mut bytes = std::fs::read(paths::db_file()).unwrap();
        // the cells of the index page (its header stays readable)
        for x in bytes.iter_mut().skip((root - 1) * size + size - 12).take(12) {
            *x = 0x5a;
        }
        std::fs::write(paths::db_file(), &bytes).unwrap();
        let c = crate::db::open(&paths::db_file()).unwrap();
        assert!(check(&c, true).is_err());
        assert!(rebuild_indexes(&c));
        assert_eq!(c.query_row("SELECT translation FROM words", [], |r| r.get::<_, String>(0)).unwrap(), "yeni");
        drop(c);

        // settings that are there but unreadable are never taken for "no settings"
        let held = paths::prefs_file();
        std::fs::remove_file(&held).unwrap();
        std::fs::create_dir(&held).unwrap();
        assert!(paths::read_prefs_strict().is_err());

        let _ = std::fs::remove_dir_all(&dir);
    }
}

