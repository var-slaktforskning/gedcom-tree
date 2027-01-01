#!/usr/bin/env node
// Bygger publiceringsmappen _publish/ för Cloudflare Workers Static Assets (issue #7, #20).
//
// Kör sync_slakttrad.mjs för att validera och bygga data/tree-data.{json,js},
// kopierar web/ (index.html som både index.html och slakttrad.html + övriga moduler),
// data/tree-data.{js,json} samt de filer under kallor/, rapporter/ och
// sidoprojekt/karta/ som datan faktiskt refererar till.
// gedcom/, loggar/, slakt.config.json och arbetsfiler publiceras aldrig.
//
// Körs med: node scripts/build_publish.mjs
// Avslutar med felkod om sync/validering misslyckas, om en refererad fil saknas
// eller om någon fil är större än Cloudflares gräns på 25 MiB per fil.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ENGINE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rootArg = process.argv.find((a) => a.startsWith("--root="));
const DATA_ROOT = rootArg ? path.resolve(rootArg.slice("--root=".length)) : process.cwd();
const REPO_ROOT = DATA_ROOT;
const OUT_DIR = path.join(DATA_ROOT, "_publish");
const WEB_DIR = path.join(ENGINE_ROOT, "web");
const WORKER_DIR = path.join(ENGINE_ROOT, "worker");
const DATA_DIR = path.join(DATA_ROOT, "data");
const ENTRY = "web/index.html";
const MAX_FILE_BYTES = 25 * 1024 * 1024; // Cloudflare Workers Static Assets: 25 MiB per fil

// Kataloger som får publiceras. Allt annat som sidan råkar länka till (loggar/,
// gedcom/, FORSKNINGSLOGG.md, TODO.md ...) hoppas över och redovisas som utelämnat.
const PUBLISH_PREFIXES = ["kallor/", "rapporter/", "sidoprojekt/karta/"];
const EXCLUDED_PREFIXES = ["gedcom/", "loggar/", "arkiv/", "exporter/", "scripts/", ".github/", ".engine/"];

const warnings = [];
const errors = [];

function rel(p, base = REPO_ROOT) {
  return path.relative(base, p).split(path.sep).join("/");
}

// 1. Validera och bygg färska data/tree-data.{json,js} samt lokal slakttrad.html.
const build = spawnSync(process.execPath, [path.join(ENGINE_ROOT, "scripts", "sync_slakttrad.mjs"), `--root=${DATA_ROOT}`], {
  cwd: DATA_ROOT,
  encoding: "utf8",
});
process.stdout.write(build.stdout || "");
process.stderr.write(build.stderr || "");
if (build.status !== 0) {
  console.error("FEL: node scripts/sync_slakttrad.mjs misslyckades. Avbryter publiceringsbygget.");
  process.exit(1);
}

// 2. Läs in genererad data/tree-data.json och web/index.html.
const html = fs.readFileSync(path.join(ENGINE_ROOT, ENTRY), "utf8");
let tree;
try {
  tree = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "tree-data.json"), "utf8"));
} catch (err) {
  console.error("FEL: kunde inte läsa data/tree-data.json: " + err.message);
  process.exit(1);
}

// Samma upplösning av relativa länkar som resolveRelPath() i slakttrad.html.
function resolveRelPath(baseFile, ref) {
  if (/^https?:\/\//i.test(ref) || ref.startsWith("#") || ref.startsWith("/")) return ref;
  const baseParts = String(baseFile || "").split("/");
  baseParts.pop();
  for (const seg of ref.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") baseParts.pop();
    else baseParts.push(seg);
  }
  return baseParts.join("/");
}

function isExternal(ref) {
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref);
}

function cleanRef(ref) {
  let r = ref.trim().replace(/^<|>$/g, "");
  r = r.split("#")[0].split("?")[0];
  try {
    r = decodeURIComponent(r);
  } catch {
    // behåll originalet om det inte är giltig procentkodning
  }
  return r.replace(/^\.\//, "");
}

// referens -> varifrån den hittades
const refs = new Map();
function addRef(ref, source) {
  if (typeof ref !== "string") return;
  const raw = ref.trim();
  // "$1" och liknande är platshållare i sidans egen kod, inte filsökvägar.
  if (!raw || raw.includes("$") || isExternal(raw)) return;
  const cleaned = cleanRef(raw);
  if (!cleaned || cleaned.endsWith("/")) return; // kataloger är inga filer
  if (!refs.has(cleaned)) refs.set(cleaned, new Set());
  refs.get(cleaned).add(source);
}

// 3a. Filfält i TREE_DATA (media, rapporter, foton) och nycklarna i photoTags.
function walk(node, key) {
  if (Array.isArray(node)) {
    for (const v of node) walk(v, key);
  } else if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) walk(v, k);
  } else if (typeof node === "string" && (key === "file" || key === "url")) {
    addRef(node, "TREE_DATA." + key);
  }
}
walk(tree, "");
for (const k of Object.keys(tree.photoTags || {})) addRef(k, "TREE_DATA.photoTags");

// 3b. Markdown-länkar och bilder i de inbäddade käll- och rapporttexterna,
//     upplösta relativt filen de står i, precis som läsvyn gör.
const reportTexts = tree.reportTexts || {};
const mdLink = /!?\[[^\]]*\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)/g;
// HTML-kommentarer, t.ex. <!-- readme: ... -->, är inte länkar i det visade dokumentet.
// Länkar i readme-kommentarer kopieras oförändrade till README.md i reporoten.
function withoutHtmlComments(text) {
  return text.replace(/<!--[\s\S]*?-->/g, " ");
}

const barePath = /(?:kallor|rapporter|sidoprojekt)\/[A-Za-z0-9_.\-\/]+\.(?:md|pdf|png|jpe?g|gif|webp|svg)/gi;
for (const [base, text] of Object.entries(reportTexts)) {
  if (typeof text !== "string") continue;
  const visible = withoutHtmlComments(text);
  for (const m of visible.matchAll(mdLink)) {
    const target = m[1];
    if (isExternal(target)) continue;
    addRef(resolveRelPath(base, target), base);
  }
  // Sökvägar som nämns i löptext blir klickbara i profilerna om de pekar på md/pdf.
  for (const m of visible.matchAll(barePath)) addRef(m[0], base + " (löptext)");
}

// 3c. Statiska src/href i web/index.html (utöver web/* och data/* som alltid kopieras).
for (const m of html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)) {
  const v = m[1];
  if (v.includes("${") || v.startsWith("web/") || v.startsWith("data/")) continue;
  addRef(v, ENTRY);
}

// 4. Sortera referenserna: publicera, utelämna eller saknas.
const toCopy = [];
const skipped = [];
const missing = [];
for (const [ref, sources] of [...refs.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const normalized = path.posix.normalize(ref);
  const from = [...sources].slice(0, 3).join(", ");
  if (normalized.startsWith("../") || path.isAbsolute(normalized)) {
    warnings.push(`Referens utanför repot ignoreras: ${ref} (${from})`);
    continue;
  }
  const publishable = PUBLISH_PREFIXES.some((p) => normalized.startsWith(p));
  const abs = path.join(REPO_ROOT, normalized);
  if (!publishable) {
    const known = EXCLUDED_PREFIXES.some((p) => normalized.startsWith(p)) || !normalized.includes("/");
    skipped.push({ file: normalized, from, known });
    continue;
  }
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    missing.push({ file: normalized, from });
    continue;
  }
  toCopy.push(normalized);
}

// Följ även referenser inifrån publicerade Markdown-filer som inte är inbäddade,
// ifall en sådan fil öppnas direkt. (Inbäddade texter är redan genomsökta ovan.)
const queue = toCopy.filter((f) => /\.md$/i.test(f) && !(f in reportTexts));
const seen = new Set(queue);
while (queue.length) {
  const base = queue.shift();
  const text = withoutHtmlComments(fs.readFileSync(path.join(REPO_ROOT, base), "utf8"));
  for (const m of text.matchAll(mdLink)) {
    const target = m[1];
    if (isExternal(target)) continue;
    const resolved = path.posix.normalize(cleanRef(resolveRelPath(base, target)));
    if (!PUBLISH_PREFIXES.some((p) => resolved.startsWith(p))) {
      if (!skipped.some((s) => s.file === resolved)) {
        skipped.push({ file: resolved, from: base, known: EXCLUDED_PREFIXES.some((p) => resolved.startsWith(p)) || !resolved.includes("/") });
      }
      continue;
    }
    const abs = path.join(REPO_ROOT, resolved);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      if (!missing.some((x) => x.file === resolved)) missing.push({ file: resolved, from: base });
      continue;
    }
    if (!toCopy.includes(resolved)) toCopy.push(resolved);
    if (/\.md$/i.test(resolved) && !seen.has(resolved) && !(resolved in reportTexts)) {
      seen.add(resolved);
      queue.push(resolved);
    }
  }
}
toCopy.sort();

// 5. Skriv _publish/ från grunden.
fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

function copyInto(srcRel, destRel = srcRel, baseRoot = REPO_ROOT) {
  const dest = path.join(OUT_DIR, destRel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(path.join(baseRoot, srcRel), dest);
}

// Både / och /slakttrad.html ska visa trädet, så att relativa länkar och gamla bokmärken fungerar.
copyInto(ENTRY, "index.html", ENGINE_ROOT);
copyInto(ENTRY, "slakttrad.html", ENGINE_ROOT);
// Kopiera alla övriga källfiler under motorns web/ (t.ex. styles.css, app.js, chat.js, chat.css).
for (const abs of listFiles(WEB_DIR)) {
  const srcRel = rel(abs, ENGINE_ROOT);
  if (srcRel === ENTRY) continue;
  copyInto(srcRel, srcRel, ENGINE_ROOT);
}
// Synka motorns Worker till .engine/current/worker/ så wrangler.jsonc kan peka på pinnad version.
if (path.resolve(DATA_ROOT) !== path.resolve(ENGINE_ROOT) && fs.existsSync(WORKER_DIR)) {
  const targetWorkerDir = path.join(DATA_ROOT, ".engine", "current", "worker");
  fs.rmSync(targetWorkerDir, { recursive: true, force: true });
  for (const abs of listFiles(WORKER_DIR)) {
    const srcRel = path.relative(WORKER_DIR, abs);
    const dest = path.join(targetWorkerDir, srcRel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(abs, dest);
  }
}
// Kopiera genererade datafiler för både webbläsaren (.js) och Worker API/chattbot (.json).
copyInto("data/tree-data.js");
copyInto("data/tree-data.json");
for (const f of toCopy) copyInto(f);

fs.writeFileSync(path.join(OUT_DIR, "robots.txt"), "User-agent: *\nDisallow: /\n");

// _headers läses av Workers Static Assets och skickas med varje svar.
// Leaflet hämtas från unpkg, kartplattor från OpenStreetMap och ArcGIS (satellit/topografi).
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://unpkg.com",
  "style-src 'self' 'unsafe-inline' https://unpkg.com",
  "img-src 'self' data: blob: https://unpkg.com https://tile.openstreetmap.org https://*.tile.openstreetmap.org https://server.arcgisonline.com",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const headers = [
  "# Genereras av scripts/build_publish.mjs – ändra där, inte här.",
  "/*",
  "  X-Robots-Tag: noindex, nofollow, noarchive",
  "  X-Content-Type-Options: nosniff",
  "  X-Frame-Options: DENY",
  "  Referrer-Policy: same-origin",
  "  Permissions-Policy: camera=(), microphone=(), geolocation=()",
  `  Content-Security-Policy: ${csp}`,
  "",
].join("\n");
fs.writeFileSync(path.join(OUT_DIR, "_headers"), headers);

// 6. Sammanfattning.
function listFiles(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...listFiles(p));
    else out.push(p);
  }
  return out;
}
const published = listFiles(OUT_DIR);
let total = 0;
const tooBig = [];
const byExt = new Map();
for (const p of published) {
  const size = fs.statSync(p).size;
  total += size;
  const ext = path.extname(p).toLowerCase() || "(utan ändelse)";
  byExt.set(ext, (byExt.get(ext) || 0) + 1);
  if (size > MAX_FILE_BYTES) tooBig.push({ file: rel(p), size });
}

const mib = (n) => (n / 1024 / 1024).toFixed(2);
console.log("");
console.log("Publiceringsbygge för Cloudflare Workers (_publish/)");
console.log(`  Refererade filer som kopierats: ${toCopy.length}`);
console.log(`  Filer i _publish/ totalt:       ${published.length} (inkl. index.html, slakttrad.html, web/*, data/*, robots.txt, _headers)`);
console.log(`  Total storlek:                  ${mib(total)} MiB (${total} byte)`);
console.log("  Per filtyp: " + [...byExt.entries()].sort().map(([e, n]) => `${e}=${n}`).join(", "));

if (skipped.length) {
  console.log(`  Utelämnade referenser (publiceras inte): ${skipped.length}`);
  for (const s of skipped) console.log(`    - ${s.file} (från ${s.from})`);
}
for (const w of warnings) console.log("  VARNING: " + w);

if (missing.length) {
  console.error(`  FEL: ${missing.length} refererad(e) fil(er) saknas:`);
  for (const x of missing) console.error(`    - ${x.file} (från ${x.from})`);
  errors.push("saknade filer");
}
if (tooBig.length) {
  console.error(`  FEL: ${tooBig.length} fil(er) över 25 MiB:`);
  for (const x of tooBig) console.error(`    - ${x.file} (${mib(x.size)} MiB)`);
  errors.push("för stora filer");
}
if (!tooBig.length) console.log("  Ingen fil över 25 MiB.");

// Skydd: gedcom/, loggar/, arkiv/, scripts/, .engine/ och slakt.config.json får aldrig hamna i publiceringsmappen.
for (const banned of ["gedcom", "loggar", "arkiv", "scripts", ".engine", "slakt.config.json"]) {
  if (fs.existsSync(path.join(OUT_DIR, banned))) errors.push(`${banned}/ finns i _publish/`);
}

if (errors.length) {
  console.error("Publiceringsbygget misslyckades: " + errors.join(", "));
  process.exit(1);
}
console.log("Klart: _publish/ är redo att deployas.");
