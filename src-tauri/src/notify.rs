//! Reminders ("Bugün 12 kelime seni bekliyor") as Windows notifications.
//!
//! Nothing stays running for this: Windows starts `wortschatz.exe --hatirlat=…`
//! at the chosen moments, that process reads the database (read-only), decides
//! whether a reminder is worth showing, shows it and exits within a second.
//! * at sign-in: a value under HKCU\…\Run
//! * at fixed times: tasks in the Task Scheduler folder "WortSchatz"
//! * streak guard: one more task in the evening, only shown when today is empty
//!
//! Clicking the notification opens `wortschatz://tekrar` (the review screen).

use crate::{db, paths, setup};
use serde::{Deserialize, Serialize};
use std::os::windows::process::CommandExt;
use std::path::Path;

const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const RUN_VALUE: &str = "WortSchatz Hatirlatici";
const TASK_PREFIX: &str = r"WortSchatz\Hatirlatma-";
const STREAK_TASK: &str = r"WortSchatz\Seri-Koruyucu";

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct Reminders {
    pub enabled: bool,
    pub on_login: bool,
    /// "HH:MM", at most 3
    pub times: Vec<String>,
    /// 1 = Monday … 7 = Sunday
    pub days: Vec<u8>,
    /// show only when at least this many words are due
    pub min_due: i64,
    /// already studied today → stay quiet
    pub skip_if_done_today: bool,
    pub streak_guard: bool,
    pub streak_time: String,
    pub sound: bool,
    /// no sign-in reminders in this window ("23:00" – "07:00")
    pub quiet_hours: bool,
    pub quiet_start: String,
    pub quiet_end: String,
    /// "detailed" (counts + streak) | "short"
    pub style: String,
}

impl Default for Reminders {
    fn default() -> Self {
        Reminders {
            enabled: false,
            on_login: true,
            times: vec!["19:00".into()],
            days: vec![1, 2, 3, 4, 5, 6, 7],
            min_due: 1,
            skip_if_done_today: true,
            streak_guard: true,
            streak_time: "21:30".into(),
            sound: true,
            quiet_hours: true,
            quiet_start: "23:00".into(),
            quiet_end: "07:00".into(),
            style: "detailed".into(),
        }
    }
}

pub fn load() -> Reminders {
    paths::read_prefs().get("reminders").and_then(|v| serde_json::from_value(v.clone()).ok()).unwrap_or_default()
}

fn valid_time(t: &str) -> bool {
    let b = t.as_bytes();
    b.len() == 5 && b[2] == b':' && t[..2].parse::<u8>().is_ok_and(|h| h < 24) && t[3..].parse::<u8>().is_ok_and(|m| m < 60)
}

fn day_names(days: &[u8]) -> String {
    const N: [&str; 7] = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];
    let mut d: Vec<u8> = days.iter().copied().filter(|d| (1..=7).contains(d)).collect();
    d.sort();
    d.dedup();
    d.iter().map(|x| N[(*x - 1) as usize]).collect::<Vec<_>>().join(",")
}

fn schtasks(args: &[&str]) -> Result<(), String> {
    let out = std::process::Command::new("schtasks.exe")
        .args(args)
        .creation_flags(setup::NO_WINDOW)
        .output()
        .map_err(|e| format!("Görev Zamanlayıcı açılamadı: {e}"))?;
    if out.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

fn delete_task(name: &str) {
    let _ = schtasks(&["/Delete", "/TN", name, "/F"]);
}

/// The task as Task Scheduler's own XML. The plain command line cannot say that the task may
/// also run on battery, and Windows' default is that it may not: a laptop that was not
/// plugged in never got a reminder.
fn task_xml(time: &str, days: &str, exe: &Path, kind: &str) -> String {
    const N: [(&str, &str); 7] = [
        ("MON", "Monday"), ("TUE", "Tuesday"), ("WED", "Wednesday"), ("THU", "Thursday"), ("FRI", "Friday"), ("SAT", "Saturday"), ("SUN", "Sunday"),
    ];
    let on: String = N.iter().filter(|(s, _)| days.split(',').any(|d| d == *s)).map(|(_, l)| format!("<{l} />")).collect();
    format!(
        r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
<Triggers><CalendarTrigger><StartBoundary>{}T{time}:00</StartBoundary><Enabled>true</Enabled><ScheduleByWeek><WeeksInterval>1</WeeksInterval><DaysOfWeek>{on}</DaysOfWeek></ScheduleByWeek></CalendarTrigger></Triggers>
<Principals><Principal id="Author"><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><ExecutionTimeLimit>PT5M</ExecutionTimeLimit></Settings>
<Actions Context="Author"><Exec><Command>{}</Command><Arguments>--hatirlat={kind}</Arguments></Exec></Actions>
</Task>"#,
        chrono::Local::now().format("%Y-%m-%d"),
        esc(&exe.display().to_string()),
    )
}

fn create_task(name: &str, time: &str, days: &str, exe: &Path, kind: &str) -> Result<(), String> {
    let file = std::env::temp_dir().join(format!("wortschatz-gorev-{}.xml", std::process::id()));
    let mut bytes = vec![0xFF, 0xFE];
    bytes.extend(task_xml(time, days, exe, kind).encode_utf16().flat_map(u16::to_le_bytes));
    let made = std::fs::write(&file, bytes).map_err(|e| e.to_string()).and_then(|_| schtasks(&["/Create", "/F", "/TN", name, "/XML", &file.to_string_lossy()]));
    let _ = std::fs::remove_file(&file);
    if made.is_ok() {
        return made;
    }
    let tr = format!("\"{}\" --hatirlat={kind}", exe.display());
    schtasks(&["/Create", "/F", "/TN", name, "/SC", "WEEKLY", "/D", days, "/ST", time, "/TR", &tr])
}

pub fn remove_all() {
    setup::reg_delete_value(RUN_KEY, RUN_VALUE);
    for i in 1..=3 {
        delete_task(&format!("{TASK_PREFIX}{i}"));
    }
    delete_task(STREAK_TASK);
}

/// Writes the sign-in entry and the scheduled tasks for these settings.
pub fn apply(r: &Reminders, exe: &Path) -> Result<(), String> {
    remove_all();
    if !r.enabled {
        return Ok(());
    }
    let days = day_names(&r.days);
    if days.is_empty() {
        return Err("En az bir gün seçmelisin.".into());
    }
    if r.on_login {
        setup::reg_write(RUN_KEY, &[(RUN_VALUE, setup::RegValue::Str(format!("\"{}\" --hatirlat=giris", exe.display())))])?;
    }
    for (i, t) in r.times.iter().filter(|t| valid_time(t)).take(3).enumerate() {
        create_task(&format!("{TASK_PREFIX}{}", i + 1), t, &days, exe, "saat")?;
    }
    if r.streak_guard && valid_time(&r.streak_time) {
        create_task(STREAK_TASK, &r.streak_time, "MON,TUE,WED,THU,FRI,SAT,SUN", exe, "seri")?;
    }
    Ok(())
}

/// After an update the reminders point at the newly installed exe.
pub fn reapply_for(exe: &Path) {
    let r = load();
    if r.enabled {
        let _ = apply(&r, exe);
    }
}

/* ------------------------------------------------------------------ texts */

struct Texts {
    due_title: &'static str,
    due_body: &'static str,
    due_body_streak: &'static str,
    short_body: &'static str,
    streak_title: &'static str,
    streak_body: &'static str,
    open: &'static str,
    later: &'static str,
    test_title: &'static str,
    test_body: &'static str,
}

fn texts(lang: &str) -> Texts {
    match lang {
        "en" => Texts {
            due_title: "{n} {w} waiting for you",
            due_body: "A short review keeps them fresh. It only takes a few minutes.",
            due_body_streak: "Your streak: {s} days. Keep it going with a quick review.",
            short_body: "Time for today's review.",
            streak_title: "Don't break your {s}-day streak!",
            streak_body: "You haven't studied today yet. A few words are enough.",
            open: "Start review",
            later: "Later",
            test_title: "WortSchatz reminders work",
            test_body: "This is what your reminders will look like.",
        },
        "de" => Texts {
            due_title: "{n} {w} auf dich",
            due_body: "Eine kurze Wiederholung hält sie frisch. Es dauert nur ein paar Minuten.",
            due_body_streak: "Deine Serie: {s} Tage. Mach mit einer kurzen Wiederholung weiter.",
            short_body: "Zeit für die heutige Wiederholung.",
            streak_title: "Verliere deine {s}-{d}-Serie nicht!",
            streak_body: "Du hast heute noch nicht gelernt. Ein paar Wörter reichen.",
            open: "Wiederholen",
            later: "Später",
            test_title: "WortSchatz-Erinnerungen funktionieren",
            test_body: "So sehen deine Erinnerungen aus.",
        },
        "ru" => Texts {
            due_title: "{n} {w} на повторение",
            due_body: "Короткое повторение сохранит их в памяти. Это займёт всего несколько минут.",
            due_body_streak: "Ваша серия: {s} {d}. Продолжите её коротким повторением.",
            short_body: "Пора сделать сегодняшнее повторение.",
            streak_title: "Не прерывайте серию в {s} {d}!",
            streak_body: "Сегодня вы ещё не занимались. Хватит нескольких слов.",
            open: "Начать повторение",
            later: "Позже",
            test_title: "Напоминания WortSchatz работают",
            test_body: "Так будут выглядеть ваши напоминания.",
        },
        "az" => Texts {
            due_title: "{n} söz səni gözləyir",
            due_body: "Qısa bir təkrar onları təzə saxlayır. Cəmi bir neçə dəqiqə çəkir.",
            due_body_streak: "Seriyan: {s} gün. Qısa bir təkrarla davam et.",
            short_body: "Bugünkü təkrarın vaxtıdır.",
            streak_title: "{s} günlük seriyanı qırma!",
            streak_body: "Bu gün hələ çalışmamısan. Bir neçə söz kifayətdir.",
            open: "Təkrara başla",
            later: "Sonra",
            test_title: "WortSchatz xatırlatmaları işləyir",
            test_body: "Xatırlatmaların belə görünəcək.",
        },
        _ => Texts {
            due_title: "{n} kelime seni bekliyor",
            due_body: "Kısa bir tekrar onları taze tutar. Sadece birkaç dakika sürer.",
            due_body_streak: "Serin: {s} gün. Kısa bir tekrarla devam et.",
            short_body: "Bugünkü tekrarın zamanı geldi.",
            streak_title: "{s} günlük serini bozma!",
            streak_body: "Bugün henüz çalışmadın. Birkaç kelime yeterli.",
            open: "Tekrara başla",
            later: "Sonra",
            test_title: "WortSchatz hatırlatmaları çalışıyor",
            test_body: "Hatırlatmaların böyle görünecek.",
        },
    }
}

/// Russian nouns after a number: 1 слово, 2 слова, 5 слов, 21 слово, 11 слов.
fn ru_plural(n: i64, one: &'static str, few: &'static str, many: &'static str) -> &'static str {
    let n = n.unsigned_abs();
    match (n % 10, n % 100) {
        (1, r) if r != 11 => one,
        (2..=4, r) if !(12..=14).contains(&r) => few,
        _ => many,
    }
}

fn lang() -> String {
    paths::read_prefs().get("lang").and_then(|v| v.as_str()).unwrap_or("tr").to_string()
}

fn esc(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// `logo`: the app's picture, shown inside the notification. Windows keeps the app icon of a
/// notification cached for a long time, so after a logo change the header could still show the
/// old one; a picture given with the notification itself is always read fresh.
pub fn show_toast(title: &str, body: &str, open: &str, later: &str, sound: bool, logo: Option<&Path>) -> Result<(), String> {
    use windows::core::HSTRING;
    use windows::UI::Notifications::{ToastNotification, ToastNotificationManager};
    let audio = if sound { r#"<audio src="ms-winsoundevent:Notification.Reminder"/>"# } else { r#"<audio silent="true"/>"# };
    let image = logo
        .filter(|p| p.exists())
        .map(|p| format!(r#"<image placement="appLogoOverride" hint-crop="none" src="{}"/>"#, esc(&file_url(p))))
        .unwrap_or_default();
    let xml = format!(
        r#"<toast activationType="protocol" launch="wortschatz://tekrar"><visual><binding template="ToastGeneric"><text>{}</text><text>{}</text>{image}</binding></visual><actions><action content="{}" activationType="protocol" arguments="wortschatz://tekrar"/><action content="{}" activationType="system" arguments="dismiss"/></actions>{audio}</toast>"#,
        esc(title),
        esc(body),
        esc(open),
        esc(later)
    );
    let err = |e: windows::core::Error| format!("Bildirim gösterilemedi: {}", e.message());
    let doc = toast_doc(&xml).map_err(err)?;
    let toast = ToastNotification::CreateToastNotification(&doc).map_err(err)?;
    let notifier = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(setup::APP_ID)).map_err(err)?;
    notifier.Show(&toast).map_err(err)?;
    Ok(())
}

fn toast_doc(xml: &str) -> windows::core::Result<windows::Data::Xml::Dom::XmlDocument> {
    let doc = windows::Data::Xml::Dom::XmlDocument::new()?;
    doc.LoadXml(&windows::core::HSTRING::from(xml))?;
    Ok(doc)
}

fn file_url(p: &Path) -> String {
    let s = p.display().to_string().replace('\\', "/");
    let s = s.replace('%', "%25").replace(' ', "%20").replace('#', "%23");
    format!("file:///{s}")
}

/// Registers the notification name + icon for this exe and returns the picture to show.
fn identity() -> Option<std::path::PathBuf> {
    std::env::current_exe().ok().and_then(|exe| setup::register_identity(&exe))
}

/// Settings → "Try it": a sample notification now.
pub fn test() -> Result<(), String> {
    let logo = identity();
    let t = texts(&lang());
    show_toast(t.test_title, t.test_body, t.open, t.later, load().sound, logo.as_deref())
}

fn minutes(t: &str) -> Option<u32> {
    valid_time(t).then(|| t[..2].parse::<u32>().unwrap() * 60 + t[3..].parse::<u32>().unwrap())
}

fn in_quiet(now: u32, start: u32, end: u32) -> bool {
    if start == end {
        false
    } else if start < end {
        now >= start && now < end
    } else {
        now >= start || now < end
    }
}

/// What a reminder of this kind would say now (None = stay quiet). Pure, for tests.
fn decide(kind: &str, r: &Reminders, s: &db::Summary, now_min: u32, weekday: u8, lang: &str) -> Option<(String, String)> {
    if !r.enabled || !r.days.contains(&weekday) && kind != "seri" {
        return None;
    }
    let t = texts(lang);
    // the noun after a number: Russian has three forms, English and German two
    let (w, d) = match lang {
        "ru" => (ru_plural(s.due, "слово", "слова", "слов"), ru_plural(s.streak, "день", "дня", "дней")),
        "en" => (if s.due == 1 { "word is" } else { "words are" }, ""),
        "de" => (if s.due == 1 { "Wort wartet" } else { "Wörter warten" }, if s.streak == 1 { "Tages" } else { "Tage" }),
        _ => ("", ""),
    };
    let fill = |x: &str| {
        x.replace("{n}", &s.due.to_string())
            .replace("{s}", &s.streak.to_string())
            .replace("{w}", w)
            .replace("{d}", d)
    };
    if kind == "seri" {
        return (s.today_activity == 0 && s.streak > 0).then(|| (fill(t.streak_title), fill(t.streak_body)));
    }
    if kind == "giris" && r.quiet_hours {
        if let (Some(a), Some(b)) = (minutes(&r.quiet_start), minutes(&r.quiet_end)) {
            if in_quiet(now_min, a, b) {
                return None;
            }
        }
    }
    if s.due < r.min_due.max(1) || (r.skip_if_done_today && s.today_activity > 0) {
        return None;
    }
    let body = if r.style == "short" {
        t.short_body.to_string()
    } else if s.streak > 1 {
        fill(t.due_body_streak)
    } else {
        t.due_body.to_string()
    };
    Some((fill(t.due_title), body))
}

/// `--hatirlat=giris|saat|seri`: decide, maybe show, exit.
pub fn run(kind: &str) -> i32 {
    use chrono::{Datelike, Local, Timelike};
    let r = load();
    let Some(conn) = db::open_read_only(&paths::db_file()) else { return 0 };
    let s = db::summary(&conn);
    drop(conn);
    let now = Local::now();
    let lang = lang();
    // a sign-in right after another reminder: don't nag twice within 90 minutes
    // (the times the user picked always come, even close together)
    let stamp = paths::data_dir().join(".son-hatirlatma");
    let recent = std::fs::metadata(&stamp)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.elapsed().ok())
        .is_some_and(|e| e.as_secs() < 90 * 60);
    if recent && kind == "giris" {
        return 0;
    }
    let Some((title, body)) = decide(kind, &r, &s, now.hour() * 60 + now.minute(), now.weekday().number_from_monday() as u8, &lang) else {
        return 0;
    };
    let logo = identity();
    let t = texts(&lang);
    let ok = show_toast(&title, &body, t.open, t.later, r.sound, logo.as_deref()).is_ok();
    let _ = std::fs::write(&stamp, b"");
    // give the notification platform a moment before the process ends
    std::thread::sleep(std::time::Duration::from_millis(800));
    if ok { 0 } else { 1 }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reminder_tasks_also_run_on_battery() {
        let x = task_xml("19:30", "MON,SUN", Path::new(r"C:\A & B\wortschatz.exe"), "saat");
        assert!(x.contains("<DisallowStartIfOnBatteries>false<"));
        assert!(x.contains("T19:30:00<"));
        assert!(x.contains("<DaysOfWeek><Monday /><Sunday /></DaysOfWeek>"));
        assert!(x.contains(r"<Command>C:\A &amp; B\wortschatz.exe</Command><Arguments>--hatirlat=saat</Arguments>"));
    }

    /// Registers a real task under its own test name, looks at it and removes it.
    #[test]
    #[ignore = "changes the Task Scheduler for a moment"]
    fn windows_accepts_the_task() {
        let name = r"WortSchatz-Test\Deneme";
        create_task(name, "03:10", "MON", Path::new(r"C:\Yok Boyle\yok.exe"), "saat").unwrap();
        let out = std::process::Command::new("schtasks.exe").args(["/Query", "/TN", name, "/XML"]).output().unwrap();
        delete_task(name);
        let x = String::from_utf8_lossy(&out.stdout).replace('\0', "");
        eprintln!("{x}");
        assert!(x.contains("<DisallowStartIfOnBatteries>false") && x.contains("Yok Boyle"));
    }

    fn sum(due: i64, today: i64, streak: i64) -> db::Summary {
        db::Summary { due, today_activity: today, streak }
    }

    #[test]
    fn reminder_rules() {
        let r = Reminders { enabled: true, ..Default::default() };
        // 12 due, nothing done today → reminder with the count
        let (t, _) = decide("saat", &r, &sum(12, 0, 0), 19 * 60, 3, "tr").unwrap();
        assert_eq!(t, "12 kelime seni bekliyor");
        // nothing due → quiet
        assert!(decide("saat", &r, &sum(0, 0, 3), 19 * 60, 3, "tr").is_none());
        // sign-in during quiet hours → quiet
        assert!(decide("giris", &r, &sum(12, 0, 0), 23 * 60 + 30, 3, "tr").is_none());
        assert!(decide("giris", &r, &sum(12, 0, 0), 6 * 60, 3, "tr").is_none());
        assert!(decide("giris", &r, &sum(12, 0, 0), 8 * 60, 3, "tr").is_some());
        // a day that is not selected → quiet
        let weekdays = Reminders { days: vec![1, 2, 3, 4, 5], ..r.clone() };
        assert!(decide("saat", &weekdays, &sum(12, 0, 0), 19 * 60, 6, "tr").is_none());
        // streak guard only when today is empty and there is a streak
        assert!(decide("seri", &r, &sum(5, 0, 4), 21 * 60, 3, "tr").is_some());
        assert!(decide("seri", &r, &sum(5, 3, 4), 21 * 60, 3, "tr").is_none());
        assert!(decide("seri", &r, &sum(5, 0, 0), 21 * 60, 3, "tr").is_none());
        // already studied today → quiet, however many are due (the setting says so)
        assert!(decide("saat", &r, &sum(40, 5, 0), 19 * 60, 3, "tr").is_none());
        let keep_on = Reminders { skip_if_done_today: false, ..r.clone() };
        assert!(decide("saat", &keep_on, &sum(40, 5, 0), 19 * 60, 3, "tr").is_some());
        // Russian: the noun follows the number
        let (t, b) = decide("saat", &r, &sum(3, 0, 21), 19 * 60, 3, "ru").unwrap();
        assert_eq!(t, "3 слова на повторение");
        assert!(b.contains("21 день"));
        assert_eq!(decide("saat", &r, &sum(11, 0, 0), 19 * 60, 3, "ru").unwrap().0, "11 слов на повторение");
        assert_eq!(decide("saat", &r, &sum(1, 0, 0), 19 * 60, 3, "ru").unwrap().0, "1 слово на повторение");
        assert_eq!(decide("seri", &r, &sum(5, 0, 5), 21 * 60, 3, "ru").unwrap().0, "Не прерывайте серию в 5 дней!");
        // English and German: one word, several words
        assert_eq!(decide("saat", &r, &sum(1, 0, 0), 19 * 60, 3, "en").unwrap().0, "1 word is waiting for you");
        assert_eq!(decide("saat", &r, &sum(4, 0, 0), 19 * 60, 3, "en").unwrap().0, "4 words are waiting for you");
        assert_eq!(decide("saat", &r, &sum(1, 0, 0), 19 * 60, 3, "de").unwrap().0, "1 Wort wartet auf dich");
        assert_eq!(decide("saat", &r, &sum(7, 0, 0), 19 * 60, 3, "de").unwrap().0, "7 Wörter warten auf dich");
        assert_eq!(decide("seri", &r, &sum(5, 0, 1), 21 * 60, 3, "de").unwrap().0, "Verliere deine 1-Tages-Serie nicht!");
        // turned off → quiet
        assert!(decide("saat", &Reminders::default(), &sum(12, 0, 0), 19 * 60, 3, "tr").is_none());
    }

    #[test]
    fn the_logo_goes_into_the_notification() {
        let u = file_url(Path::new(r"C:\Users\A B\Programs\WortSchatz\wortschatz-bildirim-1a2b3c4d.png"));
        assert_eq!(u, "file:///C:/Users/A%20B/Programs/WortSchatz/wortschatz-bildirim-1a2b3c4d.png");
        let xml = format!(r#"<toast><visual><binding template="ToastGeneric"><text>a &amp; b</text><image placement="appLogoOverride" hint-crop="none" src="{}"/></binding></visual></toast>"#, esc(&u));
        assert!(toast_doc(&xml).is_ok());
    }

    #[test]
    fn task_arguments() {
        assert_eq!(day_names(&[7, 1, 3, 3, 9]), "MON,WED,SUN");
        assert!(valid_time("07:05"));
        assert!(!valid_time("24:00"));
        assert!(!valid_time("7:05"));
        assert!(in_quiet(30, 23 * 60, 7 * 60));
        assert!(!in_quiet(12 * 60, 23 * 60, 7 * 60));
    }
}
