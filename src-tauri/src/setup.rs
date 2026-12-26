//! WortSchatz's own installer and uninstaller (the same approach as LernKern).
//! There is no separate setup program: the same wortschatz.exe opens the setup
//! window when its file name contains "Kurulum" / "setup" (or with `--kur`), and the
//! uninstall window with `--kaldir` (what Windows "Apps & features" runs).
//! `--sessiz` does either without a window.
//!
//! Everything goes into one folder (default %LOCALAPPDATA%\Programs\WortSchatz, no
//! admin rights). Outside it only Windows' own entries are written: shortcuts, the
//! uninstall entry, the `wortschatz:` link (opens the app from a reminder) and the
//! notification identity. The words (Documents\WortSchatz) are never touched.

use serde::Serialize;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};
use windows::core::{Interface, HSTRING, PCWSTR};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, IPersistFile, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
use windows::Win32::System::Registry::{
    RegCloseKey, RegCreateKeyExW, RegDeleteKeyValueW, RegDeleteTreeW, RegGetValueW, RegSetValueExW, HKEY, HKEY_CURRENT_USER, KEY_WRITE,
    REG_DWORD, REG_OPTION_NON_VOLATILE, REG_SZ, RRF_RT_REG_SZ,
};
use windows::Win32::UI::Shell::{IShellLinkW, SHChangeNotify, ShellLink, SHCNE_ASSOCCHANGED, SHCNE_UPDATEITEM, SHCNF_FLUSH, SHCNF_IDLIST, SHCNF_PATHW};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
pub const APP_ID: &str = "WortSchatz.Desktop";
const UNINSTALL_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\WortSchatz";
const PROTOCOL_KEY: &str = r"Software\Classes\wortschatz";
const AUMID_KEY: &str = r"Software\Classes\AppUserModelId\WortSchatz.Desktop";
pub const EXE: &str = "wortschatz.exe";
const UNINSTALLER: &str = "uninstall.exe";
pub const NO_WINDOW: u32 = 0x0800_0000;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Mode {
    App,
    Install,
    Uninstall,
}

pub fn has_arg(flag: &str) -> bool {
    std::env::args().skip(1).any(|a| a == flag)
}

pub fn is_installer_name(stem: &str) -> bool {
    let s = stem.to_lowercase();
    s.contains("kurulum") || s.contains("setup")
}

pub fn is_uninstaller_name(stem: &str) -> bool {
    let s = stem.to_lowercase();
    s.contains("uninstall") || s.contains("kaldir") || s.contains("kaldır")
}

pub fn mode() -> Mode {
    let stem = std::env::current_exe().ok().and_then(|p| p.file_stem().map(|s| s.to_string_lossy().to_string())).unwrap_or_default();
    if has_arg("--kaldir") || is_uninstaller_name(&stem) {
        return Mode::Uninstall;
    }
    if is_installer_name(&stem) || has_arg("--kur") {
        Mode::Install
    } else {
        Mode::App
    }
}

pub fn silent() -> bool {
    has_arg("--sessiz")
}

/* ------------------------------------------------------------------ registry */

pub fn reg_get(sub: &str, name: &str) -> Option<String> {
    let mut buf = vec![0u16; 2048];
    let mut len = (buf.len() * 2) as u32;
    let n = if name.is_empty() { HSTRING::new() } else { HSTRING::from(name) };
    let r = unsafe {
        RegGetValueW(HKEY_CURRENT_USER, &HSTRING::from(sub), &n, RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr() as *mut _), Some(&mut len))
    };
    if r.is_err() {
        return None;
    }
    let n = (len as usize / 2).min(buf.len());
    Some(String::from_utf16_lossy(&buf[..n]).trim_end_matches('\0').to_string())
}

pub enum RegValue {
    Str(String),
    Dword(u32),
}

/// Writes values under HKCU\`sub` ("" as the name is the key's default value).
pub fn reg_write(sub: &str, values: &[(&str, RegValue)]) -> Result<(), String> {
    let mut key = HKEY::default();
    unsafe {
        let r = RegCreateKeyExW(HKEY_CURRENT_USER, &HSTRING::from(sub), None, PCWSTR::null(), REG_OPTION_NON_VOLATILE, KEY_WRITE, None, &mut key, None);
        if r.is_err() {
            return Err(format!("Windows kaydı yazılamadı ({})", r.0));
        }
        for (name, v) in values {
            let n = if name.is_empty() { HSTRING::new() } else { HSTRING::from(*name) };
            match v {
                RegValue::Str(s) => {
                    let w: Vec<u16> = s.encode_utf16().chain(Some(0)).collect();
                    let bytes = std::slice::from_raw_parts(w.as_ptr() as *const u8, w.len() * 2);
                    let _ = RegSetValueExW(key, &n, None, REG_SZ, Some(bytes));
                }
                RegValue::Dword(d) => {
                    let _ = RegSetValueExW(key, &n, None, REG_DWORD, Some(&d.to_le_bytes()));
                }
            }
        }
        let _ = RegCloseKey(key);
    }
    Ok(())
}

pub fn reg_delete(sub: &str) {
    unsafe {
        let _ = RegDeleteTreeW(HKEY_CURRENT_USER, &HSTRING::from(sub));
    }
}

pub fn reg_delete_value(sub: &str, name: &str) {
    unsafe {
        let _ = RegDeleteKeyValueW(HKEY_CURRENT_USER, &HSTRING::from(sub), &HSTRING::from(name));
    }
}

/* ------------------------------------------------------------------ paths */

fn unquote(s: &str) -> String {
    s.trim().trim_matches('"').to_string()
}

/// Folder and version of the current install, if any.
pub fn existing() -> Option<(PathBuf, String)> {
    let dir = reg_get(UNINSTALL_KEY, "InstallLocation").map(|s| unquote(&s)).filter(|s| !s.is_empty())?;
    let ver = reg_get(UNINSTALL_KEY, "DisplayVersion").unwrap_or_default();
    Some((PathBuf::from(dir), ver))
}

/// Is this process the installed copy (not a development build)?
pub fn is_installed_copy() -> bool {
    let Ok(me) = std::env::current_exe() else { return false };
    existing().is_some_and(|(d, _)| me.parent().is_some_and(|p| same_path(p, &d)))
}

pub fn default_dir() -> PathBuf {
    existing().map(|e| e.0).unwrap_or_else(|| dirs::data_local_dir().unwrap_or_else(|| PathBuf::from(r"C:\WortSchatz")).join("Programs").join("WortSchatz"))
}

fn start_menu_dir() -> Option<PathBuf> {
    dirs::data_dir().map(|d| d.join("Microsoft").join("Windows").join("Start Menu").join("Programs"))
}
fn desktop_link() -> Option<PathBuf> {
    dirs::desktop_dir().map(|d| d.join("WortSchatz.lnk"))
}
fn start_link() -> Option<PathBuf> {
    start_menu_dir().map(|d| d.join("WortSchatz.lnk"))
}

pub fn same_path(a: &Path, b: &Path) -> bool {
    match (std::fs::canonicalize(a), std::fs::canonicalize(b)) {
        (Ok(x), Ok(y)) => x == y,
        _ => false,
    }
}

/* ------------------------------------------------------------------ shortcuts + identity */

fn make_shortcut(lnk: &Path, target: &Path, workdir: &Path, icon: &Path) -> Result<(), String> {
    let err = |what: &str, e: windows::core::Error| format!("Kısayol {what}: {}", e.message());
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).map_err(|e| err("oluşturulamadı", e))?;
        link.SetPath(&HSTRING::from(target.to_string_lossy().as_ref())).map_err(|e| err("hedefi", e))?;
        link.SetWorkingDirectory(&HSTRING::from(workdir.to_string_lossy().as_ref())).map_err(|e| err("klasörü", e))?;
        link.SetDescription(&HSTRING::from("Almanca kelime hazinen")).map_err(|e| err("açıklaması", e))?;
        link.SetIconLocation(&HSTRING::from(icon.to_string_lossy().as_ref()), 0).map_err(|e| err("simgesi", e))?;
        let file: IPersistFile = link.cast().map_err(|e| err("kaydedilemedi", e))?;
        file.Save(&HSTRING::from(lnk.to_string_lossy().as_ref()), true).map_err(|e| err("yazılamadı", e))?;
    }
    Ok(())
}

const ICON_ICO: &[u8] = include_bytes!("../icons/icon.ico");
const ICON_PNG: &[u8] = include_bytes!("../icons/128x128.png");

/// A short fingerprint of an image. Windows keeps icons cached by file path, so every new
/// picture gets a new file name and shortcuts, Apps & features and notifications have to
/// load it fresh (a rebuild of the same version with a new logo included).
fn fingerprint(bytes: &[u8]) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in bytes {
        h ^= u64::from(*b);
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{:08x}", h >> 32)
}

fn icon_file(dir: &Path) -> PathBuf {
    dir.join(format!("wortschatz-{}.ico", fingerprint(ICON_ICO)))
}
fn png_file(dir: &Path) -> PathBuf {
    dir.join(format!("wortschatz-bildirim-{}.png", fingerprint(ICON_PNG)))
}

/// Icon pictures from earlier versions (wortschatz-1.0.1.ico, wortschatz-bildirim.png …).
fn old_icon_files(dir: &Path) -> Vec<PathBuf> {
    let (ico, png) = (icon_file(dir), png_file(dir));
    std::fs::read_dir(dir)
        .map(|rd| {
            rd.flatten()
                .map(|e| e.path())
                .filter(|p| {
                    let n = p.file_name().unwrap_or_default().to_string_lossy().to_lowercase();
                    n.starts_with("wortschatz-") && (n.ends_with(".ico") || n.ends_with(".png")) && *p != ico && *p != png
                })
                .collect()
        })
        .unwrap_or_default()
}

/// Taskbar pins are copies of a shortcut made when the user pinned the app: they keep
/// pointing at the old icon file. Every pin that opens our exe gets the new icon.
fn repoint_pinned(exe: &Path, icon: &Path) -> Vec<PathBuf> {
    let Some(pins) = dirs::data_dir().map(|d| d.join(r"Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar")) else { return vec![] };
    let Ok(rd) = std::fs::read_dir(&pins) else { return vec![] };
    let mut changed = vec![];
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        for lnk in rd.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("lnk"))) {
            let Ok(link) = CoCreateInstance::<_, IShellLinkW>(&ShellLink, None, CLSCTX_INPROC_SERVER) else { continue };
            let Ok(file) = link.cast::<IPersistFile>() else { continue };
            let name = HSTRING::from(lnk.to_string_lossy().as_ref());
            if file.Load(&name, windows::Win32::System::Com::STGM_READWRITE).is_err() {
                continue;
            }
            let mut buf = [0u16; 1024];
            if link.GetPath(&mut buf, std::ptr::null_mut(), 0).is_err() {
                continue;
            }
            let end = buf.iter().position(|c| *c == 0).unwrap_or(buf.len());
            let target = PathBuf::from(String::from_utf16_lossy(&buf[..end]));
            if !same_path(&target, exe) {
                continue;
            }
            if link.SetIconLocation(&HSTRING::from(icon.to_string_lossy().as_ref()), 0).is_ok() && file.Save(&name, true).is_ok() {
                changed.push(lnk);
            }
        }
    }
    changed
}

/// Tells Explorer that these files look different now (shortcuts, the exe, the icon).
fn touch_shell(paths: &[PathBuf]) {
    for p in paths {
        let w: Vec<u16> = p.as_os_str().encode_wide_z();
        unsafe {
            SHChangeNotify(SHCNE_UPDATEITEM, SHCNF_PATHW | SHCNF_FLUSH, Some(w.as_ptr() as *const _), None);
        }
    }
}

trait WideZ {
    fn encode_wide_z(&self) -> Vec<u16>;
}
impl WideZ for std::ffi::OsStr {
    fn encode_wide_z(&self) -> Vec<u16> {
        use std::os::windows::ffi::OsStrExt;
        self.encode_wide().chain(Some(0)).collect()
    }
}

/// The `wortschatz:` link (reminders open the review with it) and the name + icon
/// Windows shows on notifications. Also refreshed at every app start.
pub fn register_identity(exe: &Path) -> Option<PathBuf> {
    let e = exe.display().to_string();
    let _ = reg_write(PROTOCOL_KEY, &[("", RegValue::Str("URL:WortSchatz".into())), ("URL Protocol", RegValue::Str(String::new()))]);
    let _ = reg_write(&format!(r"{PROTOCOL_KEY}\DefaultIcon"), &[("", RegValue::Str(format!("\"{e}\",0")))]);
    let _ = reg_write(&format!(r"{PROTOCOL_KEY}\shell\open\command"), &[("", RegValue::Str(format!("\"{e}\" \"%1\"")))]);
    let mut vals = vec![("DisplayName", RegValue::Str("WortSchatz".into()))];
    let mut picture = None;
    if let Some(dir) = exe.parent() {
        let png = png_file(dir);
        if png.exists() || std::fs::write(&png, ICON_PNG).is_ok() {
            vals.push(("IconUri", RegValue::Str(png.display().to_string())));
            picture = Some(png);
        }
    }
    let _ = reg_write(AUMID_KEY, &vals);
    picture
}

fn refresh_icons() {
    unsafe {
        SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST | SHCNF_FLUSH, None, None);
    }
    let _ = std::process::Command::new("ie4uinit.exe").arg("-show").creation_flags(NO_WINDOW).spawn();
}

/* ------------------------------------------------------------------ running copies */

/// Process ids of other running wortschatz.exe copies (never this process).
fn running_pids() -> Vec<u32> {
    let me = std::process::id();
    let out = std::process::Command::new("tasklist")
        .args(["/FI", &format!("IMAGENAME eq {EXE}"), "/FO", "CSV", "/NH"])
        .creation_flags(NO_WINDOW)
        .output();
    let Ok(out) = out else { return vec![] };
    parse_tasklist(&String::from_utf8_lossy(&out.stdout), me)
}

fn parse_tasklist(out: &str, me: u32) -> Vec<u32> {
    out.lines()
        .filter_map(|l| {
            let cols: Vec<&str> = l.split("\",\"").collect();
            if cols.len() > 1 && cols[0].trim_matches('"').eq_ignore_ascii_case(EXE) {
                cols[1].trim_matches('"').parse::<u32>().ok().filter(|pid| *pid != me)
            } else {
                None
            }
        })
        .collect()
}

/// Another wortschatz.exe is running (not this process).
pub fn app_running() -> bool {
    !running_pids().is_empty()
}

fn wait_until_closed(secs: u64) -> bool {
    let end = std::time::Instant::now() + std::time::Duration::from_secs(secs);
    while std::time::Instant::now() < end {
        if !app_running() {
            return true;
        }
        std::thread::sleep(std::time::Duration::from_millis(300));
    }
    !app_running()
}

/// Closes the open WortSchatz so its files can be replaced. First the same request as
/// the window's X button (every change is already saved in the database, so nothing is
/// lost); only if it is still there after a few seconds (a frozen window, an old copy
/// busy with a reminder) is the process ended. Only wortschatz.exe processes are touched.
pub fn close_running() -> Result<(), String> {
    let pids = running_pids();
    if pids.is_empty() {
        return Ok(());
    }
    for pid in &pids {
        let _ = std::process::Command::new("taskkill").args(["/PID", &pid.to_string()]).creation_flags(NO_WINDOW).output();
    }
    if wait_until_closed(6) {
        return Ok(());
    }
    for pid in running_pids() {
        let _ = std::process::Command::new("taskkill").args(["/PID", &pid.to_string(), "/F"]).creation_flags(NO_WINDOW).output();
    }
    if wait_until_closed(4) {
        // give Windows a moment to release the exe file
        std::thread::sleep(std::time::Duration::from_millis(400));
        Ok(())
    } else {
        Err("RUNNING".into())
    }
}

/* ------------------------------------------------------------------ install / uninstall */

pub fn install(dir: &Path, desktop: bool, start_menu: bool, close_app: bool, step: &dyn Fn(&str)) -> Result<PathBuf, String> {
    if app_running() {
        if !close_app {
            return Err("RUNNING".into());
        }
        step("close");
        close_running()?;
    }
    step("copy");
    std::fs::create_dir_all(dir).map_err(|e| format!("Klasör oluşturulamadı: {e}"))?;
    let me = std::env::current_exe().map_err(|e| e.to_string())?;
    let exe = dir.join(EXE);
    if !same_path(&me, &exe) {
        let tmp = dir.join("wortschatz.exe.yeni");
        std::fs::copy(&me, &tmp).map_err(|e| format!("WortSchatz kopyalanamadı: {e}"))?;
        if exe.exists() {
            if let Err(e) = std::fs::remove_file(&exe) {
                let _ = std::fs::remove_file(&tmp);
                return Err(format!("Eski WortSchatz değiştirilemedi (açık olabilir): {e}"));
            }
        }
        std::fs::rename(&tmp, &exe).map_err(|e| format!("WortSchatz yerleştirilemedi: {e}"))?;
    }
    let icon = icon_file(dir);
    let icon = if std::fs::write(&icon, ICON_ICO).is_ok() { icon } else { exe.clone() };
    for old in old_icon_files(dir) {
        let _ = std::fs::remove_file(old);
    }
    let _ = std::fs::write(png_file(dir), ICON_PNG);

    step("shortcuts");
    let mut touched = vec![exe.clone(), icon.clone()];
    for (want, path) in [(desktop, desktop_link()), (start_menu, start_link())] {
        let Some(path) = path else { continue };
        if want {
            // a fresh file, not an edited one: Explorer re-reads its icon
            let _ = std::fs::remove_file(&path);
            make_shortcut(&path, &exe, dir, &icon)?;
            touched.push(path);
        } else {
            let _ = std::fs::remove_file(&path);
        }
    }
    touched.extend(repoint_pinned(&exe, &icon));
    touch_shell(&touched);
    let un = dir.join(UNINSTALLER);
    let _ = std::fs::remove_file(&un);
    if std::fs::hard_link(&exe, &un).is_err() {
        std::fs::copy(&exe, &un).map_err(|e| format!("Kaldırıcı yazılamadı: {e}"))?;
    }

    step("register");
    reg_delete(UNINSTALL_KEY);
    let e = exe.to_string_lossy().to_string();
    let kb = std::fs::metadata(&exe).map(|m| m.len() / 1024).unwrap_or(0) as u32;
    reg_write(
        UNINSTALL_KEY,
        &[
            ("DisplayName", RegValue::Str("WortSchatz".into())),
            ("DisplayVersion", RegValue::Str(VERSION.into())),
            ("Publisher", RegValue::Str("WortSchatz".into())),
            ("DisplayIcon", RegValue::Str(format!("{},0", icon.display()))),
            ("InstallLocation", RegValue::Str(dir.to_string_lossy().to_string())),
            ("UninstallString", RegValue::Str(format!("\"{e}\" --kaldir"))),
            ("QuietUninstallString", RegValue::Str(format!("\"{e}\" --kaldir --sessiz"))),
            ("NoModify", RegValue::Dword(1)),
            ("NoRepair", RegValue::Dword(1)),
            ("EstimatedSize", RegValue::Dword(kb)),
        ],
    )?;
    let _ = register_identity(&exe);
    // reminders the user turned on point at the (new) exe
    crate::notify::reapply_for(&exe);
    refresh_icons();
    Ok(exe)
}

static AFTER_EXIT: Mutex<Option<String>> = Mutex::new(None);

pub fn uninstall(wipe_settings: bool, close_app: bool, step: &dyn Fn(&str)) -> Result<(), String> {
    let me = std::env::current_exe().map_err(|e| e.to_string())?;
    let dir = me.parent().map(Path::to_path_buf).ok_or("klasör bulunamadı")?;
    let ours = existing().is_some_and(|(d, _)| same_path(&d, &dir));
    if !ours {
        return Err("NOT_INSTALLED".into());
    }
    if app_running() {
        if !close_app {
            return Err("RUNNING".into());
        }
        step("close");
        close_running()?;
    }
    step("shortcuts");
    for p in [desktop_link(), start_link()].into_iter().flatten() {
        let _ = std::fs::remove_file(p);
    }
    crate::notify::remove_all();
    step("register");
    reg_delete(UNINSTALL_KEY);
    reg_delete(PROTOCOL_KEY);
    reg_delete(AUMID_KEY);
    refresh_icons();
    step("files");
    let _ = std::fs::remove_file(dir.join("wortschatz.exe.yeni"));
    let _ = std::fs::remove_file(png_file(&dir));
    for f in old_icon_files(&dir).into_iter().chain(Some(icon_file(&dir))) {
        let _ = std::fs::remove_file(f);
    }
    let mut script = String::from("ping 127.0.0.1 -n 4 > nul");
    for f in [dir.join(EXE), dir.join(UNINSTALLER), me.clone()] {
        script.push_str(&format!(" & del /f /q \"{}\"", f.display()));
    }
    script.push_str(&format!(" & rmdir \"{}\"", dir.display()));
    if wipe_settings {
        crate::paths::wipe_settings();
        if let Some(w) = crate::paths::webview_dir() {
            script.push_str(&format!(" & rmdir /s /q \"{}\"", w.display()));
        }
    }
    *AFTER_EXIT.lock().unwrap() = Some(script);
    Ok(())
}

pub fn on_exit() {
    if let Some(script) = AFTER_EXIT.lock().unwrap().take() {
        let _ = std::process::Command::new("cmd.exe").raw_arg("/c").raw_arg(&script).creation_flags(NO_WINDOW).spawn();
    }
}

pub fn run_silent(mode: Mode) -> i32 {
    let res = match mode {
        Mode::Install => {
            let dir = std::env::args().find_map(|a| a.strip_prefix("--hedef=").map(PathBuf::from)).unwrap_or_else(default_dir);
            let sc = !has_arg("--kisayolsuz");
            install(&dir, false, sc, true, &|_| {}).map(|_| ())
        }
        Mode::Uninstall => uninstall(has_arg("--ayarlari-sil"), true, &|_| {}),
        Mode::App => Ok(()),
    };
    on_exit();
    match res {
        Ok(()) => 0,
        Err(e) => {
            eprintln!("{e}");
            1
        }
    }
}

/* ------------------------------------------------------------------ window + commands */

pub fn open_window(app: &AppHandle, mode: Mode) -> tauri::Result<()> {
    let title = if mode == Mode::Uninstall { "WortSchatz Kaldır" } else { "WortSchatz Kurulum" };
    let dark = crate::paths::read_prefs().get("theme").and_then(|t| t.as_str()).map(|t| t != "light").unwrap_or(true);
    let bg = if dark { tauri::window::Color(25, 25, 25, 255) } else { tauri::window::Color(255, 255, 255, 255) };
    WebviewWindowBuilder::new(app, "setup", WebviewUrl::App("setup.html".into()))
        .title(title)
        .inner_size(760.0, 590.0)
        .resizable(false)
        .maximizable(false)
        .decorations(false)
        .background_color(bg)
        .center()
        .build()?;
    Ok(())
}

fn guard() -> Result<Mode, String> {
    match mode() {
        Mode::App => Err("not the installer".into()),
        m => Ok(m),
    }
}

#[derive(Serialize)]
pub struct SetupInfo {
    mode: &'static str,
    version: &'static str,
    default_dir: String,
    existing_dir: Option<String>,
    existing_version: Option<String>,
    running: bool,
    data_dir: String,
    size_mb: f64,
    theme: String,
    lang: Option<String>,
}

#[tauri::command]
pub fn setup_info() -> Result<SetupInfo, String> {
    let m = guard()?;
    let ex = existing();
    let size = std::env::current_exe().ok().and_then(|p| std::fs::metadata(p).ok()).map(|m| m.len()).unwrap_or(0);
    let prefs = crate::paths::read_prefs();
    Ok(SetupInfo {
        mode: if m == Mode::Uninstall { "uninstall" } else { "install" },
        version: VERSION,
        default_dir: default_dir().display().to_string(),
        existing_dir: ex.as_ref().map(|e| e.0.display().to_string()),
        existing_version: ex.as_ref().map(|e| e.1.clone()).filter(|v| !v.is_empty()),
        running: app_running(),
        data_dir: crate::paths::data_dir().display().to_string(),
        size_mb: (size as f64 / 1_048_576.0 * 10.0).round() / 10.0,
        theme: prefs.get("theme").and_then(|t| t.as_str()).unwrap_or("dark").to_string(),
        lang: prefs.get("lang").and_then(|t| t.as_str()).map(str::to_string),
    })
}

#[tauri::command]
pub fn setup_running() -> bool {
    guard().is_ok() && app_running()
}

#[tauri::command]
pub async fn setup_browse(app: AppHandle, current: String, title: Option<String>) -> Option<String> {
    use tauri_plugin_dialog::DialogExt;
    guard().ok()?;
    let mut d = app.dialog().file().set_title(title.unwrap_or_else(|| "WortSchatz".into()));
    if let Some(p) = Path::new(&current).parent().filter(|p| p.exists()) {
        d = d.set_directory(p);
    }
    if let Some(w) = app.get_webview_window("setup") {
        d = d.set_parent(&w);
    }
    let p = d.blocking_pick_folder()?.into_path().ok()?;
    let p = if p.file_name().is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case("wortschatz")) { p } else { p.join("WortSchatz") };
    Some(p.display().to_string())
}

#[tauri::command]
pub async fn setup_install(app: AppHandle, dir: String, desktop: bool, start_menu: bool, lang: Option<String>, close_app: Option<bool>) -> Result<String, String> {
    guard()?;
    let dir = PathBuf::from(dir.trim());
    if !dir.is_absolute() {
        return Err("NOT_ABSOLUTE".into());
    }
    let a = app.clone();
    let exe = tauri::async_runtime::spawn_blocking(move || {
        install(&dir, desktop, start_menu, close_app.unwrap_or(false), &|s| {
            let _ = a.emit("setup-step", s);
        })
        .map(|p| p.display().to_string())
    })
    .await
    .map_err(|e| e.to_string())??;
    if let Some(l) = lang.filter(|l| ["tr", "en", "de", "az", "ru"].contains(&l.as_str())) {
        let mut p = crate::paths::read_prefs();
        p["lang"] = serde_json::Value::String(l);
        let _ = crate::paths::write_prefs(&p);
    }
    Ok(exe)
}

#[tauri::command]
pub async fn setup_uninstall(app: AppHandle, wipe_settings: bool, close_app: Option<bool>) -> Result<(), String> {
    guard()?;
    let a = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        uninstall(wipe_settings, close_app.unwrap_or(false), &|s| {
            let _ = a.emit("setup-step", s);
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn setup_launch(app: AppHandle, exe: String) {
    if guard().is_err() {
        return;
    }
    let p = PathBuf::from(&exe);
    if p.file_name().is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case(EXE)) {
        let _ = std::process::Command::new(&p).current_dir(p.parent().unwrap_or(Path::new("."))).spawn();
    }
    app.exit(0);
}

#[tauri::command]
pub fn setup_quit(app: AppHandle) {
    if guard().is_ok() {
        app.exit(0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_other_wortschatz_processes_are_listed() {
        let out = "\"wortschatz.exe\",\"1200\",\"Console\",\"1\",\"80.000 K\"\r\n\"wortschatz.exe\",\"77\",\"Console\",\"1\",\"9.000 K\"\r\nINFO: No tasks are running which match the specified criteria.\r\n";
        assert_eq!(parse_tasklist(out, 77), vec![1200]);
        assert!(parse_tasklist("INFO: No tasks are running which match the specified criteria.", 1).is_empty());
    }

    #[test]
    fn earlier_icon_files_are_found_and_the_current_ones_kept() {
        let dir = std::env::temp_dir().join(format!("ws-icons-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for f in ["wortschatz-1.0.1.ico", "wortschatz-bildirim.png", "wortschatz.exe", "notes.txt"] {
            std::fs::write(dir.join(f), b"x").unwrap();
        }
        std::fs::write(icon_file(&dir), ICON_ICO).unwrap();
        std::fs::write(png_file(&dir), ICON_PNG).unwrap();
        let mut old: Vec<String> = old_icon_files(&dir).iter().map(|p| p.file_name().unwrap().to_string_lossy().to_string()).collect();
        old.sort();
        assert_eq!(old, vec!["wortschatz-1.0.1.ico", "wortschatz-bildirim.png"]);
        assert_ne!(fingerprint(b"a"), fingerprint(b"b"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn installer_and_uninstaller_are_recognised_by_name() {
        assert!(is_installer_name("WortSchatz-Kurulum-1.0.0"));
        assert!(is_installer_name("wortschatz_setup"));
        assert!(!is_installer_name("wortschatz"));
        assert!(!is_installer_name("WortSchatz-portable-1.0.0"));
        assert!(is_uninstaller_name("uninstall"));
        assert!(is_uninstaller_name("WortSchatz-Kaldır"));
        assert!(!is_uninstaller_name("wortschatz"));
    }

    #[test]
    fn icons_are_embedded() {
        assert!(ICON_ICO.len() > 1000 && ICON_ICO[..4] == [0, 0, 1, 0]);
        assert_eq!(&ICON_PNG[1..4], b"PNG");
    }
}
