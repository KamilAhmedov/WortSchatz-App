/**
 * Interface language. All four dictionaries are tiny, so they ship together and
 * switching is instant. `t()` reads the reactive language, so any template that
 * calls it re-renders when the language changes.
 */
import tr, { type Key } from "./tr";
import en from "./en";
import de from "./de";
import az from "./az";
import ru from "./ru";
import { platform } from "../platform";

export type Lang = "tr" | "en" | "de" | "az" | "ru";
export type { Key };

const DICTS = { tr, en, de, az, ru } as const;

export const LANGS: { id: Lang; name: string; flag: string }[] = [
  { id: "tr", name: "Türkçe", flag: "TR" },
  { id: "az", name: "Azərbaycanca", flag: "AZ" },
  { id: "de", name: "Deutsch", flag: "DE" },
  { id: "en", name: "English", flag: "EN" },
  { id: "ru", name: "Русский", flag: "RU" },
];

const LOCALES: Record<Lang, string> = { tr: "tr-TR", en: "en-GB", de: "de-DE", az: "az-Latn-AZ", ru: "ru-RU" };

/** First start: the Windows display language (WebView2 reports it), English otherwise. */
export function detectLang(): Lang {
  const list = typeof navigator !== "undefined" ? [...(navigator.languages || []), navigator.language] : [];
  for (const l of list) {
    const p = String(l || "").toLowerCase().slice(0, 2);
    if (p === "tr" || p === "de" || p === "az" || p === "en" || p === "ru") return p;
  }
  return "en";
}

const state = $state({ lang: detectLang() as Lang });

export const i18n = {
  get lang() {
    return state.lang;
  },
  set lang(l: Lang) {
    if (DICTS[l]) {
      state.lang = l;
      document.documentElement.lang = l;
    }
  },
  get locale() {
    return LOCALES[state.lang];
  },
};

export function t(key: Key | string, vars?: Record<string, string | number | null | undefined>): string {
  const d = DICTS[state.lang] as Record<string, string>;
  let s = platform.text[state.lang]?.[key] ?? d[key] ?? (tr as Record<string, string>)[key] ?? key;
  if (vars) {
    // "{n|слово|слова|слов}": the noun form that goes with the number (languages that need it)
    s = s.replace(/\{(\w+)\|([^{}]*)\}/g, (m, k: string, forms: string) => {
      // "2,015" and "2 015" (written for the reader) are numbers too
      const n = typeof vars[k] === "string" && /\d/.test(vars[k]) ? Number(vars[k].replace(/\D/g, "")) : Number(vars[k]);
      if (!Number.isFinite(n)) return m;
      const f = forms.split("|");
      const cat = new Intl.PluralRules(LOCALES[state.lang]).select(n);
      return (cat === "one" ? f[0] : cat === "few" ? f[1] : f[2]) ?? f[f.length - 1];
    });
    for (const k in vars) s = s.split(`{${k}}`).join(String(vars[k] ?? ""));
  }
  return s;
}

/** Category names are stored in Turkish (as in the web app) and shown translated. */
export function catName(c: string) {
  const k = `cat.${c}`;
  const d = DICTS[state.lang] as Record<string, string>;
  return d[k] ?? c;
}

// Chromium (and so WebView2) ships no Azerbaijani month or weekday names: "2026 M12 18".
// Azerbaijani dates are therefore put together here.
const AZ_M = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avqust", "sentyabr", "oktyabr", "noyabr", "dekabr"];
const AZ_MS = ["yan", "fev", "mar", "apr", "may", "iyn", "iyl", "avq", "sen", "okt", "noy", "dek"];
const AZ_W = ["bazar", "bazar ertəsi", "çərşənbə axşamı", "çərşənbə", "cümə axşamı", "cümə", "şənbə"];
const AZ_WS = ["B.", "B.e.", "Ç.a.", "Ç.", "C.a.", "C.", "Ş."];
const AZ_WN = ["B", "Be", "Ça", "Ç", "Ca", "C", "Ş"];

/** toLocaleDateString in the app's language (with Azerbaijani names filled in by hand). */
export function localDate(d: Date, o: Intl.DateTimeFormatOptions): string {
  if (state.lang !== "az") return o.hour || o.minute ? d.toLocaleString(LOCALES[state.lang], o) : d.toLocaleDateString(LOCALES[state.lang], o);
  const parts: string[] = [];
  if (o.day) parts.push(String(d.getDate()));
  if (o.month) parts.push(o.month === "long" ? AZ_M[d.getMonth()] : o.month === "short" || o.month === "narrow" ? AZ_MS[d.getMonth()] : String(d.getMonth() + 1).padStart(2, "0"));
  if (o.year) parts.push(String(d.getFullYear()));
  let out = parts.join(" ");
  if (o.weekday) {
    const w = (o.weekday === "long" ? AZ_W : o.weekday === "narrow" ? AZ_WN : AZ_WS)[d.getDay()];
    out = out ? `${w[0].toLocaleUpperCase("az")}${w.slice(1)}, ${out}` : w;
  }
  if (o.hour || o.minute) out += `${out ? ", " : ""}${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return out;
}

export function fmtDate(iso: string | number | Date | null | undefined, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  return localDate(d, opts);
}

export function fmtDateTime(iso: string | number | Date | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  return localDate(d, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function fmtNum(n: number) {
  return n.toLocaleString(LOCALES[state.lang]);
}

/** "today", "tomorrow", "in 3 days", "2 days overdue" for a next-review date. */
export function relDay(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(d) - start(new Date())) / 86_400_000);
  if (diff < 0) return t("time.overdue", { n: -diff });
  if (diff === 0) return d.getTime() <= Date.now() ? t("time.now") : t("time.today");
  if (diff === 1) return t("time.tomorrow");
  return t("time.inDays", { n: diff });
}

/** Short weekday names Monday-first (1 = Monday … 7 = Sunday, as the reminder settings use). */
export function weekdayNames(style: "short" | "narrow" = "short") {
  const base = new Date(2024, 0, 1); // a Monday
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    return localDate(d, { weekday: style });
  });
}
