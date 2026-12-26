export type Article = "der" | "die" | "das" | "none";

export interface Word {
  id: string;
  word: string;
  article: Article;
  translation: string;
  sentence: string;
  grammarInfo: string;
  category: string[];
  repetition: number;
  interval: number;
  easeFactor: number;
  nextReview: string;
  difficultyLevel: number;
  mistakes: number;
  reviews: number;
  /** failed reviews; the difficulty is lapses / reviews */
  lapses: number;
  lastReview: string | null;
  createdAt: string;
  updatedAt: string;
}

export type WordInput = Partial<Omit<Word, "id" | "updatedAt">>;

export interface DailyStat {
  date: string;
  reviewCount: number;
  practiceCount: number;
  newWords: number;
}

export interface Highscore {
  mode: string;
  bestScore: number;
  bestCombo: number;
}

export interface Story {
  id: number;
  createdAt: string;
  data: StoryData;
}

export interface StoryData {
  title: string;
  story: string;
  translation: string;
  usedWords: string[];
  glossary?: { word: string; meaning: string }[];
  level: string;
  genre: string;
  targetWords: string[];
  lang: string;
}

export interface AppInfo {
  version: string;
  dataDir: string;
  dbFile: string;
  dbSize: number;
  prefsFile: string;
  keysFile: string;
  backupsDir: string;
  webviewDir: string;
  exe: string;
  installed: boolean;
  words: number;
  days: number;
  stories: number;
}

export interface KeyState {
  service: "gemini" | "groq" | "elevenlabs";
  set: boolean;
  masked: string;
}

export interface BackupInfo {
  name: string;
  path: string;
  size: number;
  kind: "auto" | "manual" | "safety";
  /** why an automatic backup is kept: "daily" | "weekly" | "monthly" */
  tier: "" | "daily" | "weekly" | "monthly";
  created: string;
}

export interface ImportRow {
  word: string;
  article: Article;
  translation: string;
  sentence: string;
  grammarInfo: string;
  category: string[];
  repetition?: number | null;
  interval?: number | null;
  easeFactor?: number | null;
  nextReview?: string | null;
  difficultyLevel?: number | null;
  mistakes?: number | null;
  reviews?: number | null;
  lapses?: number | null;
  lastReview?: string | null;
  createdAt?: string | null;
  exists: boolean;
  owner?: string;
}

export interface StatDay {
  date: string;
  reviewCount: number;
  practiceCount: number;
  exists: boolean;
}

export interface ImportPreview {
  format: "excel" | "supabase" | "csv" | "stats";
  fileName: string;
  columns: string[];
  hasProgress: boolean;
  rows: ImportRow[];
  skippedEmpty: number;
  duplicatesInFile: number;
  existing: number;
  /** accounts in a Supabase file, most words first (empty when only one) */
  owners: { id: string; count: number }[];
  owner: string | null;
  /** a Supabase daily_stats file: one entry per day (rows is empty) */
  days: StatDay[];
}

export interface ImportResult {
  added: number;
  updated: number;
  skipped: number;
}

export interface Reminders {
  enabled: boolean;
  onLogin: boolean;
  times: string[];
  days: number[];
  minDue: number;
  skipIfDoneToday: boolean;
  streakGuard: boolean;
  streakTime: string;
  sound: boolean;
  quietHours: boolean;
  quietStart: string;
  quietEnd: string;
  style: "detailed" | "short";
}

export interface ReminderState {
  settings: Reminders;
  installed: boolean;
}

export type Provider = "gemini" | "groq";
export type AiTask = "addWord" | "story" | "practice" | "chat";

export interface Prefs {
  lang?: "tr" | "en" | "de" | "az" | "ru";
  theme?: "dark" | "light" | "system";
  meaningLang?: string;
  /** CEFR level of the example sentences AI writes for new words. */
  sentenceLevel?: string;
  /** Review intervals: the first three steps in days and the longest interval. */
  srs?: { steps: [number, number, number]; max: number };
  sidebarCollapsed?: boolean;
  reducedMotion?: boolean;
  fontScale?: number;
  autoBackup?: boolean;
  backupKeep?: number;
  dailyGoal?: number;
  reviewFront?: "german" | "meaning";
  autoSpeak?: boolean;
  voice?: "auto" | "elevenlabs" | "system";
  systemVoice?: string;
  speechRate?: number;
  aiTasks?: Partial<Record<AiTask, { provider: Provider; model: string }>>;
  listDensity?: "compact" | "comfortable";
  queueProgress?: "bar" | "percent";
  newPerDay?: number;
  practiceDefaults?: { count: number; strategy: string; level: string };
  welcomeDone?: boolean;
  /** guided tour progress (kept across updates) */
  tour?: import("./tour/engine").TourState;
  [k: string]: unknown;
}
