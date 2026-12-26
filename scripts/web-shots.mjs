/**
 * Pictures for the README of the web version, in four languages, with the sample data.
 *   start "npm run web" without a .env file, then: node scripts/web-shots.mjs <folder>
 * Uses Edge in the background with its own empty profile.
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import WebSocket from "ws";

const out = resolve(process.argv[2]), SITE = "http://localhost:1431/", PORT = 9377;
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const dir = mkdtempSync(join(tmpdir(), "ws-shots-"));
const edge = spawn(EDGE, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${dir}`, "--no-first-run", "--hide-scrollbars", "about:blank"], { stdio: "ignore" });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  let tab;
  for (let i = 0; i < 40 && !tab; i++) {
    await wait(250);
    tab = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).then((l) => l.find((x) => x.type === "page")).catch(() => null);
  }
  const ws = new WebSocket(tab.webSocketDebuggerUrl, { maxPayload: 1 << 28 });
  await new Promise((r) => ws.on("open", r));
  let id = 0;
  const open = new Map();
  ws.on("message", (m) => { const d = JSON.parse(m); if (d.id) { open.get(d.id)?.(d); open.delete(d.id); } });
  const cdp = (method, params = {}) => new Promise((ok, no) => { const n = ++id; open.set(n, (d) => (d.error ? no(new Error(method + ": " + d.error.message)) : ok(d.result))); ws.send(JSON.stringify({ id: n, method, params })); });
  const js = async (code) => {
    const r = await cdp("Runtime.evaluate", { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const size = async (phone) => {
    await cdp("Emulation.setDeviceMetricsOverride", phone ? { width: 390, height: 780, deviceScaleFactor: 2, mobile: true } : { width: 1280, height: 800, deviceScaleFactor: 1.5, mobile: false });
    await wait(500);
  };
  const shot = async (lang, name) => {
    await js(`M.app.toasts=[]; document.activeElement?.blur?.();`);
    await wait(500);
    const { data } = await cdp("Page.captureScreenshot", { format: "png" });
    mkdirSync(join(out, lang), { recursive: true });
    writeFileSync(join(out, lang, name + ".png"), Buffer.from(data, "base64"));
  };
  const load = async () => { await cdp("Page.navigate", { url: SITE }); for (let i = 0; i < 60; i++) { await wait(250); if (await js(`return !!window.M`).catch(() => false)) break; } await wait(700); };

  await cdp("Page.enable");
  await size(false);
  await load();
  await js(`const b=[...document.querySelectorAll("button")].find((x)=>x.classList.contains("go")&&x.type==="button"); b.click();`);
  await wait(2500);

  for (const lang of ["en", "tr", "az", "de"]) {
    // the sample words' meanings in the language of the page (a German page explains in English)
    await js(`
      const l=${JSON.stringify(lang === "de" ? "en" : lang)};
      localStorage.setItem("ws-demo-prefs", JSON.stringify({lang:l}));
      const {demoCall}=await import("/@fs/${resolve("src/lib/demo.ts").replace(/\\/g, "/")}?l="+l);
      const have=new Map((await demoCall("words_all",{})).map((w)=>[w.word,w]));
      for(const w of await P.api.wordsAll()){const d=have.get(w.word); if(d&&d.translation!==w.translation) await P.api.wordUpdate(w.id,{translation:d.translation});}
      await M.reloadAll(); await M.setPrefs({lang:${JSON.stringify(lang)}, theme:"dark"}); M.go("today");`);
    await size(false);
    await load();
    await shot(lang, "today");
    await js(`M.go("words"); await new Promise(r=>setTimeout(r,500)); document.querySelectorAll(".row-i")[2].click();`);
    await shot(lang, "words");
    await js(`await M.setPrefs({theme:"light"}); M.go("stats");`);
    await wait(700);
    await shot(lang, "light");
    await js(`await M.setPrefs({theme:"dark"}); M.go("today");`);
    await size(true);
    await load();
    await shot(lang, "phone-today");
    await js(`M.go("review"); await new Promise(r=>setTimeout(r,500)); [...document.querySelectorAll(".review .stage button")].pop().click();`);
    await wait(500);
    await shot(lang, "phone-review");
    await js(`M.go("words"); await new Promise(r=>setTimeout(r,500)); document.querySelectorAll(".row-i")[1].click();`);
    await wait(500);
    await shot(lang, "phone-words");
    await js(`M.go("today")`);
    console.log(lang);
  }
  await cdp("Browser.close").catch(() => {});
} finally {
  edge.kill();
  await wait(1500);
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 });
}
