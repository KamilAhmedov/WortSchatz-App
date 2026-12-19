/**
 * Browser preview only (npm run dev without Tauri): answers the Rust commands from
 * memory with a small sample vocabulary. Never part of the desktop build's logic.
 */
import type { DailyStat, Highscore, Story, Word } from "./types";

const day = 86_400_000;
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * day).toISOString();
const localDay = (offset: number) => {
  const d = new Date(Date.now() + offset * day);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const SAMPLE: [string, string, string, string, string, string][] = [
  ["das", "Haus", "ev", "Plural: die Häuser", "Ev/Eşyalar", "Das Haus ist sehr alt."],
  ["der", "Tisch", "masa", "Plural: die Tische", "Ev/Eşyalar", "Der Tisch steht in der Küche."],
  ["die", "Lampe", "lamba", "Plural: die Lampen", "Ev/Eşyalar", "Die Lampe ist kaputt."],
  ["none", "gehen", "gitmek, yürümek", "Partizip II: gegangen (sein) · Präteritum: ging", "Fiiller", "Wir gehen heute ins Kino."],
  ["none", "warten", "beklemek", "Partizip II: gewartet (haben) · warten auf + Akk.", "Fiiller", "Ich warte auf den Bus."],
  ["none", "helfen", "yardım etmek", "Partizip II: geholfen (haben) · helfen + Dativ", "Fiiller", "Kannst du mir helfen?"],
  ["der", "Bahnhof", "tren istasyonu", "Plural: die Bahnhöfe", "Seyahat", "Der Bahnhof ist nicht weit."],
  ["die", "Fahrkarte", "bilet", "Plural: die Fahrkarten", "Seyahat", "Ich brauche eine Fahrkarte nach Berlin."],
  ["das", "Flugzeug", "uçak", "Plural: die Flugzeuge", "Seyahat", "Das Flugzeug landet um acht."],
  ["der", "Apfel", "elma", "Plural: die Äpfel", "Yiyecek/İçecek", "Der Apfel ist süß."],
  ["das", "Brot", "ekmek", "Plural: die Brote", "Yiyecek/İçecek", "Ich kaufe frisches Brot."],
  ["die", "Milch", "süt", "Plural: -", "Yiyecek/İçecek", "Die Milch ist kalt."],
  ["none", "schnell", "hızlı", "schnell → schneller → am schnellsten", "Sıfatlar", "Das Auto fährt schnell."],
  ["none", "gut", "iyi", "gut → besser → am besten", "Sıfatlar", "Das Essen schmeckt gut."],
  ["der", "Arzt", "doktor", "Plural: die Ärzte", "Meslekler", "Der Arzt hilft dem Patienten."],
  ["die", "Lehrerin", "öğretmen (kadın)", "Plural: die Lehrerinnen", "Meslekler", "Die Lehrerin erklärt die Regel."],
  ["die", "Mutter", "anne", "Plural: die Mütter", "Aile/İnsanlar", "Meine Mutter kocht gern."],
  ["der", "Bruder", "erkek kardeş", "Plural: die Brüder", "Aile/İnsanlar", "Mein Bruder wohnt in Köln."],
  ["der", "Kopf", "baş, kafa", "Plural: die Köpfe", "Vücut/Sağlık", "Mir tut der Kopf weh."],
  ["die", "Hand", "el", "Plural: die Hände", "Vücut/Sağlık", "Gib mir deine Hand."],
  ["die", "Woche", "hafta", "Plural: die Wochen", "Zaman/Mekan", "Nächste Woche habe ich Urlaub."],
  ["der", "Morgen", "sabah", "Plural: die Morgen", "Zaman/Mekan", "Am Morgen trinke ich Kaffee."],
  ["das", "Fenster", "pencere", "Plural: die Fenster", "Ev/Eşyalar", "Mach bitte das Fenster zu."],
  ["die", "Tür", "kapı", "Plural: die Türen", "Ev/Eşyalar", "Die Tür ist offen."],
  ["none", "verstehen", "anlamak", "Partizip II: verstanden (haben)", "Fiiller", "Ich verstehe die Frage nicht."],
  ["none", "anrufen", "telefon etmek", "Partizip II: angerufen (haben) · trennbar", "Fiiller", "Ich rufe dich morgen an."],
  ["das", "Wetter", "hava (durumu)", "Plural: -", "Genel", "Das Wetter ist heute schön."],
  ["die", "Stadt", "şehir", "Plural: die Städte", "Seyahat", "Die Stadt hat viele Parks."],
  ["der", "Schlüssel", "anahtar", "Plural: die Schlüssel", "Ev/Eşyalar", "Wo ist mein Schlüssel?"],
  ["die", "Gesundheit", "sağlık", "Plural: -", "Vücut/Sağlık", "Gesundheit ist wichtig."],
];

// meanings in the preview's language, so screenshots of every language look right
const EN = ["house","table","lamp","to go, to walk","to wait","to help","train station","ticket","airplane","apple","bread","milk","fast","good","doctor","teacher (female)","mother","brother","head","hand","week","morning","window","door","to understand","to call (phone)","weather","city","key","health"];
const AZ = ["ev","masa","lampa","getmək, yerimək","gözləmək","kömək etmək","qatar stansiyası","bilet","təyyarə","alma","çörək","süd","sürətli","yaxşı","həkim","müəllimə","ana","qardaş","baş","əl","həftə","səhər","pəncərə","qapı","başa düşmək","zəng etmək","hava","şəhər","açar","sağlamlıq"];
const demoLang = (() => {
  try {
    const l = JSON.parse(localStorage.getItem("ws-demo-prefs") || "{}").lang ?? navigator.language;
    return String(l).slice(0, 2);
  } catch {
    return "tr";
  }
})();
const meaning = (tr: string, i: number) => (demoLang === "tr" ? tr : demoLang === "az" ? AZ[i] : EN[i]);

let words: Word[] = SAMPLE.map(([article, word, tr, grammarInfo, cat, sentence], i) => {
  const translation = meaning(tr, i);
  const rep = i % 6;
  const interval = [0, 1, 3, 6, 14, 32][rep];
  return {
    id: `demo-${i}`,
    word,
    article: article as Word["article"],
    translation,
    sentence,
    grammarInfo,
    category: [cat],
    repetition: rep,
    interval: Math.max(1, interval),
    easeFactor: 2.5,
    nextReview: iso(i % 3 === 0 ? -1 : (i % 5) - 1),
    difficultyLevel: i % 7 === 0 ? 40 : 0,
    mistakes: i % 7 === 0 ? 3 : i % 4 === 0 ? 1 : 0,
    reviews: rep * 2,
    lapses: i % 7 === 0 ? 1 : 0,
    lastReview: rep ? iso(-interval) : null,
    createdAt: iso(-40 + i),
    updatedAt: iso(-1),
  };
});

const daily: DailyStat[] = Array.from({ length: 34 }, (_, i) => ({
  date: localDay(i - 33),
  reviewCount: i % 6 === 0 ? 0 : (i * 7) % 23,
  practiceCount: i % 5 === 0 ? 0 : (i * 5) % 17,
  newWords: i % 4,
})).filter((d) => d.reviewCount + d.practiceCount > 0 || d.date === localDay(0));

const scores: Highscore[] = [
  { mode: "classic", bestScore: 230, bestCombo: 14 },
  { mode: "time_attack", bestScore: 22, bestCombo: 11 },
  { mode: "quiz", bestScore: 120, bestCombo: 8 },
];
const stories: Story[] = [];
let prefs: Record<string, unknown> = JSON.parse(localStorage.getItem("ws-demo-prefs") || "{}");
// an empty start (no words, no history), to check every screen as a new user sees it
if (localStorage.getItem("ws-demo-empty")) {
  words = [];
  daily.length = 0;
  scores.length = 0;
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

export async function demoCall<T>(cmd: string, a: Record<string, any>): Promise<T> {
  await new Promise((r) => setTimeout(r, 30));
  const out = ((): unknown => {
    switch (cmd) {
      case "app_info":
        return {
          version: "1.0.6", dataDir: "C:\\Users\\Demo\\Documents\\WortSchatz",
          dbFile: "C:\\Users\\Demo\\Documents\\WortSchatz\\wortschatz.db", dbSize: 182_272,
          prefsFile: "C:\\Users\\Demo\\Documents\\WortSchatz\\ayarlar.json",
          keysFile: "C:\\Users\\Demo\\Documents\\WortSchatz\\anahtarlar.dat",
          backupsDir: "C:\\Users\\Demo\\Documents\\WortSchatz\\Yedekler",
          webviewDir: "C:\\Users\\Demo\\AppData\\Local\\com.wortschatz.desktop",
          exe: "C:\\Users\\Demo\\AppData\\Local\\Programs\\WortSchatz\\wortschatz.exe",
          installed: true, words: words.length, days: daily.length, stories: stories.length,
        };
      case "prefs_read": return prefs;
      case "prefs_write":
        prefs = { ...prefs, ...a.patch };
        localStorage.setItem("ws-demo-prefs", JSON.stringify(prefs));
        return prefs;
      case "startup_link": return null;
      case "words_all": return words;
      case "word_add": {
        const w: Word = {
          id: "demo-" + Math.random().toString(36).slice(2), word: a.input.word, article: a.input.article || "none",
          translation: a.input.translation || "", sentence: a.input.sentence || "", grammarInfo: a.input.grammarInfo || "",
          category: a.input.category?.length ? a.input.category : ["Genel"], repetition: 0, interval: 1, easeFactor: 2.5,
          nextReview: new Date().toISOString(), difficultyLevel: 0, mistakes: 0, reviews: 0, lapses: 0, lastReview: null,
          createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        };
        words = [w, ...words];
        return w;
      }
      case "word_update": case "word_review": {
        const i = words.findIndex((w) => w.id === a.id);
        const extra = cmd === "word_review"
          ? { reviews: words[i].reviews + 1, lapses: words[i].lapses + (a.failed ? 1 : 0), lastReview: new Date().toISOString(), mistakes: words[i].mistakes + (a.failed ? 1 : 0) }
          : {};
        words[i] = { ...words[i], ...a.patch, ...extra, updatedAt: new Date().toISOString() };
        if (cmd === "word_review") bump(1, 0);
        return words[i];
      }
      case "word_review_undo": {
        const i = words.findIndex((w) => w.id === a.id);
        words[i] = { ...words[i], ...a.before, lastReview: a.before.lastReview ?? null, updatedAt: new Date().toISOString() };
        const d = daily.find((x) => x.date === a.day);
        if (d) d.reviewCount = Math.max(0, d.reviewCount - 1);
        return words[i];
      }
      case "words_update":
        words = words.map((w) => (a.ids.includes(w.id) ? { ...w, ...a.patch } : w));
        return words.filter((w) => a.ids.includes(w.id));
      case "words_delete": {
        const n = words.length;
        words = words.filter((w) => !a.ids.includes(w.id));
        return n - words.length;
      }
      case "word_bump_mistakes": {
        const w = words.find((x) => x.id === a.id)!;
        w.mistakes = Math.max(0, w.mistakes + a.delta);
        return w.mistakes;
      }
      case "stats_daily": return daily;
      case "stats_bump": bump(a.review, a.practice); return null;
      case "highscores": return scores;
      case "highscore_save": {
        const h = scores.find((s) => s.mode === a.mode);
        if (!h) { scores.push({ mode: a.mode, bestScore: a.score, bestCombo: a.combo }); return true; }
        const better = a.score > h.bestScore;
        h.bestScore = Math.max(h.bestScore, a.score);
        h.bestCombo = Math.max(h.bestCombo, a.combo);
        return better;
      }
      case "stories_list": return stories;
      case "story_save": { const s = { id: Date.now(), createdAt: new Date().toISOString(), data: a.data }; stories.unshift(s); return s; }
      case "story_delete": return null;
      case "ai_keys": return [
        { service: "gemini", set: true, masked: "AIza…3fQk" },
        { service: "groq", set: false, masked: "" },
        { service: "elevenlabs", set: false, masked: "" },
      ];
      case "ai_key_set": return [];
      case "ai_key_reveal": return "";
      case "ai_request": {
        // the preview has no network: only the assistant gets a scripted answer, to show its tools and cards
        const body = (a.req?.body ?? {}) as { systemInstruction?: { parts: { text: string }[] }; contents?: { parts: { text: string }[] }[] };
        const sys = body.systemInstruction?.parts?.[0]?.text ?? "";
        if (!sys.includes("LOOKING THINGS UP")) throw "NET:demo";
        const last = body.contents?.at(-1)?.parts?.[0]?.text ?? "";
        const reply = !last.startsWith("APP DATA")
          ? "<<<LIST: status=hard; sort=mistakes; limit=5>>>"
          : ({
              tr: "En çok zorlandığın kelimelere baktım. Haus için gramer notunu tamamladım ve bunlarla kısa bir test hazırladım.",
              az: "Ən çox çətinlik çəkdiyin sözlərə baxdım. Haus üçün qrammatika qeydini tamamladım və onlarla qısa bir test hazırladım.",
              de: "Ich habe mir die Wörter angesehen, die dir am schwersten fallen. Bei Haus habe ich die Grammatiknotiz ergänzt und daraus ein kurzes Quiz gemacht.",
            }[demoLang] ?? "I looked at the words you struggle with most. I completed the grammar note for Haus and put together a short quiz with them.") + "\n" +
            "<<<EDIT_WORD\nword: das Haus\ngrammar: Plural: die Häuser · nach Hause / zu Hause\n>>>\n" +
            "<<<OPEN\ntarget: practice\nmode: quiz\nwords: Haus, Fahrkarte, Arzt, Morgen\n>>>";
        return { status: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: reply }] } }] }) };
      }
      case "net_online": return navigator.onLine;
      case "backups_list": return [
        { name: "wortschatz-otomatik-2026-12-18_09-12-03.db", path: "x", size: 180_224, kind: "auto", created: iso(0) },
        { name: "wortschatz-elle-2026-12-10_21-40-11.db", path: "y", size: 176_128, kind: "manual", created: iso(-8) },
      ];
      case "reminders_get": return {
        installed: true,
        settings: prefs.reminders ?? {
          enabled: false, onLogin: true, times: ["19:00"], days: [1, 2, 3, 4, 5, 6, 7], minDue: 1, skipIfDoneToday: true,
          streakGuard: true, streakTime: "21:30", sound: true, quietHours: true, quietStart: "23:00", quietEnd: "07:00", style: "detailed",
        },
      };
      case "reminders_set": prefs.reminders = a.settings; return { installed: true, settings: a.settings };
      // import: a daily_stats file from three accounts
      case "pick_open": return "C:\\demo\\daily_stats_rows.csv";
      case "import_preview": {
        const mine = !a.owner || a.owner === "a1b2c3d4-me";
        const days = Array.from({ length: mine ? 251 : 4 }, (_, i) => {
          const d = new Date(Date.now() - (250 - i) * 86_400_000).toISOString().slice(0, 10);
          return { date: d, reviewCount: (i * 37) % 70, practiceCount: (i * 13) % 25, exists: i > 240 };
        });
        return { format: "stats", fileName: "daily_stats_rows.csv", columns: [], hasProgress: false, rows: [], skippedEmpty: 0, duplicatesInFile: 0,
          existing: days.filter((d) => d.exists).length, owners: [{ id: "a1b2c3d4-me", count: 251 }, { id: "e5f6a7b8-x", count: 4 }, { id: "c9d0e1f2-y", count: 1 }],
          owner: mine ? "a1b2c3d4-me" : a.owner, days };
      }
      case "import_stats": return { added: a.days.filter((d: { exists: boolean }) => !d.exists).length, updated: a.days.filter((d: { exists: boolean }) => d.exists).length, skipped: 0 };
      default: return null;
    }
  })();
  return clone(out) as T;
}

function bump(review: number, practice: number) {
  const today = localDay(0);
  let d = daily.find((x) => x.date === today);
  if (!d) { d = { date: today, reviewCount: 0, practiceCount: 0, newWords: 0 }; daily.push(d); }
  d.reviewCount = Math.max(0, d.reviewCount + review);
  d.practiceCount = Math.max(0, d.practiceCount + practice);
}
