/**
 * The web version. `npm run web` without a .env file starts it with a sample database inside this
 * process (nothing leaves the computer); with VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY it uses that project.
 */
import { defineConfig, loadEnv, type Plugin } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const version: string = JSON.parse(readFileSync(at("./web/package.json"), "utf8")).version;

function secret(k: string) {
  if (k.startsWith("sb_secret_")) return true;
  try { return JSON.parse(Buffer.from(k.split(".")[1], "base64url").toString()).role === "service_role"; } catch { return false; }
}

/** The security policy names exactly the servers this build talks to. */
const policy = (url: string): Plugin => ({
  name: "ws-policy",
  apply: "build",
  transformIndexHtml: () => [{
    tag: "meta",
    injectTo: "head-prepend",
    attrs: {
      "http-equiv": "Content-Security-Policy",
      content: [
        "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "media-src blob: data:", "font-src 'self'",
        `connect-src 'self' ${url} https://generativelanguage.googleapis.com https://api.groq.com https://api.elevenlabs.io`,
        "object-src 'none'", "base-uri 'none'", "form-action 'self'",
      ].join("; "),
    },
  }],
});

/** The service worker with the list of this build's files: all of them are kept for use without internet. */
const worker = (): Plugin => ({
  name: "ws-worker",
  apply: "build",
  generateBundle(_o, bundle) {
    const walk = (d: string, base = ""): string[] => readdirSync(d).flatMap((f) => (statSync(d + "/" + f).isDirectory() ? walk(d + "/" + f, base + f + "/") : [base + f]));
    const pub = walk(at("./web/public")), files = [...Object.keys(bundle).filter((f) => f !== "index.html"), ...pub].map((f) => "/" + f).concat("/");
    const h = createHash("sha256");
    for (const f of Object.keys(bundle).sort()) { const b = bundle[f]; h.update(f).update(b.type === "chunk" ? b.code : b.source); }
    for (const f of pub) h.update(readFileSync(at("./web/public/" + f)));
    const src = readFileSync(at("./web/sw.js"), "utf8").replace("__CACHE__", "ws-" + h.digest("hex").slice(0, 12)).replace("__FILES__", JSON.stringify([...new Set(files)]));
    this.emitFile({ type: "asset", fileName: "sw.js", source: src });
  },
});

const fake = (): Plugin => ({
  name: "ws-fake-supabase",
  async configureServer(server) {
    const { fakeSupabase } = await import("./web/dev/fake");
    server.middlewares.use(await fakeSupabase());
  },
});

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, at("."), "VITE_");
  const url = (env.VITE_SUPABASE_URL ?? "").trim().replace(/\/+$/, ""), key = (env.VITE_SUPABASE_ANON_KEY ?? "").trim();
  if (secret(key)) throw new Error("VITE_SUPABASE_ANON_KEY holds the SECRET key. Everyone who opens the site could read and delete all data. Use the anon / publishable key.");
  const sample = command === "serve" && !url;
  const port = Number(process.env.WS_PORT) || 1431;
  return {
    root: at("./web"),
    envDir: at("."),
    publicDir: at("./web/public"),
    plugins: [svelte({ configFile: false }), policy(url), worker(), ...(sample ? [fake()] : [])],
    clearScreen: false,
    define: {
      __WS_WEB__: "true", __WS_DEMO__: "false", __WS_FAKE__: JSON.stringify(sample), __WS_VERSION__: JSON.stringify(version),
      ...(sample ? { "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(`http://localhost:${port}`), "import.meta.env.VITE_SUPABASE_ANON_KEY": '"sample"' } : {}),
    },
    server: { port, strictPort: true, fs: { allow: [at(".")] } },
    preview: { port, strictPort: true },
    build: { outDir: at("./dist-web"), emptyOutDir: true, target: "es2022", modulePreload: { polyfill: false } },
  };
});
