/** Excel and CSV files in the browser, with the same rules as the desktop app's transfer.rs. */
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import type { Article, ImportPreview, ImportRow, StatDay, Word } from "../lib/types";
import { wordKey } from "./sync-core";

const HEADERS: Record<string, string[]> = {
  word: ["almanca kelime", "almanca söz", "deutsches wort", "german word", "word", "wort", "kelime", "söz"],
  article: ["artikel", "artikl", "article"],
  translation: ["anlamı", "anlam", "mənası", "məna", "bedeutung", "meaning", "translation", "übersetzung"],
  grammar_info: ["çoğul / çekim", "cəm / təsrif", "plural / konjugation", "plural / conjugation", "grammar", "grammar info", "grammarinfo", "gramer", "gramer notu", "qrammatika", "grammatik"],
  category: ["kategori", "kateqoriya", "kategorie", "category", "categories"],
  sentence: ["örnek cümle", "nümunə cümlə", "beispielsatz", "example sentence", "sentence", "satz"],
  repetition: ["repetition"], interval: ["interval"], ease_factor: ["ease factor"], next_review: ["next review"], difficulty_level: ["difficulty level"],
  mistakes: ["mistakes"], reviews: ["reviews"], lapses: ["lapses"], last_review: ["last review"], created_at: ["created at"], owner: ["user id"],
};
const norm = (s: string) => s.trim().toLowerCase().replace(/[_-]/g, " ").split(/\s+/).join(" ");
export const headerField = (h: string) => Object.keys(HEADERS).find((k) => HEADERS[k].includes(norm(h))) ?? null;
const cell = (s: string | undefined) => { const x = (s ?? "").trim(); return x === "-" || x === "—" ? "" : x; };

export function parseCategories(s: string): string[] {
  const x = s.trim();
  if (!x || x === "-") return [];
  if (x.startsWith("[")) {
    try { const v = JSON.parse(x); if (Array.isArray(v)) return v.map((y) => String(y).trim()).filter(Boolean); } catch { /* a plain text */ }
  }
  const inner = x.startsWith("{") && x.endsWith("}") ? x.slice(1, -1) : x;
  const out: string[] = [];
  let cur = "", quoted = false;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (c === '"') quoted = !quoted;
    else if (c === "\\" && quoted) cur += inner[++i] ?? "";
    else if ((c === "," || c === ";") && !quoted) { if (cur.trim()) out.push(cur.trim()); cur = ""; }
    else cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const num = (s: string | undefined) => { const x = (s ?? "").trim().replace(",", "."); const v = x ? Number(x) : NaN; return Number.isFinite(v) ? v : null; };
const int = (s: string | undefined) => { const v = num(s); return v === null ? null : Math.round(v); };
export function date(s: string | undefined): string | null {
  let x = (s ?? "").trim();
  if (!x) return null;
  if (/^\d{5}(\.\d+)?$/.test(x)) return new Date(Math.round((Number(x) - 25569) * 86_400_000)).toISOString(); // an Excel date
  x = x.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00");
  if (/T/.test(x) && !/(Z|[+-]\d\d:?\d\d)$/i.test(x)) x += "Z";
  const d = new Date(x);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function rowsFromTable(table: string[][]) {
  const hi = table.slice(0, 5).findIndex((r) => r.some((c) => headerField(c) === "word"));
  if (hi < 0) throw new Error("NO_HEADER");
  const map = table[hi].map(headerField);
  const columns = [...new Set(map.filter((x): x is string => !!x))];
  const rows: (ImportRow & { owner: string })[] = [];
  let empty = 0;
  for (const r of table.slice(hi + 1)) {
    const f: Record<string, string> = {};
    // two columns for one field: the first filled one counts
    map.forEach((k, i) => { if (k && r[i] !== undefined && !cell(f[k])) f[k] = r[i]; });
    let word = cell(f.word), art = cell(f.article).toLowerCase();
    if (!word) { if (r.some((c) => c.trim())) empty++; continue; }
    const m = /^(der|die|das)\s+(.+)$/i.exec(word);
    if (!art && m && f.article === undefined) { word = m[2].trim(); art = m[1].toLowerCase(); }
    rows.push({
      word, article: (["der", "die", "das"].includes(art) ? art : "none") as Article, translation: cell(f.translation), sentence: cell(f.sentence),
      grammarInfo: cell(f.grammar_info), category: parseCategories(f.category ?? ""), repetition: int(f.repetition), interval: int(f.interval),
      easeFactor: num(f.ease_factor), nextReview: date(f.next_review), difficultyLevel: int(f.difficulty_level), mistakes: int(f.mistakes),
      reviews: int(f.reviews), lapses: int(f.lapses), lastReview: date(f.last_review), createdAt: date(f.created_at), exists: false, owner: cell(f.owner),
    });
  }
  return { columns, rows, empty };
}

function ownersOf(ids: string[]) {
  const m = new Map<string, number>();
  for (const id of ids) m.set(id, (m.get(id) ?? 0) + 1);
  if (m.size < 2) return [];
  return [...m].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count || (a.id < b.id ? -1 : 1));
}

function statsPreview(table: string[][], owner: string | null, have: Set<string>): ImportPreview | null {
  const h = (table[0] ?? []).map(norm);
  const di = h.indexOf("date"), ri = h.indexOf("review count"), pi = h.indexOf("practice count"), ui = h.indexOf("user id");
  if (di < 0 || ri < 0 || h.some((x) => headerField(x) === "word")) return null;
  const all: { o: string; d: StatDay }[] = [];
  for (const r of table.slice(1)) {
    const day = (r[di] ?? "").trim().slice(0, 10);
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || Number.isNaN(Date.parse(day))) continue;
    all.push({ o: (r[ui] ?? "").trim(), d: { date: day, reviewCount: Math.max(0, int(r[ri]) ?? 0), practiceCount: Math.max(0, int(r[pi]) ?? 0), exists: have.has(day) } });
  }
  const owners = ownersOf(all.map((x) => x.o));
  const pick = owners.length ? (owners.find((x) => x.id === owner) ?? owners[0]).id : null;
  const days = new Map<string, StatDay>();
  let dup = 0;
  for (const { o, d } of all) {
    if (pick !== null && o !== pick) continue;
    const e = days.get(d.date);
    if (e) { dup++; e.reviewCount += d.reviewCount; e.practiceCount += d.practiceCount; } else days.set(d.date, d);
  }
  const list = [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  return {
    format: "stats", fileName: "", columns: ["date", "review_count", "practice_count"], hasProgress: false, rows: [], skippedEmpty: 0, duplicatesInFile: dup,
    existing: list.filter((d) => d.exists).length, owners, owner: pick, days: list,
  };
}

/* ------------------------------------------------------------------ reading */

const MAX_FILE = 25 * 1024 * 1024;

export function decodeText(b: Uint8Array, lang = navigator.language): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    // Excel's plain "CSV": Windows' own code page. The Turkish and the Western one differ in six letters.
    const turkish = /^(tr|az)/i.test(lang) || b.some((x) => [0xd0, 0xdd, 0xde, 0xf0, 0xfd, 0xfe].includes(x));
    return new TextDecoder(turkish ? "windows-1254" : "windows-1252").decode(b);
  }
}

export function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const n = (c: string) => first.split(c).length;
  const delim = n("\t") > Math.max(n(";"), n(",")) ? "\t" : n(";") > n(",") ? ";" : ",";
  const out: string[][] = [];
  let row: string[] = [], cur = "", quoted = false, i = 0;
  const end = () => { row.push(cur); cur = ""; if (row.length > 1 || row[0] !== "") out.push(row); row = []; };
  for (; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else quoted = false; } else cur += c; }
    else if (c === '"' && cur === "") quoted = true;
    else if (c === delim) { row.push(cur); cur = ""; }
    else if (c === "\n") end();
    else if (c !== "\r") cur += c;
  }
  if (cur || row.length) end();
  return out;
}

export function readXlsx(bytes: Uint8Array): string[][] {
  let total = 0;
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(bytes, {
    filter: (f) => {
      if (!/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/i.test(f.name)) return false;
      // a small file that unpacks to gigabytes would freeze the page
      total += f.originalSize;
      if (total > 200 * 1024 * 1024) throw new Error("UNSUPPORTED");
      return true;
    },
  }); } catch { throw new Error("UNSUPPORTED"); } // damaged, or not an Excel file at all
  const xml = (name: string) => {
    const k = Object.keys(files).find((x) => x.toLowerCase() === name.toLowerCase());
    return k ? new DOMParser().parseFromString(strFromU8(files[k]), "application/xml") : null;
  };
  const all = (d: Document | Element | null, tag: string) => (d ? [...d.getElementsByTagNameNS("*", tag)] : []);
  const text = (e: Element) => all(e, "t").filter((x) => (x.parentNode as Element | null)?.localName !== "rPh").map((x) => x.textContent ?? "").join("");
  const shared = all(xml("xl/sharedStrings.xml"), "si").map(text);
  const targets = new Map(all(xml("xl/_rels/workbook.xml.rels"), "Relationship").map((r) => [r.getAttribute("Id"), (r.getAttribute("Target") ?? "").replace(/^\/?(xl\/)?/, "")]));
  const sheets = all(xml("xl/workbook.xml"), "sheet").map((s) => [...s.attributes].find((a) => a.localName === "id" && a.name !== "id")?.value ?? "");
  const order = sheets.map((id) => targets.get(id)).filter(Boolean) as string[];
  for (const path of order.length ? order : Object.keys(files).filter((k) => /worksheets\//.test(k)).map((k) => k.slice(3))) {
    const table: string[][] = [];
    for (const r of all(xml("xl/" + path), "row")) {
      const row: string[] = [];
      for (const c of all(r, "c")) {
        const col = /^[A-Z]+/i.exec(c.getAttribute("r") ?? "")?.[0].toUpperCase();
        const i = col ? [...col].reduce((q, x) => q * 26 + x.charCodeAt(0) - 64, 0) - 1 : row.length;
        if (i > 500) continue;
        const v = all(c, "v")[0]?.textContent ?? "";
        const type = c.getAttribute("t");
        while (row.length < i) row.push("");
        row[i] = type === "s" ? shared[Number(v)] ?? "" : type === "inlineStr" ? text(c) : type === "e" ? "" : v;
      }
      table.push(row);
    }
    if (table.slice(0, 5).some((r) => r.some((c) => headerField(c) === "word"))) return table;
  }
  throw new Error("NO_HEADER");
}

export async function preview(file: File, owner: string | null, words: Word[], days: Set<string>): Promise<ImportPreview> {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const excel = ext === "xlsx" || ext === "xlsm";
  if (!excel && !["csv", "txt", "tsv"].includes(ext)) throw new Error("UNSUPPORTED");
  if (file.size > MAX_FILE) throw new Error("UNSUPPORTED");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const table = excel ? readXlsx(bytes) : parseCsv(decodeText(bytes));
  const st = statsPreview(table, owner, days);
  if (st) return { ...st, fileName: file.name };
  const { columns: cols, rows, empty } = rowsFromTable(table);
  const columns = cols.filter((c) => c !== "owner");
  const owners = ownersOf(rows.map((r) => r.owner));
  const pick = owners.length ? (owners.find((x) => x.id === owner) ?? owners[0]).id : null;
  const have = new Set(words.map(wordKey)), seen = new Set<string>();
  const unique: ImportRow[] = [];
  let dup = 0;
  for (const r of rows) {
    if (pick !== null && r.owner !== pick) continue;
    const k = wordKey(r);
    if (seen.has(k)) { dup++; continue; }
    seen.add(k);
    unique.push({ ...r, exists: have.has(k) });
  }
  const hasProgress = columns.includes("next_review") || columns.includes("repetition");
  return {
    format: excel ? "excel" : hasProgress && columns.includes("ease_factor") ? "supabase" : "csv", fileName: file.name, columns, hasProgress, rows: unique,
    skippedEmpty: empty, duplicatesInFile: dup, existing: unique.filter((r) => r.exists).length, owners, owner: pick, days: [],
  };
}

/* ------------------------------------------------------------------ writing */

function wordCell(w: Word, key: string): string {
  switch (key) {
    case "article": return w.article === "none" ? "-" : w.article;
    case "grammarInfo": return w.grammarInfo || "-";
    case "category": return w.category.join(", ");
    case "sentence": return w.sentence || "-";
    case "ease_factor": return w.easeFactor.toFixed(2);
    case "next_review": return w.nextReview;
    case "difficulty_level": return String(w.difficultyLevel);
    case "created_at": return w.createdAt;
    default: return String((w as unknown as Record<string, unknown>)[key] ?? "");
  }
}
// eslint-disable-next-line no-control-regex
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const colName = (i: number): string => (i >= 26 ? colName(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));

export function writeXlsx(words: Word[], cols: { key: string; header: string }[], sheet: string): Uint8Array {
  const name = sheet.replace(/[[\]:*?/\\]/g, "").slice(0, 31) || "WortSchatz";
  const width = (k: string) => ({ article: 10, word: 26, translation: 26, grammarInfo: 24, category: 24, sentence: 56, next_review: 25, created_at: 25 })[k] ?? 12;
  const row = (n: number, vals: string[], s: number) =>
    `<row r="${n}"${n === 1 ? ' ht="26" customHeight="1"' : ""}>${vals.map((v, i) => `<c r="${colName(i)}${n}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`).join("")}</row>`;
  const last = `${colName(cols.length - 1)}${words.length + 1}`;
  const border = (c: string) => `<border>${["left", "right", "top", "bottom"].map((x) => `<${x} style="thin"><color rgb="${c}"/></${x}>`).join("")}<diagonal/></border>`;
  const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', M = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"', R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const f: Record<string, string> = {
    "[Content_Types].xml": `${H}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    "_rels/.rels": `${H}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/_rels/workbook.xml.rels": `${H}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/styles" Target="styles.xml"/></Relationships>`,
    "xl/workbook.xml": `${H}<workbook ${M} xmlns:r="${R}"><sheets><sheet name="${esc(name)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/styles.xml": `${H}<styleSheet ${M}><fonts count="2"><font><sz val="10.5"/><name val="Segoe UI"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Segoe UI"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF2383E2"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF4F6FA"/></patternFill></fill></fills><borders count="3"><border/>${border("FF1A6FC4")}${border("FFD9DDE5")}</borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf/><xf fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf fontId="0" fillId="0" borderId="2" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf fontId="0" fillId="3" borderId="2" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf></cellXfs></styleSheet>`,
    "xl/worksheets/sheet1.xml": `${H}<worksheet ${M}><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${width(c.key)}" customWidth="1"/>`).join("")}</cols><sheetData>${row(1, cols.map((c) => c.header), 1)}${words.map((w, i) => row(i + 2, cols.map((c) => wordCell(w, c.key)), i % 2 ? 3 : 2)).join("")}</sheetData>${cols.length ? `<autoFilter ref="A1:${last}"/>` : ""}</worksheet>`,
  };
  return zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, strToU8(v)])), { level: 6 });
}

export function writeCsv(words: Word[]): string {
  const q = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const keys = ["word", "article", "translation", "sentence", "grammar_info", "category", "repetition", "interval", "ease_factor", "next_review", "difficulty_level", "mistakes", "created_at", "reviews", "lapses", "last_review"];
  return [keys, ...words.map((w) => [w.word, w.article, w.translation, w.sentence, w.grammarInfo, JSON.stringify(w.category), w.repetition, w.interval, w.easeFactor, w.nextReview, w.difficultyLevel, w.mistakes, w.createdAt, w.reviews, w.lapses, w.lastReview ?? ""].map((x) => q(String(x))))]
    .map((r) => r.join(",")).join("\r\n") + "\r\n";
}

/** Hands a finished file to the user: the share sheet on a phone, a download elsewhere. */
export async function deliver(name: string, content: BlobPart, type: string) {
  const file = new File([content], name, { type });
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if ((e as Error).name === "AbortError") return; }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
