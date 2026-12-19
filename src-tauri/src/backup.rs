//! Backups of the database in `Documents\WortSchatz\Yedekler`.
//!
//! SQLite's own backup API copies the open database consistently (no half-written
//! pages). An automatic backup is made once a day when the app starts; the newest
//! `keep` automatic backups are kept. Manual backups ("elle") are never deleted
//! automatically. Before a restore or a reset the current state is backed up too.

use crate::paths;
use chrono::Local;
use rusqlite::{Connection, DatabaseName};
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub name: String,
    pub path: String,
    pub size: u64,
    /// "auto" | "manual" | "safety"
    pub kind: String,
    pub created: String,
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

pub fn list() -> Vec<BackupInfo> {
    let dir = paths::backups_dir();
    let mut out: Vec<BackupInfo> = std::fs::read_dir(&dir)
        .map(|rd| {
            rd.flatten()
                .filter(|e| e.path().extension().is_some_and(|x| x.eq_ignore_ascii_case("db")))
                .map(|e| {
                    let meta = e.metadata().ok();
                    let name = e.file_name().to_string_lossy().to_string();
                    let created = meta
                        .as_ref()
                        .and_then(|m| m.modified().ok())
                        .map(|t| chrono::DateTime::<Local>::from(t).to_rfc3339())
                        .unwrap_or_default();
                    BackupInfo {
                        kind: kind_of(&name).into(),
                        name,
                        path: e.path().display().to_string(),
                        size: meta.map(|m| m.len()).unwrap_or(0),
                        created,
                    }
                })
                .collect()
        })
        .unwrap_or_default();
    out.sort_by(|a, b| b.created.cmp(&a.created));
    out
}

fn target(kind: &str) -> PathBuf {
    let tag = match kind {
        "auto" => "otomatik",
        "safety" => "guvenlik",
        _ => "elle",
    };
    let stamp = Local::now().format("%Y-%m-%d_%H-%M-%S");
    paths::backups_dir().join(format!("wortschatz-{tag}-{stamp}.db"))
}

pub fn make(conn: &Connection, kind: &str) -> Result<BackupInfo, String> {
    std::fs::create_dir_all(paths::backups_dir()).map_err(|e| format!("Yedek klasörü oluşturulamadı: {e}"))?;
    let path = target(kind);
    conn.backup(DatabaseName::Main, &path, None).map_err(|e| format!("Yedek alınamadı: {e}"))?;
    let size = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    Ok(BackupInfo {
        name: path.file_name().unwrap().to_string_lossy().to_string(),
        path: path.display().to_string(),
        size,
        kind: kind.into(),
        created: Local::now().to_rfc3339(),
    })
}

/// Once a day: an automatic backup, then only the newest `keep` automatic ones stay.
pub fn auto_daily(conn: &Connection, keep: usize) -> Option<BackupInfo> {
    let words: i64 = conn.query_row("SELECT COUNT(*) FROM words", [], |r| r.get(0)).unwrap_or(0);
    if words == 0 {
        return None;
    }
    let all = list();
    let newest_auto = all.iter().filter(|b| b.kind == "auto").map(|b| b.created.clone()).max();
    let fresh = newest_auto
        .and_then(|c| chrono::DateTime::parse_from_rfc3339(&c).ok())
        .is_some_and(|t| Local::now().signed_duration_since(t) < chrono::Duration::hours(20));
    let made = if fresh { None } else { make(conn, "auto").ok() };
    prune(keep.max(1));
    made
}

/// Safety backups (made before a restore, a reset or an import) are kept apart from the
/// daily ones, so a few restores in a row can't push the daily backups out.
const KEEP_SAFETY: usize = 5;

fn prune(keep: usize) {
    for (kind, n) in [("auto", keep), ("safety", KEEP_SAFETY)] {
        let mut all: Vec<BackupInfo> = list().into_iter().filter(|b| b.kind == kind).collect();
        // the name holds the time it was made: newest first
        all.sort_by(|a, b| b.name.cmp(&a.name));
        for old in all.into_iter().skip(n) {
            let _ = std::fs::remove_file(old.path);
        }
    }
}

fn inside_backups(path: &Path) -> bool {
    match (std::fs::canonicalize(path), std::fs::canonicalize(paths::backups_dir())) {
        (Ok(p), Ok(d)) => p.starts_with(d),
        _ => false,
    }
}

/// Replaces the open database with a backup (any .db file the user picked).
/// The current state is saved as a safety backup first.
pub fn restore(conn: &mut Connection, from: &Path) -> Result<(), String> {
    // make sure it is a WortSchatz database before touching anything
    {
        let probe = Connection::open_with_flags(from, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(|e| format!("Yedek açılamadı: {e}"))?;
        probe
            .query_row("SELECT COUNT(*) FROM words", [], |r| r.get::<_, i64>(0))
            .map_err(|_| "Bu dosya bir WortSchatz yedeği değil.".to_string())?;
    }
    make(conn, "safety")?;
    conn.restore(DatabaseName::Main, from, None::<fn(rusqlite::backup::Progress)>)
        .map_err(|e| format!("Yedek geri yüklenemedi: {e}"))?;
    crate::db::migrate(conn)?;
    Ok(())
}

pub fn delete(path: &Path) -> Result<(), String> {
    if !inside_backups(path) {
        return Err("Yalnızca yedek klasöründeki dosyalar silinebilir.".into());
    }
    std::fs::remove_file(path).map_err(|e| format!("Yedek silinemedi: {e}"))
}
