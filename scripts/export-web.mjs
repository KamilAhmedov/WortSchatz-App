/**
 * Makes the web version a project of its own (for Vercel and the public GitHub repository).
 *   node scripts/export-web.mjs <folder>
 * Only the files on the lists below are copied, and the result is searched for keys and private data.
 * The folder must be new, or one that this script made before.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const from = resolve(dirname(fileURLToPath(import.meta.url)), ".."), to = process.argv[2] && resolve(process.argv[2]);
if (!to) throw new Error("usage: node scripts/export-web.mjs <folder>");
const MARK = ".wortschatz-export";
if (existsSync(to) && readdirSync(to).length && !existsSync(join(to, MARK))) throw new Error(to + " is not empty and was not made by this script");
mkdirSync(to, { recursive: true });

const OURS = ["src", "web", "supabase", "vite.config.ts", "vitest.config.ts", "vercel.json", "tsconfig.json", "svelte.config.js", "package.json", ".gitignore", ".env.example", "docs", ...readdirSync(join(from, "web/repo")).filter((f) => f.endsWith(".md"))];
for (const f of OURS) rmSync(join(to, f), { recursive: true, force: true });

const read = (f) => readFileSync(join(from, f), "utf8");
const write = (f, s) => { mkdirSync(dirname(join(to, f)), { recursive: true }); writeFileSync(join(to, f), s); };
const swap = (s, a, b) => { if (!s.includes(a)) throw new Error("not found: " + a); return s.replaceAll(a, b); };
const copy = (f, skip = []) => cpSync(join(from, f), join(to, f), { recursive: true, filter: (x) => !skip.includes(relative(from, x.replace(/^\\\\\?\\/, "")).replaceAll("\\", "/")) && !/node_modules|\.vite|\.test\.ts$/.test(x) });

copy("src", ["src/setup", "src/main.ts"]);
for (const f of ["index.html", "main.ts", "sw.js", "public", "dev", "test"]) copy("web/" + f);
// the front page of the repository: README in four languages and its pictures
cpSync(join(from, "web/repo"), to, { recursive: true });
copy("tsconfig.json");
copy("svelte.config.js");
write("web/test/server.ts", swap(read("web/test/server.ts"), '"../supabase/migrations/"', '"../../supabase/migrations/"'));
write("vite.config.ts", swap(swap(read("vite.web.config.ts"), "./dist-web", "./dist"), "./web/package.json", "./package.json").replace("`npm run web`", "`npm run dev`"));
write("vercel.json", read("web/vercel.json"));

const init = read("web/supabase/migrations/0001_init.sql"), sync = read("web/supabase/migrations/0002_sync.sql");
write("supabase/migrations/0001_init.sql", init);
write("supabase/migrations/0002_sync.sql", sync);
write("supabase/setup.sql", `-- WortSchatz - the whole database in one file
-- Supabase > SQL Editor > paste everything > Run. Once is enough.
-- For a new project and for an update from version 1 alike; running it again does no harm.
-- (It is migrations/0001_init.sql and migrations/0002_sync.sql, one after the other.)

${init}
${sync}`);

const p = JSON.parse(read("package.json")), web = JSON.parse(read("web/package.json"));
// exactly the versions this was tested with
const take = (names) => Object.fromEntries(names.map((n) => [n, JSON.parse(read(`node_modules/${n}/package.json`)).version]));
write("package.json", JSON.stringify({
  ...web,
  description: "Self-hosted German vocabulary trainer: spaced repetition, AI help, works offline, keeps phone and computer in step.",
  license: "MIT",
  engines: { node: ">=22" },
  scripts: { dev: "vite", build: "vite build", preview: "vite preview", check: "svelte-check --tsconfig ./tsconfig.json --threshold error" },
  dependencies: take(Object.keys(p.dependencies)),
  devDependencies: take(["@electric-sql/pglite", "@sveltejs/vite-plugin-svelte", "@tsconfig/svelte", "svelte", "svelte-check", "typescript", "vite"]),
}, null, 2) + "\n");
write(".gitignore", ["node_modules", "dist", ".vite", ".vercel", ".env", ".env.*", "!.env.example", "*.local", "*.log", "*.csv", "*.xlsx", ".DS_Store", ".idea", ".vscode", MARK, ""].join("\n"));
write(".env.example", `# Copy this file to ".env" and fill in the two values of your own Supabase project.
# Without a .env file "npm run dev" starts with a sample database, so you can look around first.

# Supabase > Project Settings > Data API > Project URL
VITE_SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co

# Supabase > Project Settings > API Keys > "publishable" key (or the older "anon" key).
# NEVER the "secret" / "service_role" key: it opens all data to everybody. The build refuses it.
VITE_SUPABASE_ANON_KEY=sb_publishable_YOUR_KEY_HERE

# AI keys (Gemini, Groq, ElevenLabs) do not belong here. Everyone enters their own in the settings;
# they stay in that browser.
`);
write(MARK, "made by scripts/export-web.mjs\n");

/* ---- nothing private may be in it ---- */
const bad = [
  [/eyJ[\w-]{30,}/, "JWT key"], [/sb_(secret|publishable)_(?!YOUR)[A-Za-z0-9]{10,}/, "Supabase key"], [/gsk_[A-Za-z0-9]{20,}/, "Groq key"], [/AIza[\w-]{30,}/, "Google key"],
  [/https:\/\/[a-z]{15,}\.supabase\.co/, "a real Supabase address"], [/[\w.+-]+@(gmail|hotmail|outlook|yahoo|icloud)\.\w+/i, "e-mail address"], [/[A-Z]:[\\/]+Users(?![\\/]+Demo)/i, "path of this computer"],
];
let n = 0, found = 0;
const look = (d) => {
  for (const f of readdirSync(d)) {
    const x = join(d, f);
    if (f === "node_modules" || f === "dist" || f === ".git" || f === ".vercel") continue;
    if (statSync(x).isDirectory()) { look(x); continue; }
    if (/^\.env(?!\.example)|\.local$|\.csv$|\.xlsx$|\.db$/.test(f)) { if (f !== ".env") { found++; console.log("PRIVATE FILE", x); } continue; }
    if (/\.(png|ico|jpg)$/.test(f)) continue;
    n++;
    const s = readFileSync(x, "utf8");
    for (const [re, what] of bad) { const m = s.match(re); if (m) { found++; console.log(`FOUND ${what} in ${relative(to, x)}: ${m[0].slice(0, 16)}...`); } }
  }
};
look(to);
console.log(found ? `${found} problem(s): do not publish` : `clean: ${n} text files checked`);
process.exit(found ? 1 : 0);
