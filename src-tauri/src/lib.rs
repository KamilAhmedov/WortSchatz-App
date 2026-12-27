mod ai;
mod backup;
mod db;
#[cfg(windows)]
mod notify;
mod paths;
mod pdf;
#[cfg(windows)]
mod setup;
mod sync;
mod transfer;

use db::{Db, WordInput};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

type Res<T> = Result<T, String>;

fn lock<'a>(db: &'a State<'_, Db>) -> std::sync::MutexGuard<'a, rusqlite::Connection> {
    db.0.lock().unwrap_or_else(|p| p.into_inner())
}

/* ------------------------------------------------------------------ app */

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    version: &'static str,
    data_dir: String,
    db_file: String,
    db_size: u64,
    prefs_file: String,
    keys_file: String,
    backups_dir: String,
    webview_dir: String,
    exe: String,
    installed: bool,
    words: i64,
    days: i64,
    stories: i64,
}

#[tauri::command]
fn app_info(db: State<Db>) -> AppInfo {
    let (words, days, stories) = db::counts(&lock(&db));
    #[cfg(windows)]
    let installed = setup::is_installed_copy();
    #[cfg(not(windows))]
    let installed = false;
    let size = |p: PathBuf| std::fs::metadata(p).map(|m| m.len()).unwrap_or(0);
    let wal = paths::db_file().with_extension("db-wal");
    AppInfo {
        version: env!("CARGO_PKG_VERSION"),
        data_dir: paths::data_dir().display().to_string(),
        db_file: paths::db_file().display().to_string(),
        db_size: size(paths::db_file()) + size(wal),
        prefs_file: paths::prefs_file().display().to_string(),
        keys_file: paths::keys_file().display().to_string(),
        backups_dir: paths::backups_dir().display().to_string(),
        webview_dir: paths::webview_dir().map(|p| p.display().to_string()).unwrap_or_default(),
        exe: std::env::current_exe().map(|p| p.display().to_string()).unwrap_or_default(),
        installed,
        words,
        days,
        stories,
    }
}

#[tauri::command]
fn prefs_read() -> serde_json::Value {
    paths::read_prefs()
}

/// Merges `patch` into the preferences file (top-level keys).
#[tauri::command]
fn prefs_write(db: State<Db>, patch: serde_json::Value) -> Res<serde_json::Value> {
    // the synchronisation writes this file too (from another thread), always while it holds the database
    let c = lock(&db);
    let mut p = paths::read_prefs_strict()?;
    if let (Some(obj), Some(add)) = (p.as_object_mut(), patch.as_object()) {
        for (k, v) in add {
            if k == "reminders" {
                continue; // reminders go through reminders_set (they change Windows entries)
            }
            obj.insert(k.clone(), v.clone());
        }
    }
    paths::write_prefs(&p)?;
    if patch.get("srs").is_some() {
        sync::srs_changed(&c);
    }
    Ok(p)
}

/// "wortschatz://tekrar" when the app was opened from a reminder.
static START_LINK: Mutex<Option<String>> = Mutex::new(None);

fn link_in(args: &[String]) -> Option<String> {
    args.iter().find(|a| a.to_lowercase().starts_with("wortschatz://")).cloned()
}

#[tauri::command]
fn startup_link() -> Option<String> {
    START_LINK.lock().unwrap().take()
}

/* ------------------------------------------------------------------ words */

#[tauri::command]
fn words_all(db: State<Db>) -> Res<Vec<db::Word>> {
    db::all_words(&lock(&db))
}

#[tauri::command]
fn word_add(db: State<Db>, input: WordInput) -> Res<db::Word> {
    db::add_word(&lock(&db), &input, true)
}

#[tauri::command]
fn word_update(db: State<Db>, id: String, patch: WordInput) -> Res<db::Word> {
    let c = lock(&db);
    db::update_word(&c, &sync::real_id(&c, id), &patch)
}

#[tauri::command]
fn words_update(db: State<Db>, ids: Vec<String>, patch: WordInput) -> Res<Vec<db::Word>> {
    let mut c = lock(&db);
    let tx = c.transaction().map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for id in &ids {
        out.push(db::update_word(&tx, &sync::real_id(&tx, id.clone()), &patch)?);
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(out)
}

#[tauri::command]
fn words_delete(db: State<Db>, ids: Vec<String>) -> Res<usize> {
    let mut c = lock(&db);
    let ids: Vec<String> = ids.into_iter().map(|id| sync::real_id(&c, id)).collect();
    db::delete_words(&mut c, &ids)
}

#[tauri::command]
fn word_review(db: State<Db>, id: String, patch: WordInput, failed: bool) -> Res<db::Word> {
    let mut c = lock(&db);
    let id = sync::real_id(&c, id);
    db::review_word(&mut c, &id, &patch, failed)
}

#[tauri::command]
fn word_review_undo(db: State<Db>, id: String, before: WordInput, day: String) -> Res<db::Word> {
    let mut c = lock(&db);
    let id = sync::real_id(&c, id);
    db::undo_review(&mut c, &id, &before, &day)
}

#[tauri::command]
fn word_bump_mistakes(db: State<Db>, id: String, delta: i64) -> Res<i64> {
    let c = lock(&db);
    db::bump_mistakes(&c, &sync::real_id(&c, id), delta)
}

/* ------------------------------------------------------------------ statistics */

#[tauri::command]
fn stats_daily(db: State<Db>) -> Res<Vec<db::DailyStat>> {
    db::daily_stats(&lock(&db))
}

#[tauri::command]
fn stats_bump(db: State<Db>, review: i64, practice: i64) -> Res<()> {
    db::bump_daily(&lock(&db), review, practice, 0)
}

#[tauri::command]
fn highscores(db: State<Db>) -> Res<Vec<db::Highscore>> {
    db::highscores(&lock(&db))
}

#[tauri::command]
fn highscore_save(db: State<Db>, mode: String, score: i64, combo: i64) -> Res<bool> {
    db::save_highscore(&lock(&db), &mode, score, combo)
}

#[tauri::command]
fn stories_list(db: State<Db>) -> Res<Vec<db::Story>> {
    db::stories(&lock(&db))
}

#[tauri::command]
fn story_save(db: State<Db>, data: serde_json::Value) -> Res<db::Story> {
    db::save_story(&lock(&db), &data)
}

#[tauri::command]
fn story_delete(db: State<Db>, id: i64) -> Res<()> {
    db::delete_story(&lock(&db), id)
}

/* ------------------------------------------------------------------ AI + internet */

#[tauri::command]
fn ai_keys() -> Vec<ai::KeyState> {
    ai::key_states()
}

#[tauri::command]
fn ai_key_set(service: String, value: String) -> Res<Vec<ai::KeyState>> {
    ai::set_key(&service, &value)?;
    Ok(ai::key_states())
}

#[tauri::command]
fn ai_key_reveal(service: String) -> String {
    ai::get_key(&service).unwrap_or_default()
}

#[tauri::command]
async fn ai_request(req: ai::AiRequest) -> Res<ai::AiResponse> {
    tauri::async_runtime::spawn_blocking(move || ai::request(req)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn net_online() -> bool {
    tauri::async_runtime::spawn_blocking(ai::online).await.unwrap_or(false)
}

#[tauri::command]
fn open_url(url: String) -> Res<()> {
    let u = url.trim();
    let ok = u.starts_with("https://") && u.len() < 2048 && !u.chars().any(|c| c.is_control() || c == '"' || c == ' ');
    if !ok {
        return Err("Geçersiz bağlantı".into());
    }
    std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", u]).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

/// Files exported since the app started: "Open" may show these too, wherever they were saved.
static EXPORTED: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

fn exported(path: &str, r: Res<()>) -> Res<()> {
    if r.is_ok() {
        if let Ok(mut e) = EXPORTED.lock() {
            e.push(PathBuf::from(path));
        }
    }
    r
}

/// Shows a file or folder in Explorer (only inside the data folder, the app's own folder, or
/// a file the user has just exported).
#[tauri::command]
fn open_path(path: String) -> Res<()> {
    let p = PathBuf::from(&path);
    let data = paths::data_dir();
    let exe_dir = std::env::current_exe().ok().and_then(|e| e.parent().map(|d| d.to_path_buf()));
    let web = paths::webview_dir();
    let allowed = p.starts_with(&data) || exe_dir.as_ref().is_some_and(|d| p.starts_with(d)) || web.as_ref().is_some_and(|w| p.starts_with(w))
        || EXPORTED.lock().is_ok_and(|e| e.contains(&p));
    if !allowed {
        return Err("Bu konum açılamaz.".into());
    }
    if p.is_dir() {
        std::process::Command::new("explorer").arg(&p).spawn().map_err(|e| e.to_string())?;
    } else {
        // only the path in quotes: with the whole argument quoted, Explorer opens Documents
        // instead when the path has a space in it
        let mut c = std::process::Command::new("explorer");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            c.raw_arg(format!("/select,\"{}\"", p.display()));
        }
        #[cfg(not(windows))]
        c.arg(&p);
        c.spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/* ------------------------------------------------------------------ files */

#[tauri::command]
async fn pick_open(app: tauri::AppHandle, title: String, name: String, exts: Vec<String>) -> Option<String> {
    let ext_refs: Vec<&str> = exts.iter().map(String::as_str).collect();
    let mut d = app.dialog().file().set_title(title).add_filter(name, &ext_refs);
    if let Some(dl) = dirs::download_dir() {
        d = d.set_directory(dl);
    }
    if let Some(w) = app.get_webview_window("main") {
        d = d.set_parent(&w);
    }
    d.blocking_pick_file()?.into_path().ok().map(|p| p.display().to_string())
}

#[tauri::command]
async fn pick_save(app: tauri::AppHandle, title: String, file_name: String, name: String, ext: String) -> Option<String> {
    let mut d = app.dialog().file().set_title(title).set_file_name(file_name).add_filter(name, &[ext.as_str()]);
    if let Some(dir) = dirs::document_dir() {
        d = d.set_directory(dir);
    }
    if let Some(w) = app.get_webview_window("main") {
        d = d.set_parent(&w);
    }
    let mut p = d.blocking_save_file()?.into_path().ok()?;
    if p.extension().map(|e| !e.eq_ignore_ascii_case(&ext)).unwrap_or(true) {
        // added, not replaced: "liste 24.12" becomes "liste 24.12.xlsx", never "liste 24.xlsx"
        let mut full = p.into_os_string();
        full.push(format!(".{ext}"));
        p = PathBuf::from(full);
    }
    Some(p.display().to_string())
}

#[tauri::command]
fn import_preview(db: State<Db>, path: String, owner: Option<String>) -> Res<transfer::ImportPreview> {
    transfer::preview(&lock(&db), &PathBuf::from(path), owner)
}

#[tauri::command]
fn import_stats(db: State<Db>, days: Vec<transfer::StatDay>) -> Res<transfer::ImportResult> {
    let mut c = lock(&db);
    if c.query_row("SELECT COUNT(*) FROM daily_stats", [], |r| r.get::<_, i64>(0)).unwrap_or(0) > 0 {
        backup::make_safety(&c)?;
    }
    transfer::commit_stats(&mut c, &days)
}

#[tauri::command]
fn import_commit(db: State<Db>, rows: Vec<transfer::ImportRow>, on_existing: String, with_progress: bool) -> Res<transfer::ImportResult> {
    let mut c = lock(&db);
    if c.query_row("SELECT COUNT(*) FROM words", [], |r| r.get::<_, i64>(0)).unwrap_or(0) > 0 {
        backup::make_safety(&c)?;
    }
    transfer::commit(&mut c, &rows, &on_existing, with_progress)
}

#[tauri::command]
fn export_excel(path: String, words: Vec<db::Word>, columns: Vec<transfer::ExportColumn>, sheet: String) -> Res<()> {
    exported(&path, transfer::export_excel(&PathBuf::from(&path), &words, &columns, &sheet))
}

#[tauri::command]
fn export_csv(path: String, words: Vec<db::Word>) -> Res<()> {
    exported(&path, transfer::export_csv(&PathBuf::from(&path), &words))
}

#[tauri::command]
async fn export_pdf(window: tauri::WebviewWindow, path: String, landscape: bool) -> Res<()> {
    let r = pdf::print_to_pdf(&window, &PathBuf::from(&path), landscape).await;
    exported(&path, r)
}

/* ------------------------------------------------------------------ backups */

#[tauri::command]
fn backups_list() -> Vec<backup::BackupInfo> {
    backup::list()
}

#[tauri::command]
fn backup_now(db: State<Db>) -> Res<backup::BackupInfo> {
    backup::make(&lock(&db), "manual")
}

/// The health problem found in the database, if any (checked at start and every hour).
#[tauri::command]
fn data_health() -> Option<String> {
    backup::health()
}

#[tauri::command]
fn backup_restore(db: State<Db>, path: String) -> Res<()> {
    backup::restore(&mut lock(&db), &PathBuf::from(path))
}

#[tauri::command]
fn backup_delete(path: String) -> Res<()> {
    backup::delete(&PathBuf::from(path))
}

#[tauri::command]
fn data_reset(db: State<Db>) -> Res<()> {
    let c = lock(&db);
    backup::make_safety(&c)?;
    db::wipe(&c)
}

/* ------------------------------------------------------------------ reminders */

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReminderState {
    #[cfg(windows)]
    settings: notify::Reminders,
    /// reminders only work from the installed copy (Windows starts that exe)
    installed: bool,
}

#[cfg(windows)]
#[tauri::command]
fn reminders_get() -> ReminderState {
    ReminderState { settings: notify::load(), installed: setup::is_installed_copy() }
}

#[cfg(windows)]
#[tauri::command]
fn reminders_set(db: State<Db>, settings: notify::Reminders) -> Res<ReminderState> {
    {
        let _one = lock(&db); // see prefs_write
        let mut p = paths::read_prefs_strict()?;
        p["reminders"] = serde_json::to_value(&settings).map_err(|e| e.to_string())?;
        paths::write_prefs(&p)?;
    }
    let installed = setup::is_installed_copy();
    if installed {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        notify::apply(&settings, &exe)?;
    }
    Ok(ReminderState { settings, installed })
}

#[cfg(windows)]
#[tauri::command]
fn reminders_test() -> Res<()> {
    notify::test()
}

/* ------------------------------------------------------------------ run */

pub fn run() {
    let args: Vec<String> = std::env::args().collect();
    // Windows started us for a reminder: no window at all
    #[cfg(windows)]
    if let Some(kind) = args.iter().find_map(|a| a.strip_prefix("--hatirlat=")) {
        std::process::exit(notify::run(kind));
    }
    #[cfg(windows)]
    let mode = setup::mode();
    #[cfg(windows)]
    if mode != setup::Mode::App && setup::silent() {
        std::process::exit(setup::run_silent(mode));
    }
    #[cfg(windows)]
    let is_app = mode == setup::Mode::App;
    #[cfg(not(windows))]
    let is_app = true;

    *START_LINK.lock().unwrap() = link_in(&args);

    let mut builder = tauri::Builder::default().plugin(tauri_plugin_dialog::init());
    if is_app {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            // a second start (or a click on a reminder) brings the open window forward
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
            if let Some(link) = link_in(&argv) {
                let _ = app.emit("open-link", link);
            }
        }));
        let conn = match backup::open_at_start(&paths::db_file()) {
            Ok(c) => c,
            Err(e) => {
                eprintln!("{e}");
                std::process::exit(2);
            }
        };
        db::tidy(&conn);
        builder = builder.manage(Db(Mutex::new(conn)));
    }

    builder
        .invoke_handler(tauri::generate_handler![
            app_info,
            prefs_read,
            prefs_write,
            startup_link,
            words_all,
            word_add,
            word_update,
            words_update,
            words_delete,
            word_review,
            word_review_undo,
            word_bump_mistakes,
            stats_daily,
            stats_bump,
            highscores,
            highscore_save,
            stories_list,
            story_save,
            story_delete,
            ai_keys,
            ai_key_set,
            ai_key_reveal,
            ai_request,
            net_online,
            open_url,
            open_path,
            pick_open,
            pick_save,
            import_preview,
            import_commit,
            import_stats,
            export_excel,
            export_csv,
            export_pdf,
            backups_list,
            data_health,
            backup_now,
            backup_restore,
            backup_delete,
            data_reset,
            sync::sync_status,
            sync::sync_code,
            sync::sync_login,
            sync::sync_logout,
            sync::sync_rpc,
            sync::sync_load,
            sync::sync_save,
            #[cfg(windows)]
            reminders_get,
            #[cfg(windows)]
            reminders_set,
            #[cfg(windows)]
            reminders_test,
            #[cfg(windows)]
            setup::setup_info,
            #[cfg(windows)]
            setup::setup_running,
            #[cfg(windows)]
            setup::setup_browse,
            #[cfg(windows)]
            setup::setup_install,
            #[cfg(windows)]
            setup::setup_uninstall,
            #[cfg(windows)]
            setup::setup_launch,
            #[cfg(windows)]
            setup::setup_quit,
        ])
        .setup(move |app| {
            #[cfg(windows)]
            if !is_app {
                setup::open_window(app.handle(), mode)?;
                return Ok(());
            }
            #[cfg(windows)]
            if let Ok(exe) = std::env::current_exe() {
                // the reminder link and notification name stay pointed at this copy
                if setup::is_installed_copy() {
                    std::thread::spawn(move || setup::register_identity(&exe));
                }
            }
            // daily automatic backup, off the UI thread; checked every hour too, so an app
            // that stays open for days still gets one each day (settings are read each time)
            std::thread::spawn(|| loop {
                let prefs = paths::read_prefs();
                let auto = prefs.get("autoBackup").and_then(|v| v.as_bool()).unwrap_or(true);
                let keep = prefs.get("backupKeep").and_then(|v| v.as_u64()).unwrap_or(14) as usize;
                if auto {
                    if let Ok(conn) = rusqlite::Connection::open(paths::db_file()) {
                        let _ = conn.busy_timeout(std::time::Duration::from_secs(3));
                        backup::auto_daily(&conn, keep);
                    }
                }
                std::thread::sleep(std::time::Duration::from_secs(3600));
            });
            let prefs = paths::read_prefs();
            let cfg = app.config().app.windows.iter().find(|w| w.label == "main").cloned();
            if let Some(mut cfg) = cfg {
                cfg.visible = false;
                let dark = prefs.get("theme").and_then(|t| t.as_str()).map(|t| t != "light").unwrap_or(true);
                let bg = if dark { tauri::window::Color(25, 25, 25, 255) } else { tauri::window::Color(255, 255, 255, 255) };
                let win = tauri::WebviewWindowBuilder::from_config(app.handle(), &cfg)?.background_color(bg).build()?;
                // the page shows the window once it has drawn; if it cannot, the window still appears
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(3));
                    if !win.is_visible().unwrap_or(true) {
                        let _ = win.show();
                    }
                });
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while running WortSchatz")
        .run(|_app, event| {
            if let tauri::RunEvent::Exit = event {
                if let Some(db) = _app.try_state::<Db>() {
                    if let Ok(c) = db.0.lock() {
                        db::checkpoint(&c);
                    }
                }
                #[cfg(windows)]
                setup::on_exit();
            }
        });
}
