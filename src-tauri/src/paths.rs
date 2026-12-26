//! Where WortSchatz keeps its files. Everything the user owns lives in one visible
//! folder, `Documents\WortSchatz`, so it survives an uninstall and is easy to back up:
//!
//! ```text
//! Documents\WortSchatz\
//!   wortschatz.db      words, statistics, records, stories (SQLite)
//!   ayarlar.json       language, theme, reminders and the other preferences
//!   anahtarlar.dat     AI keys, encrypted for this Windows user (DPAPI)
//!   baglanti.dat       connection to the user's own web version, if there is one (DPAPI)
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

pub fn link_file() -> PathBuf {
    data_dir().join("baglanti.dat")
}

/// The uninstaller's "also delete settings and API keys". Words, statistics and backups stay.
pub fn wipe_settings() {
    for f in [prefs_file(), keys_file(), link_file()] {
        let _ = std::fs::remove_file(f);
    }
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

/// Reads a file that another program (a virus scanner, a sync tool) may be holding for a moment.
/// None = there is no such file; an error = it is there but cannot be read.
pub fn read_file(path: &std::path::Path) -> Result<Option<Vec<u8>>, String> {
    let mut last = String::new();
    for _ in 0..5 {
        match std::fs::read(path) {
            Ok(b) => return Ok(Some(b)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(e) => last = e.to_string(),
        }
        std::thread::sleep(std::time::Duration::from_millis(60));
    }
    Err(last)
}

/// Writes a file through a temporary one that is on the disk before it takes the real name:
/// neither a crash nor a power cut leaves half a file or an empty one.
pub fn write_file(path: &std::path::Path, tmp_ext: &str, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let tmp = path.with_extension(tmp_ext);
    let mut f = std::fs::File::create(&tmp)?;
    f.write_all(bytes)?;
    f.sync_all()?;
    drop(f);
    std::fs::rename(&tmp, path)
}

/// The preferences for changing them: an error when the file is there but cannot be read,
/// so a save never replaces all settings with the one that was just changed. A broken file
/// (not JSON) is first kept as ayarlar-bozuk.json.
pub fn read_prefs_strict() -> Result<serde_json::Value, String> {
    let Some(bytes) = read_file(&prefs_file()).map_err(|e| format!("Ayarlar okunamadı: {e}"))? else { return Ok(serde_json::json!({})) };
    match serde_json::from_slice::<serde_json::Value>(&bytes) {
        Ok(v) if v.is_object() => Ok(v),
        _ => {
            let keep = data_dir().join("ayarlar-bozuk.json");
            if bytes.iter().any(|b| !b.is_ascii_whitespace() && *b != 0) && !keep.exists() {
                let _ = std::fs::write(keep, &bytes);
            }
            Ok(serde_json::json!({}))
        }
    }
}

/// The preferences file as JSON (an empty object when missing, broken or unreadable).
pub fn read_prefs() -> serde_json::Value {
    read_prefs_strict().unwrap_or_else(|_| serde_json::json!({}))
}

/// Writes the preferences (see write_file).
pub fn write_prefs(v: &serde_json::Value) -> Result<(), String> {
    ensure_data_dir()?;
    let text = serde_json::to_string_pretty(v).map_err(|e| e.to_string())?;
    write_file(&prefs_file(), "json.yeni", text.as_bytes()).map_err(|e| format!("Ayarlar yazılamadı: {e}"))
}

#[cfg(test)]
mod tests {
    #[test]
    #[ignore = "uses a temporary data folder through WORTSCHATZ_DATA; run alone"]
    fn wiping_settings_keeps_the_words() {
        let dir = std::env::temp_dir().join(format!("wortschatz-wipe-{}", std::process::id()));
        std::env::set_var("WORTSCHATZ_DATA", &dir);
        super::ensure_data_dir().unwrap();
        std::fs::create_dir_all(super::backups_dir()).unwrap();
        for f in ["wortschatz.db", "ayarlar.json", "anahtarlar.dat", "baglanti.dat", "Yedekler/a.db"] {
            std::fs::write(dir.join(f), "x").unwrap();
        }
        super::wipe_settings();
        let there = |f: &str| dir.join(f).exists();
        assert!(there("wortschatz.db") && there("Yedekler/a.db"));
        assert!(!there("ayarlar.json") && !there("anahtarlar.dat") && !there("baglanti.dat"));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
