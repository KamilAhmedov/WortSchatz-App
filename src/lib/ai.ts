/**
 * Gemini and Groq through the Rust proxy (keys never reach this page).
 * Ported from the web app's aiClient: official JSON mode on both providers,
 * tolerant JSON parsing, hidden reasoning for "thinking" models, a retry
 * without thinkingConfig / reasoning_format on HTTP 400, readable errors.
 */
import { api } from "./api";
import { app } from "./store.svelte";
import { t } from "./i18n/index.svelte";
import type { AiTask, Provider } from "./types";

export class AiError extends Error {
  key: string;
  vars?: Record<string, string | number>;
  constructor(key: string, vars?: Record<string, string | number>) {
    super(key);
    this.key = key;
    this.vars = vars;
  }
}

/** A user-facing sentence for any error thrown by this module. */
export function aiErrorText(e: unknown): string {
  if (e instanceof AiError) return t(e.key, e.vars);
  const m = e instanceof Error ? e.message : String(e ?? "");
  if (m === "NO_KEY") return t("ai.err.noKey", { provider: "" });
  if (m.startsWith("NET:")) return t("ai.err.net");
  return m;
}

export const PROVIDERS: { id: Provider; name: string }[] = [
  { id: "gemini", name: "Gemini" },
  { id: "groq", name: "Groq" },
];
const providerName = (p: Provider) => (p === "groq" ? "Groq" : "Gemini");

export const DEFAULT_MODEL: Record<Provider, string> = {
  gemini: "gemini-3.6-flash",
  groq: "openai/gpt-oss-120b",
};

export const FALLBACK_MODELS: Record<Provider, { id: string; name: string }[]> = {
  groq: [
    { id: "openai/gpt-oss-120b", name: "GPT-OSS 120B" },
    { id: "openai/gpt-oss-20b", name: "GPT-OSS 20B" },
  ],
  gemini: [
    { id: "gemini-3.6-flash", name: "Gemini 3.6 Flash" },
    { id: "gemini-3.7-flash", name: "Gemini 3.7 Flash" },
    { id: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash-Lite" },
  ],
};

/* ---------------------------------------------------------------- parsing */

export function parseJsonLoose(text: string): any {
  if (!text) throw new AiError("ai.err.empty");
  let s = String(text).trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  try {
    return JSON.parse(s);
  } catch {
    /* deeper attempts below */
  }
  const a = s.indexOf("{");
  const b = s.lastIndexOf("}");
  if (a >= 0 && b > a) {
    s = s.slice(a, b + 1);
    try {
      return JSON.parse(s);
    } catch {
      /* trailing commas */
    }
    try {
      return JSON.parse(s.replace(/,\s*([}\]])/g, "$1"));
    } catch {
      /* give up */
    }
  }
  throw new AiError("ai.err.badJson");
}

const THINKING = /gpt-oss|qwen|deepseek-r1|magistral|reasoning|thinking/i;
function stripThinking(s: unknown) {
  return String(s || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<think>[\s\S]*$/i, "")
    .replace(/<\/think>/gi, "")
    .trim();
}

function httpError(p: Provider, status: number, detail: string) {
  const provider = providerName(p);
  if (status === 401 || status === 403 || /API key not valid|API_KEY_INVALID/i.test(detail)) return new AiError("ai.err.badKey", { provider });
  if (status === 404 || /decommission|does not exist|not found/i.test(detail)) return new AiError("ai.err.noModel", { provider });
  if (status === 429) return new AiError("ai.err.rateLimit", { provider });
  if (status >= 500) return new AiError("ai.err.serverDown", { provider });
  return new AiError("ai.err.generic", { provider, status, detay: detail.slice(0, 200) });
}

async function send(service: string, path: string, body?: unknown, method = "POST", timeoutSecs = 90) {
  if (!app.online) throw new AiError("ai.err.net");
  try {
    const r = await api.aiRequest({ service, method, path, body, timeoutSecs });
    if (r.limits && Object.keys(r.limits).some((k) => k.startsWith("x-ratelimit-"))) {
      const model = (body as { model?: string } | undefined)?.model;
      if (model) app.aiLimits = { ...app.aiLimits, [`${service}:${model}`]: { limits: r.limits, at: Date.now() } };
    }
    let json: any = null;
    try {
      json = r.body ? JSON.parse(r.body) : null;
    } catch {
      json = null;
    }
    return { status: r.status, json, raw: r.body };
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    if (m === "NO_KEY") throw new AiError("ai.err.noKey", { provider: service === "groq" ? "Groq" : service === "gemini" ? "Gemini" : "ElevenLabs" });
    if (m.startsWith("NET:")) throw new AiError("ai.err.net");
    throw e;
  }
}

/** A one-token request: the cheapest way to make Groq report a model's limits. */
export async function checkLimits(model: string) {
  const r = await send("groq", "chat/completions", { model, messages: [{ role: "user", content: "hi" }], max_tokens: 1 }, "POST", 20);
  if (r.status >= 300 && r.status !== 429) throw new AiError("ai.err.generic", { provider: "Groq", status: r.status, detay: r.json?.error?.message ?? "" });
}

/** "2m59.56s" / "7.66s" / "1h2m" → seconds. */
export function resetSeconds(v = ""): number | null {
  const m = /^(?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)s)?(?:([\d.]+)ms)?$/.exec(v.trim());
  if (!m || !v.trim()) return null;
  return (Number(m[1] ?? 0) * 3600) + (Number(m[2] ?? 0) * 60) + Number(m[3] ?? 0) + Number(m[4] ?? 0) / 1000;
}

/* ---------------------------------------------------------------- providers */

export interface AskOpts {
  system?: string;
  user: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  /** chat history for the assistant, oldest first */
  history?: { role: "user" | "assistant"; text: string }[];
}

async function gemini(o: AskOpts & { json: boolean }) {
  const model = o.model || DEFAULT_MODEL.gemini;
  const build = (noThinking: boolean) => {
    const generationConfig: Record<string, unknown> = { temperature: o.temperature ?? 0.7, maxOutputTokens: o.maxTokens ?? 2048 };
    if (o.json) generationConfig.responseMimeType = "application/json";
    if (noThinking) generationConfig.thinkingConfig = { thinkingBudget: 0 };
    const contents = [
      ...(o.history ?? []).map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.text }] })),
      { role: "user", parts: [{ text: o.user }] },
    ];
    return { systemInstruction: o.system ? { parts: [{ text: o.system }] } : undefined, contents, generationConfig };
  };
  const path = `models/${model}:generateContent`;
  let r = await send("gemini", path, build(true));
  if (r.status === 400) r = await send("gemini", path, build(false));
  if (r.status >= 300) throw httpError("gemini", r.status, r.json?.error?.message || "");
  const cand = r.json?.candidates?.[0];
  const text = (cand?.content?.parts ?? []).map((x: any) => x.text || "").join("").trim();
  if (!text) {
    if (cand?.finishReason === "MAX_TOKENS") throw new AiError("ai.err.maxTokens");
    if (cand?.finishReason === "SAFETY" || cand?.finishReason === "PROHIBITED_CONTENT") throw new AiError("ai.err.safety", { provider: "Gemini" });
    throw new AiError("ai.err.emptyReply", { provider: "Gemini" });
  }
  return text;
}

async function groq(o: AskOpts & { json: boolean }) {
  const model = o.model || DEFAULT_MODEL.groq;
  let user = o.user;
  if (o.json && !/json/i.test(`${o.system || ""} ${user}`)) user += "\n\nReturn the answer only as a JSON object.";
  const body: Record<string, unknown> = {
    model,
    messages: [
      ...(o.system ? [{ role: "system", content: o.system }] : []),
      ...(o.history ?? []).map((m) => ({ role: m.role, content: m.text })),
      { role: "user", content: user },
    ],
    temperature: o.temperature ?? 0.7,
    max_completion_tokens: o.maxTokens ?? 2048,
  };
  if (o.json) body.response_format = { type: "json_object" };
  if (THINKING.test(model)) body.reasoning_format = "hidden";
  let r = await send("groq", "chat/completions", body);
  if (r.status === 400 && body.reasoning_format) {
    delete body.reasoning_format;
    r = await send("groq", "chat/completions", body);
  }
  if (r.status >= 300) throw httpError("groq", r.status, r.json?.error?.message || "");
  const choice = r.json?.choices?.[0];
  let text = stripThinking(choice?.message?.content);
  if (!text) text = stripThinking(choice?.message?.reasoning);
  if (choice?.finish_reason === "length") throw new AiError("ai.err.truncated");
  if (!text) throw new AiError("ai.err.emptyReply", { provider: "Groq" });
  return text;
}

export async function askJson(provider: Provider, o: AskOpts) {
  const text = provider === "groq" ? await groq({ ...o, json: true }) : await gemini({ ...o, json: true });
  return parseJsonLoose(text);
}

export async function askText(provider: Provider, o: AskOpts) {
  return provider === "groq" ? groq({ ...o, json: false }) : gemini({ ...o, json: false });
}

/* ---------------------------------------------------------------- tasks */

export const TASKS: AiTask[] = ["addWord", "story", "practice", "chat"];

export function keyFor(p: Provider) {
  return app.keys.some((k) => k.service === p && k.set);
}
export function keyedProviders(): Provider[] {
  return PROVIDERS.map((p) => p.id).filter(keyFor);
}

/** The chosen provider + model of a task. */
export function taskChoice(task: AiTask): { provider: Provider; model: string } {
  const c = app.prefs.aiTasks?.[task];
  const provider: Provider = c?.provider === "groq" || c?.provider === "gemini" ? c.provider : "gemini";
  return { provider, model: typeof c?.model === "string" ? c.model : "" };
}

/** What will actually run: the chosen provider if it has a key, else one that has. */
export function taskRun(task: AiTask): { provider: Provider; model: string; swapped: boolean } {
  const c = taskChoice(task);
  if (keyFor(c.provider)) return { ...c, swapped: false };
  const other = keyedProviders()[0];
  if (!other) return { ...c, swapped: false };
  return { provider: other, model: "", swapped: true };
}

/** Order to try for a task: the chosen provider first, then the others that have a key. */
export function taskOrder(task: AiTask): Provider[] {
  const first = taskRun(task).provider;
  return [first, ...keyedProviders().filter((p) => p !== first)].filter((p, i, a) => keyFor(p) && a.indexOf(p) === i);
}

/** Runs `fn` with each provider in turn until one answers. */
export async function withFallback<T>(task: AiTask, fn: (p: Provider, model: string | undefined) => Promise<T>): Promise<T> {
  const order = taskOrder(task);
  if (!order.length) throw new AiError("ai.err.noKey", { provider: "Gemini / Groq" });
  const chosen = taskRun(task);
  let last: unknown = null;
  for (const p of order) {
    try {
      return await fn(p, p === chosen.provider ? chosen.model || undefined : undefined);
    } catch (e) {
      last = e;
      if (e instanceof AiError && e.key === "ai.err.net") break;
    }
  }
  throw last;
}

/** Is AI usable right now? "offline" and "nokey" drive the AiGate panels. */
export function aiState(): "ok" | "offline" | "nokey" {
  if (!app.online) return "offline";
  if (!app.hasAiKey) return "nokey";
  return "ok";
}

/* ---------------------------------------------------------------- model lists */

function modelName(id: string) {
  const last = id.includes("/") ? id.split("/").pop()! : id;
  return last
    .replace(/-/g, " ")
    .replace(/\b(gpt|oss|llm)\b/gi, (m) => m.toUpperCase())
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/(\d+)\s*b\b/gi, "$1B");
}

const modelCache = new Map<Provider, { id: string; name: string }[]>();

export async function listModels(p: Provider, force = false): Promise<{ models: { id: string; name: string }[]; live: boolean }> {
  if (!force && modelCache.has(p)) return { models: modelCache.get(p)!, live: true };
  try {
    if (!keyFor(p) || !app.online) throw new Error("x");
    let models: { id: string; name: string }[];
    if (p === "groq") {
      const r = await send("groq", "models", undefined, "GET", 20);
      if (r.status >= 300) throw new Error(String(r.status));
      models = (r.json?.data ?? [])
        .filter((m: any) => m.active !== false)
        .filter((m: any) => !/whisper|tts|guard|safeguard|vision|embed|orpheus|playai/i.test(m.id))
        .map((m: any) => ({ id: m.id, name: modelName(m.id) }))
        .sort((a: any, b: any) => a.name.localeCompare(b.name));
    } else {
      const r = await send("gemini", "models?pageSize=100", undefined, "GET", 20);
      if (r.status >= 300) throw new Error(String(r.status));
      models = (r.json?.models ?? [])
        .filter((m: any) => m.supportedGenerationMethods?.includes("generateContent"))
        .map((m: any) => String(m.name).replace(/^models\//, ""))
        .filter((id: string) => /^gemini/.test(id) && !/embedding|aqa|vision|image|tts|live|audio/i.test(id))
        .map((id: string) => ({ id, name: modelName(id) }))
        .sort((a: any, b: any) => b.id.localeCompare(a.id));
    }
    if (!models.length) throw new Error("empty");
    modelCache.set(p, models);
    return { models, live: true };
  } catch {
    return { models: FALLBACK_MODELS[p], live: false };
  }
}

const QUALITY: [RegExp, number, number, string][] = [
  [/gpt-oss-120b/i, 5, 3, "ai.note.strongest"],
  [/gpt-oss-20b/i, 3, 5, "ai.note.fast"],
  [/qwen3\.?6-27b|qwen3-32b/i, 4, 4, "ai.note.strongFast"],
  [/gemini-3\.7/i, 5, 3, "ai.note.mostCapable"],
  [/gemini-3\.6/i, 4, 4, "ai.note.balanced"],
  [/gemini-3\.5.*lite|flash-lite/i, 2, 5, "ai.note.fastest"],
  [/gemini-3\.5/i, 3, 4, "ai.note.base"],
  [/70b|72b|405b/i, 5, 2, "ai.note.big"],
  [/3[02]b|27b/i, 4, 4, ""],
  [/[89]b|7b|mini|small/i, 2, 5, "ai.note.light"],
];
export function modelQuality(id = "") {
  for (const [re, power, speed, note] of QUALITY) if (re.test(id)) return { power, speed, note };
  return { power: 3, speed: 3, note: "" };
}

/** A cheap call that proves a key works (used by the Test buttons). */
export async function testKey(service: "gemini" | "groq" | "elevenlabs", key?: string) {
  const path = service === "gemini" ? "models?pageSize=1" : service === "groq" ? "models" : "user";
  if (!app.online) throw new AiError("ai.err.net");
  let r;
  try {
    r = await api.aiRequest({ service, method: "GET", path, key, timeoutSecs: 15 });
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    if (m === "NO_KEY") throw new AiError("ai.err.noKey", { provider: service });
    if (m.startsWith("NET:")) throw new AiError("ai.err.net");
    throw e;
  }
  if (r.status >= 300) {
    let detail = "";
    try {
      detail = JSON.parse(r.body)?.error?.message || JSON.parse(r.body)?.detail?.message || "";
    } catch {
      /* empty */
    }
    if (service === "elevenlabs") {
      // a restricted key may not read /user but can still speak: 401 alone means bad
      if (r.status === 401 && !/missing_permissions/i.test(r.body)) throw new AiError("ai.err.badKey", { provider: "ElevenLabs" });
      return;
    }
    throw httpError(service, r.status, detail);
  }
}
