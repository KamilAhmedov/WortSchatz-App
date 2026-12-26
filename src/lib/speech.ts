/**
 * German pronunciation: ElevenLabs (natural voice, online, through the Rust proxy)
 * with the Windows German voice as the offline fallback. Generated audio is kept
 * in memory for the session so the same word never costs a second request.
 */
import { api } from "./api";
import { app, toast } from "./store.svelte";
import { platform } from "./platform";
import { t } from "./i18n/index.svelte";

const DEFAULT_VOICE = "EXAVITQu4vr4xnSDxMaL";
const cache = new Map<string, string>(); // text → object URL
let voiceId: string | null = null;
let current: HTMLAudioElement | null = null;
/** counts what was asked to be spoken: a voice that arrives after a newer request (or Stop) stays silent */
let turn = 0;
let warnedFallback = false;
let warnedNoVoice = false;

/** Phones only play sound that a touch started. The web version therefore keeps one player and
 *  wakes it with the first touch; after that it may also play what arrives a second later. */
let player: HTMLAudioElement | null = null;
export function unlockAudio() {
  player = new Audio("data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=");
  player.play().catch(() => {});
  if ("speechSynthesis" in window) speechSynthesis.speak(new SpeechSynthesisUtterance(""));
}

function hasElevenKey() {
  return app.keys.some((k) => k.service === "elevenlabs" && k.set);
}

export function germanVoices(): SpeechSynthesisVoice[] {
  if (!("speechSynthesis" in window)) return [];
  return speechSynthesis.getVoices().filter((v) => v.lang?.toLowerCase().startsWith("de"));
}

/** Voices load asynchronously in WebView2: resolve once they are there (or after 1.5 s). */
export function voicesReady(): Promise<SpeechSynthesisVoice[]> {
  return new Promise((res) => {
    if (!("speechSynthesis" in window)) return res([]);
    if (speechSynthesis.getVoices().length) return res(germanVoices());
    const done = () => res(germanVoices());
    speechSynthesis.addEventListener("voiceschanged", done, { once: true });
    setTimeout(done, 1500);
  });
}

async function pickVoice() {
  if (voiceId) return voiceId;
  try {
    const r = await api.aiRequest({ service: "elevenlabs", method: "GET", path: "voices", timeoutSecs: 12 });
    const voices = r.status < 300 ? JSON.parse(r.body)?.voices : null;
    const female = voices?.find((v: any) => v.labels?.gender === "female");
    voiceId = (female || voices?.[0])?.voice_id || DEFAULT_VOICE;
  } catch {
    voiceId = DEFAULT_VOICE;
  }
  return voiceId!;
}

function elevenError(status: number) {
  if (status === 401) return t("ai.err.badKey", { provider: "ElevenLabs" });
  if (status === 429) return t("ai.err.rateLimit", { provider: "ElevenLabs" });
  if (status >= 500) return t("ai.err.serverDown", { provider: "ElevenLabs" });
  return `ElevenLabs ${status}`;
}

function halt() {
  if (current) {
    current.pause();
    current = null;
  }
  if ("speechSynthesis" in window) speechSynthesis.cancel();
}

/** false = something newer took over while the voice was being fetched */
async function eleven(text: string, my: number, onEnd?: () => void): Promise<boolean> {
  let url = cache.get(text);
  if (!url) {
    const id = await pickVoice();
    const r = await api.aiRequest({
      service: "elevenlabs",
      path: `text-to-speech/${id}`,
      binary: true,
      timeoutSecs: 30,
      body: { text, model_id: "eleven_multilingual_v2", voice_settings: { stability: 0.5, similarity_boost: 0.75 } },
    });
    if (r.status >= 300) throw new Error(elevenError(r.status));
    const bytes = Uint8Array.from(atob(r.body), (c) => c.charCodeAt(0));
    url = URL.createObjectURL(new Blob([bytes], { type: "audio/mpeg" }));
    if (cache.size > 300) {
      const first = cache.keys().next().value as string;
      URL.revokeObjectURL(cache.get(first)!);
      cache.delete(first);
    }
    cache.set(text, url);
  }
  if (my !== turn) return false;
  halt();
  if (platform.web && player) {
    current = player;
    current.src = url;
  } else current = new Audio(url);
  current.onended = onEnd ?? null;
  current.playbackRate = Math.min(1.2, Math.max(0.7, Number(app.prefs.speechRate) || 0.9) + 0.1);
  await current.play();
  return my === turn;
}

function system(text: string, onEnd?: () => void) {
  if (!("speechSynthesis" in window)) return false;
  const voices = germanVoices();
  if (!voices.length && !warnedNoVoice) {
    warnedNoVoice = true;
    toast(t("tts.noVoice"), "warn", { ms: 9000 });
  }
  const u = new SpeechSynthesisUtterance(text);
  const chosen = app.prefs.systemVoice ? voices.find((v) => v.name === app.prefs.systemVoice) : null;
  u.voice = chosen || voices.find((v) => /katja|hedda|female|frau|anna/i.test(v.name)) || voices[0] || null;
  u.lang = "de-DE";
  u.rate = Number(app.prefs.speechRate) || 0.9;
  if (onEnd) u.onend = u.onerror = onEnd;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
  return true;
}

export function stop() {
  turn++;
  halt();
}

/**
 * Speak German text with the configured source. Never throws: a failing natural
 * voice falls back to Windows and says why once per session.
 */
export async function speak(text: string, opts: { long?: boolean; onEnd?: () => void } = {}) {
  const clean = String(text || "").trim();
  if (!clean) return;
  const my = ++turn;
  const mode = app.prefs.voice ?? "auto";
  // long texts (stories) use the system voice in auto mode to save ElevenLabs quota
  const wantEleven = mode === "elevenlabs" || (mode === "auto" && !opts.long);
  if (wantEleven && hasElevenKey() && app.online) {
    try {
      await eleven(clean, my, opts.onEnd);
      return;
    } catch (e) {
      if (my !== turn) return;
      if (!warnedFallback) {
        warnedFallback = true;
        toast(t("tts.fallback", { e: e instanceof Error ? e.message : String(e) }), "warn");
      }
    }
  } else if (mode === "elevenlabs" && !app.online && !warnedFallback) {
    warnedFallback = true;
    toast(t("tts.offline"), "info");
  }
  if (!system(clean, opts.onEnd)) opts.onEnd?.();
}
