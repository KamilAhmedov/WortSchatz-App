//! The only part of WortSchatz that uses the internet: the AI services and the
//! natural voice. Requests go through here (not through the page), so the keys never
//! sit in the web view: they are kept in `anahtarlar.dat`, encrypted with Windows'
//! DPAPI for this Windows user, and added to the request here.

use crate::paths;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::Read;
use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::time::Duration;

pub const SERVICES: [&str; 3] = ["gemini", "groq", "elevenlabs"];

/* ------------------------------------------------------------------ key storage */

#[cfg(windows)]
pub(crate) fn protect(data: &[u8], encrypt: bool) -> Result<Vec<u8>, String> {
    use windows::Win32::Foundation::{LocalFree, HLOCAL};
    use windows::Win32::Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };
    let input = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
    let mut out = CRYPT_INTEGER_BLOB::default();
    unsafe {
        let r = if encrypt {
            CryptProtectData(&input, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut out)
        } else {
            CryptUnprotectData(&input, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut out)
        };
        r.map_err(|e| format!("Anahtar şifrelemesi başarısız: {}", e.message()))?;
        let bytes = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
        let _ = LocalFree(Some(HLOCAL(out.pbData as *mut core::ffi::c_void)));
        Ok(bytes)
    }
}

#[cfg(not(windows))]
pub(crate) fn protect(data: &[u8], _encrypt: bool) -> Result<Vec<u8>, String> {
    Ok(data.to_vec())
}

/// An error only when the file is there but cannot be read right now; keys that belong to
/// another Windows user or computer cannot be decrypted and count as none.
fn read_keys_strict() -> Result<BTreeMap<String, String>, String> {
    let Some(raw) = paths::read_file(&paths::keys_file()).map_err(|e| format!("Anahtarlar okunamadı: {e}"))? else { return Ok(BTreeMap::new()) };
    Ok(protect(&raw, false)
        .ok()
        .and_then(|plain| serde_json::from_slice::<BTreeMap<String, String>>(&plain).ok())
        .unwrap_or_default())
}

fn read_keys() -> BTreeMap<String, String> {
    read_keys_strict().unwrap_or_default()
}

fn write_keys(keys: &BTreeMap<String, String>) -> Result<(), String> {
    paths::ensure_data_dir()?;
    let plain = serde_json::to_vec(keys).map_err(|e| e.to_string())?;
    let enc = protect(&plain, true)?;
    paths::write_file(&paths::keys_file(), "dat.yeni", &enc).map_err(|e| format!("Anahtarlar kaydedilemedi: {e}"))
}

pub fn get_key(service: &str) -> Option<String> {
    read_keys().get(service).map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

pub fn set_key(service: &str, value: &str) -> Result<(), String> {
    if !SERVICES.contains(&service) {
        return Err(format!("Bilinmeyen servis: {service}"));
    }
    let v = value.trim();
    if v.len() > 400 || v.chars().any(|c| c.is_control() || c == ' ') {
        return Err("Anahtar geçersiz görünüyor (boşluk veya özel karakter var).".into());
    }
    let mut keys = read_keys_strict()?;
    if v.is_empty() {
        keys.remove(service);
    } else {
        keys.insert(service.to_string(), v.to_string());
    }
    write_keys(&keys)
}

#[derive(Serialize)]
pub struct KeyState {
    pub service: String,
    pub set: bool,
    /// "AIza…3fQk": enough to recognise it, not enough to use it
    pub masked: String,
}

pub fn key_states() -> Vec<KeyState> {
    let keys = read_keys();
    SERVICES
        .iter()
        .map(|s| {
            let k = keys.get(*s).cloned().unwrap_or_default();
            let n = k.chars().count();
            let masked = if n > 10 {
                format!("{}…{}", k.chars().take(4).collect::<String>(), k.chars().skip(n - 4).collect::<String>())
            } else if n > 0 {
                "••••".into()
            } else {
                String::new()
            };
            KeyState { service: s.to_string(), set: n > 0, masked }
        })
        .collect()
}

/* ------------------------------------------------------------------ requests */

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiRequest {
    pub service: String,
    #[serde(default = "post")]
    pub method: String,
    pub path: String,
    pub body: Option<serde_json::Value>,
    /// the answer is audio: returned as base64
    #[serde(default)]
    pub binary: bool,
    /// try a key before saving it (Settings → Test)
    pub key: Option<String>,
    pub timeout_secs: Option<u64>,
}

fn post() -> String {
    "POST".into()
}

#[derive(Serialize)]
pub struct AiResponse {
    pub status: u16,
    pub body: String,
    /// The service's own usage counters (Groq sends x-ratelimit-* on every answer).
    pub limits: std::collections::BTreeMap<String, String>,
}

fn path_ok(p: &str) -> bool {
    !p.is_empty()
        && p.len() < 300
        && !p.contains("..")
        && !p.contains("//")
        && !p.starts_with('/')
        && p.chars().all(|c| c.is_ascii_alphanumeric() || "/_-.:?=&%".contains(c))
}

fn base(service: &str) -> Option<&'static str> {
    match service {
        "gemini" => Some("https://generativelanguage.googleapis.com/v1beta/"),
        "groq" => Some("https://api.groq.com/openai/v1/"),
        "elevenlabs" => Some("https://api.elevenlabs.io/v1/"),
        _ => None,
    }
}

/// Errors the page turns into friendly text: `NO_KEY`, `NET:…`, `BAD_REQUEST`.
pub fn request(req: AiRequest) -> Result<AiResponse, String> {
    let base = base(&req.service).ok_or("BAD_REQUEST")?;
    if !path_ok(&req.path) {
        return Err("BAD_REQUEST".into());
    }
    let key = req.key.clone().map(|k| k.trim().to_string()).filter(|k| !k.is_empty()).or_else(|| get_key(&req.service));
    let Some(key) = key else { return Err("NO_KEY".into()) };
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(8))
        .timeout(Duration::from_secs(req.timeout_secs.unwrap_or(90).clamp(5, 180)))
        .user_agent(concat!("WortSchatz-Desktop/", env!("CARGO_PKG_VERSION")))
        .build();
    let url = format!("{base}{}", req.path);
    let method = if req.method.eq_ignore_ascii_case("GET") { "GET" } else { "POST" };
    let mut r = agent.request(method, &url);
    r = match req.service.as_str() {
        "gemini" => r.set("x-goog-api-key", &key),
        "groq" => r.set("Authorization", &format!("Bearer {key}")),
        _ => r.set("xi-api-key", &key),
    };
    if req.binary {
        r = r.set("Accept", "audio/mpeg");
    }
    let res = match (&req.body, method) {
        (Some(b), "POST") => r.send_json(b.clone()),
        (None, "POST") => r.send_string(""),
        _ => r.call(),
    };
    let (status, resp) = match res {
        Ok(resp) => (resp.status(), resp),
        Err(ureq::Error::Status(code, resp)) => (code, resp),
        Err(ureq::Error::Transport(t)) => return Err(format!("NET:{t}")),
    };
    let limits = resp
        .headers_names()
        .into_iter()
        .filter(|n| n.to_ascii_lowercase().starts_with("x-ratelimit-") || n.eq_ignore_ascii_case("retry-after"))
        .filter_map(|n| resp.header(&n).map(|v| (n.to_ascii_lowercase(), v.chars().take(40).collect())))
        .collect();
    let body = if req.binary && status < 300 {
        let mut buf = Vec::new();
        resp.into_reader().take(25 * 1024 * 1024).read_to_end(&mut buf).map_err(|e| format!("NET:{e}"))?;
        base64::engine::general_purpose::STANDARD.encode(buf)
    } else {
        resp.into_string().map_err(|e| format!("NET:{e}"))?
    };
    Ok(AiResponse { status, body, limits })
}

/* ------------------------------------------------------------------ connection check */

fn reach(addr: SocketAddr) -> bool {
    TcpStream::connect_timeout(&addr, Duration::from_millis(1800)).is_ok()
}

/// Is the internet reachable? A plain TCP connection, nothing is sent.
pub fn online() -> bool {
    for ip in ["1.1.1.1:443", "8.8.8.8:443"] {
        if reach(ip.parse().unwrap()) {
            return true;
        }
    }
    // networks that block public DNS IPs: try a real AI host
    ("generativelanguage.googleapis.com", 443)
        .to_socket_addrs()
        .map(|mut a| a.next().is_some_and(reach))
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_api_paths_are_allowed() {
        assert!(path_ok("models/gemini-3.6-flash:generateContent"));
        assert!(path_ok("chat/completions"));
        assert!(path_ok("models?pageSize=100"));
        assert!(path_ok("text-to-speech/EXAVITQu4vr4xnSDxMaL"));
        assert!(!path_ok("https://evil.example/x"));
        assert!(!path_ok("../secrets"));
        assert!(!path_ok("/models"));
        assert!(!path_ok("a b"));
    }
}
