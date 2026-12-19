//! Where WortSchatz keeps its files. Everything the user owns lives in one visible
//! folder, `Documents\WortSchatz`, so it survives an uninstall and is easy to back up:
//!
//! ```text
//! Documents\WortSchatz\
//!   wortschatz.db      words, statistics, records, stories (SQLite)
//!   ayarlar.json       language, theme, reminders and the other preferences
//!   anahtarlar.dat     AI keys, encrypted for this Windows user (DPAPI)
//!   Yedekler\          automatic and manual backups of the database
//! ```
//!
//! `WORTSCHATZ_DATA` points the app at another folder (tests, a portable copy).

use std::path::PathBuf;

pub fn data_dir() -> PathBuf {
    if let Some(p) = std::env::var_os("WORTSCHATZ_DATA").filter(|p| !p.is_empty()) {
        return PathBuf::from(p);
    }
    dirs::document_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(|| PathBuf::from("."))
        .join("WortSchatz")
}

pub fn db_file() -> PathBuf {
    data_dir().join("wortschatz.db")
}

pub fn prefs_file() -> PathBuf {
    data_dir().join("ayarlar.json")
}

pub fn keys_file() -> PathBuf {
    data_dir().join("anahtarlar.dat")
}

pub fn backups_dir() -> PathBuf {
    data_dir().join("Yedekler")
}

/// WebView2's own cache (not the user's data).
pub fn webview_dir() -> Option<PathBuf> {
    dirs::data_local_dir().map(|d| d.join("com.wortschatz.desktop"))
}

pub fn ensure_data_dir() -> Result<PathBuf, String> {
    let d = data_dir();
    std::fs::create_dir_all(&d).map_err(|e| format!("Veri klasörü oluşturulamadı ({}): {e}", d.display()))?;
    Ok(d)
}

/* ------------------------------------------------------------------ preferences */

/// The preferences file as JSON (an empty object when missing or broken).
pub fn read_prefs() -> serde_json::Value {
    std::fs::read_to_string(prefs_file())
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .filter(|v| v.is_object())
        .unwrap_or_else(|| serde_json::json!({}))
}

/// Writes the preferences through a temporary file, so a crash never leaves half a file.
pub fn write_prefs(v: &serde_json::Value) -> Result<(), String> {
    ensure_data_dir()?;
    let path = prefs_file();
    let tmp = path.with_extension("json.yeni");
    let text = serde_json::to_string_pretty(v).map_err(|e| e.to_string())?;
    std::fs::write(&tmp, text).map_err(|e| format!("Ayarlar yazılamadı: {e}"))?;
    std::fs::rename(&tmp, &path).map_err(|e| format!("Ayarlar yazılamadı: {e}"))
}
