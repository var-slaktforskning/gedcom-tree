#!/usr/bin/env node
/**
 * sync_slakttrad.mjs
 *
 * Single-source-of-truth validator & build tool:
 *   gedcom/Slakttrad_sammanfogat.ged + web/* + slakt.config.json
 *     --->  data/tree-data.json, data/tree-data.js, slakttrad.html (lokala byggfiler, git-ignorerade)
 *
 * Usage:
 *   node scripts/sync_slakttrad.mjs          # Validate + build data/tree-data.{json,js} + local slakttrad.html
 *   node scripts/sync_slakttrad.mjs --check  # Validate only (no file writes)
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lintGedcom, buildSourceAudit, formatAuditMarkdown } from './lint_gedcom.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ENGINE_ROOT = path.resolve(__dirname, '..');
const rootArg = process.argv.find(a => a.startsWith('--root='));
const DATA_ROOT = rootArg ? path.resolve(rootArg.slice('--root='.length)) : process.cwd();
const REPO_ROOT = DATA_ROOT;
const GED_PATH = path.join(DATA_ROOT, 'gedcom', 'Slakttrad_sammanfogat.ged');
const WEB_DIR = path.join(ENGINE_ROOT, 'web');
const WEB_INDEX_PATH = path.join(WEB_DIR, 'index.html');
const WEB_CSS_PATH = path.join(WEB_DIR, 'styles.css');
const WEB_APP_PATH = path.join(WEB_DIR, 'app.js');
const WEB_CHAT_JS_PATH = path.join(WEB_DIR, 'chat.js');
const WEB_CHAT_CSS_PATH = path.join(WEB_DIR, 'chat.css');
const DATA_DIR = path.join(DATA_ROOT, 'data');
const DATA_JS_PATH = path.join(DATA_DIR, 'tree-data.js');
const DATA_JSON_PATH = path.join(DATA_DIR, 'tree-data.json');
const LOCAL_HTML_PATH = path.join(DATA_ROOT, 'slakttrad.html');
const DEFAULT_CONFIG_PATH = path.join(DATA_ROOT, 'slakt.config.json');
const PHOTO_TAGS_PATH = path.join(DATA_ROOT, 'kallor', 'foton', 'bildtaggar.json');

const checkOnly = process.argv.includes('--check');
const gedcomArg = process.argv.find(a => a.startsWith('--gedcom='));
const customGedcomPath = gedcomArg ? path.resolve(gedcomArg.slice('--gedcom='.length)) : null;
const ACTIVE_GED_PATH = customGedcomPath || GED_PATH;
const configArg = process.argv.find(a => a.startsWith('--config='));
const customConfigPath = configArg ? path.resolve(configArg.slice('--config='.length)) : null;
const bilderDirArg = process.argv.find(a => a.startsWith('--bilder-dir='));
const customBilderDir = bilderDirArg ? path.resolve(bilderDirArg.slice('--bilder-dir='.length)) : null;
const auditOutArg = process.argv.find(a => a.startsWith('--audit-out='));
const auditOutPath = auditOutArg ? path.resolve(auditOutArg.slice('--audit-out='.length)) : null;
const todoArg = process.argv.find(a => a.startsWith('--todo='));
const customTodoPath = todoArg ? path.resolve(todoArg.slice('--todo='.length)) : null;
const runLintInFixture = process.argv.includes('--lint') || Boolean(auditOutPath);
const kallorWarnArg = process.argv.find(a => a.startsWith('--kallor-warn-mb='));
const customKallorWarnMB = kallorWarnArg ? Number(kallorWarnArg.slice('--kallor-warn-mb='.length)) : undefined;
const PNG_WARN_BYTES = 1024 * 1024; // 1 MB (mjuk varning för PNG-skärmdumpar i kallor/bilder/)

const DEFAULT_SITE_CONFIG = {
  schemaVersion: 1,
  title: 'Släktträdet',
  subtitle: 'Källbelagd släktforskning (GEDCOM)',
  timelineSubtitle: '',
  gallerySubtitle: '',
  defaultHomeId: '',
  roots: [],
  protectedFiles: [],
  placeCoordsFiles: [],
  placeCoordsSupplements: [],
  mapParishes: [],
  regionLabels: []
};

const SUPPORTED_CONFIG_VERSIONS = [1];

function loadSiteConfig(errors) {
  // In fixture mode (--gedcom=...), don't load the repo's real slakt.config.json unless --config= is passed.
  if (customGedcomPath && !customConfigPath) return { ...DEFAULT_SITE_CONFIG };
  const cfgPath = customConfigPath || DEFAULT_CONFIG_PATH;
  if (!fs.existsSync(cfgPath)) {
    if (customConfigPath) {
      errors.push(`Konfigfilen saknas: ${customConfigPath}`);
    } else {
      errors.push('Konfigfilen slakt.config.json saknas i repots rot (krävs i normalläge så att skyddade originalfiler och rötter inte tappas tyst).');
    }
    return { ...DEFAULT_SITE_CONFIG };
  }
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  } catch (e) {
    errors.push(`Ogiltig JSON i ${path.basename(cfgPath)}: ${e.message}`);
    return { ...DEFAULT_SITE_CONFIG };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    errors.push(`${path.basename(cfgPath)} måste vara ett JSON-objekt.`);
    return { ...DEFAULT_SITE_CONFIG };
  }
  const cfg = { ...DEFAULT_SITE_CONFIG, ...raw };
  const cfgName = path.basename(cfgPath);

  if (!customGedcomPath && raw.schemaVersion === undefined) {
    errors.push(`${cfgName}: saknar obligatoriskt fält "schemaVersion" (stödda versioner: ${SUPPORTED_CONFIG_VERSIONS.join(', ')}).`);
  } else if (raw.schemaVersion !== undefined && !SUPPORTED_CONFIG_VERSIONS.includes(raw.schemaVersion)) {
    errors.push(`${cfgName}: okänd schemaVersion "${raw.schemaVersion}" (stödda versioner: ${SUPPORTED_CONFIG_VERSIONS.join(', ')}).`);
  }
  if (raw.engine !== undefined) {
    if (typeof raw.engine === 'string') {
      if (!raw.engine.trim()) errors.push(`${cfgName}: "engine" får inte vara tom.`);
    } else if (raw.engine && typeof raw.engine === 'object' && !Array.isArray(raw.engine)) {
      if (typeof raw.engine.repo !== 'string' || !raw.engine.repo.trim() ||
          typeof raw.engine.version !== 'string' || !raw.engine.version.trim()) {
        errors.push(`${cfgName}: "engine"-objektet måste ha icke-tomma strängfälten "repo" och "version".`);
      }
    } else {
      errors.push(`${cfgName}: "engine" måste vara en sträng eller ett objekt { repo, version }.`);
    }
  }

  if (!Array.isArray(cfg.roots)) {
    errors.push(`${cfgName}: "roots" måste vara en array.`);
    cfg.roots = [];
  } else {
    cfg.roots.forEach((r, idx) => {
      if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id.trim()) {
        errors.push(`${cfgName}: roots[${idx}] saknar giltigt strängfält "id".`);
      }
    });
  }
  for (const key of ['protectedFiles', 'placeCoordsFiles']) {
    if (!Array.isArray(cfg[key]) || cfg[key].some(v => typeof v !== 'string' || !v.trim())) {
      errors.push(`${cfgName}: "${key}" måste vara en array av icke-tomma strängar.`);
      cfg[key] = [];
    }
  }
  if (!Array.isArray(cfg.placeCoordsSupplements)) {
    errors.push(`${cfgName}: "placeCoordsSupplements" måste vara en array.`);
    cfg.placeCoordsSupplements = [];
  } else {
    cfg.placeCoordsSupplements.forEach((pl, idx) => {
      if (!pl || typeof pl !== 'object' || typeof pl.lat !== 'number' || typeof pl.lng !== 'number') {
        errors.push(`${cfgName}: placeCoordsSupplements[${idx}] måste ha numeriska "lat" och "lng".`);
      }
    });
  }
  if (!Array.isArray(cfg.mapParishes)) {
    errors.push(`${cfgName}: "mapParishes" måste vara en array.`);
    cfg.mapParishes = [];
  } else {
    cfg.mapParishes.forEach((p, idx) => {
      if (!p || typeof p !== 'object' || typeof p.key !== 'string' || !p.key.trim() ||
          typeof p.lat !== 'number' || typeof p.lon !== 'number' ||
          typeof p.matchPattern !== 'string' || !p.matchPattern) {
        errors.push(`${cfgName}: mapParishes[${idx}] måste ha "key", numeriska "lat"/"lon" samt "matchPattern".`);
        return;
      }
      try {
        new RegExp(p.matchPattern, 'i');
      } catch (e) {
        errors.push(`${cfgName}: mapParishes[${idx}] ("${p.key}") har ogiltig regex i matchPattern: ${e.message}`);
      }
    });
  }
  if (raw.regionLabels !== undefined && !Array.isArray(cfg.regionLabels)) {
    errors.push(`${cfgName}: "regionLabels" måste vara en array.`);
    cfg.regionLabels = [];
  } else {
    cfg.regionLabels.forEach((lb, idx) => {
      if (!lb || typeof lb !== 'object' || typeof lb.t !== 'string' || !lb.t.trim() ||
          typeof lb.lat !== 'number' || typeof lb.lon !== 'number') {
        errors.push(`${cfgName}: regionLabels[${idx}] måste ha icke-tom sträng "t" samt numeriska "lat" och "lon".`);
      }
    });
  }
  if (raw.lintIgnore !== undefined) {
    if (!Array.isArray(raw.lintIgnore)) {
      errors.push(`${cfgName}: "lintIgnore" måste vara en array av { code, id }-objekt.`);
    } else {
      raw.lintIgnore.forEach((item, idx) => {
        if (!item || typeof item !== 'object' || typeof item.code !== 'string' || !item.code.trim() ||
            typeof item.id !== 'string' || !item.id.trim()) {
          errors.push(`${cfgName}: lintIgnore[${idx}] måste ha icke-tomma strängfälten "code" och "id".`);
        }
      });
    }
  }
  if (raw.kallorWarnMB !== undefined && (typeof raw.kallorWarnMB !== 'number' || !Number.isFinite(raw.kallorWarnMB) || raw.kallorWarnMB <= 0)) {
    errors.push(`${cfgName}: "kallorWarnMB" måste vara ett positivt tal.`);
  }
  return cfg;
}

const MONTH_MAP = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
  JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12
};

function stripCalendarEscape(dateStr) {
  return String(dateStr || '').replace(/@#D[^@]+@\s*/gi, '').trim();
}

function dateSortKey(dateStr) {
  if (!dateStr) return null;
  let s = stripCalendarEscape(dateStr).toUpperCase();
  // Use start date for ranges like FROM ... TO ... or BET ... AND ...
  const fromM = s.match(/^(?:FROM|BET)\s+(.+?)(?:\s+(?:TO|AND)\s+.+)?$/);
  if (fromM) s = fromM[1].trim();
  s = s.replace(/^(?:ABT|BEF|AFT|EST|CAL|TO)\s+/, '').trim();
  const yM = s.match(/\b(1[5-9]\d{2}|20\d{2})\b/);
  if (!yM) return null;
  const year = Number(yM[1]);
  let month = 0;
  let day = 0;
  for (const [mon, num] of Object.entries(MONTH_MAP)) {
    if (new RegExp(`\\b${mon}\\b`).test(s)) {
      month = num;
      const dM = s.match(new RegExp(`\\b(\\d{1,2})\\s+${mon}\\b`));
      if (dM) day = Number(dM[1]);
      break;
    }
  }
  return year * 10000 + month * 100 + day;
}

function loadPlaceCoords(config) {
  const out = [];
  const seen = new Set();
  const normKey = (n, s) => `${String(n || '').toLowerCase().trim()}|${String(s || '').toLowerCase().trim()}`;

  for (const relFile of (config.placeCoordsFiles || [])) {
    const absFile = path.resolve(REPO_ROOT, relFile);
    if (!fs.existsSync(absFile)) continue;
    try {
      const raw = JSON.parse(fs.readFileSync(absFile, 'utf8'));
      for (const pl of (raw.platser || [])) {
        if (typeof pl.lat !== 'number' || typeof pl.lng !== 'number') continue;
        const k = normKey(pl.namn, pl.socken);
        if (seen.has(k)) continue;
        seen.add(k);
        out.push({
          n: pl.namn || '',
          s: pl.socken || '',
          o: pl.omrade || '',
          lat: Number(pl.lat.toFixed(5)),
          lng: Number(pl.lng.toFixed(5)),
          p: pl.precision || 'socken'
        });
      }
    } catch (e) {
      console.warn(`Varning: kunde inte läsa ${relFile}:`, e.message);
    }
  }

  for (const pl of (config.placeCoordsSupplements || [])) {
    if (!pl || typeof pl.lat !== 'number' || typeof pl.lng !== 'number') continue;
    const k = normKey(pl.n, pl.s);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(pl);
  }
  return out;
}

function loadPhotoTags(indis, errors) {
  if (!fs.existsSync(PHOTO_TAGS_PATH)) return {};
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(PHOTO_TAGS_PATH, 'utf8'));
  } catch (e) {
    errors.push(`Ogiltig JSON i kallor/foton/bildtaggar.json: ${e.message}`);
    return {};
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    errors.push('kallor/foton/bildtaggar.json måste vara ett JSON-objekt ({ "sökväg": [ ... ] }).');
    return {};
  }
  const normalized = {};
  for (const [file, list] of Object.entries(raw)) {
    if (!file || typeof file !== 'string' || file.includes('\\') || path.isAbsolute(file)) {
      errors.push(`bildtaggar.json: ogiltig relativ filsökväg "${file}".`);
      continue;
    }
    const absPath = path.resolve(REPO_ROOT, file);
    if (!fs.existsSync(absPath)) {
      errors.push(`bildtaggar.json refererar till saknad bildfil: ${file}`);
      continue;
    }
    if (!Array.isArray(list)) {
      errors.push(`bildtaggar.json: värdet för "${file}" måste vara en lista.`);
      continue;
    }
    const cleanList = [];
    list.forEach((t, idx) => {
      if (!t || typeof t !== 'object') {
        errors.push(`bildtaggar.json: ${file}[${idx}] måste vara ett objekt.`);
        return;
      }
      const { x, y, w, h } = t;
      const validNum = v => typeof v === 'number' && Number.isFinite(v);
      if (
        !validNum(x) || !validNum(y) || !validNum(w) || !validNum(h) ||
        x < 0 || x > 100 || y < 0 || y > 100 || w <= 0 || h <= 0 ||
        x + w > 100.5 || y + h > 100.5
      ) {
        errors.push(`bildtaggar.json: ${file}[${idx}] har ogiltiga procentkoordinater (x=${x}, y=${y}, w=${w}, h=${h}).`);
        return;
      }
      if (t.pid && !indis[t.pid]) {
        errors.push(`bildtaggar.json: ${file}[${idx}] pekar på saknad person ${t.pid}.`);
        return;
      }
      const cleanTag = {
        x: Number(x.toFixed(2)),
        y: Number(y.toFixed(2)),
        w: Number(w.toFixed(2)),
        h: Number(h.toFixed(2)),
        pid: t.pid || null
      };
      if (t.label && String(t.label).trim()) cleanTag.label = String(t.label).trim();
      if (t.note && String(t.note).trim()) cleanTag.note = String(t.note).trim();
      if (t.uncertain) cleanTag.uncertain = true;
      if (t.avatar) cleanTag.avatar = true;
      cleanList.push(cleanTag);
    });
    if (cleanList.length) normalized[file] = cleanList;
  }
  return normalized;
}

function extractYear(dateStr) {
  if (!dateStr) return null;
  const m = stripCalendarEscape(dateStr).match(/\b(1[5-9]\d{2}|20\d{2})\b/);
  return m ? Number(m[1]) : null;
}

function cleanGedcomName(raw) {
  return String(raw || '').replace(/\//g, '').replace(/\s+/g, ' ').trim();
}

function parseNameParts(raw) {
  const s = String(raw || '').trim();
  const m = s.match(/^(.*?)\/(.*?)\/(.*)$/);
  if (!m) {
    return { name: cleanGedcomName(s), givn: cleanGedcomName(s), surn: '' };
  }
  const givn = `${m[1]} ${m[3]}`.replace(/\s+/g, ' ').trim();
  const surn = m[2].replace(/\s+/g, ' ').trim();
  const name = [givn, surn].filter(Boolean).join(' ');
  return { name, givn, surn };
}

function parseGedcom(rawBytes) {
  const errors = [];

  // 1. UTF-8 without BOM check
  if (rawBytes.length >= 3 && rawBytes[0] === 0xef && rawBytes[1] === 0xbb && rawBytes[2] === 0xbf) {
    errors.push('GEDCOM-filen innehåller UTF-8 BOM (ska vara UTF-8 utan BOM).');
  }
  const text = rawBytes.toString('utf8');
  if (text.includes('\uFFFD')) {
    errors.push('GEDCOM-filen innehåller ogiltiga UTF-8-tecken (U+FFFD).');
  }

  // 2. CRLF check
  const withoutCrlf = text.replace(/\r\n/g, '');
  if (withoutCrlf.includes('\n') || withoutCrlf.includes('\r')) {
    errors.push('GEDCOM-filen innehåller radslut som inte är CRLF (\\r\\n).');
  }

  const lines = text.split(/\r\n/);
  // Allow single trailing empty line after final CRLF
  if (lines.length && lines[lines.length - 1] === '') lines.pop();

  let maxLineLen = 0;
  let badLines = 0;

  const records = [];
  const stack = [];
  const relFile = path.relative(DATA_ROOT, ACTIVE_GED_PATH);
  const fileLabel = (!relFile || relFile === '..' || relFile.startsWith('..' + path.sep) || path.isAbsolute(relFile))
    ? path.basename(ACTIVE_GED_PATH)
    : relFile.split(path.sep).join('/');
  let recordId = '';
  const definedXrefs = new Map();
  let continuedLine = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;
    if (line.length > maxLineLen) maxLineLen = line.length;
    if (line.length > 255) {
      errors.push(`Rad ${lineNo} är ${line.length} tecken (> 255).`);
    }
    const m = line.match(/^(\d+)\s+(?:(@[^@]+@)\s+)?([A-Za-z0-9_]+)(?:\s(.*))?$/);
    if (!m) {
      badLines++;
      errors.push(`Rad ${lineNo} har ogiltig GEDCOM-syntax: ${line.slice(0, 80)}`);
      continue;
    }
    const level = Number(m[1]);
    const xref = m[2] || '';
    const tag = m[3];
    const val = m[4] !== undefined ? m[4] : '';
    const node = { level, xref, tag, val, lineNo, children: [] };

    if (level === 0) recordId = xref;
    // Consecutive CONC/CONT lines all continue the nearest preceding non-continuation line.
    // Check before attaching nodes, because a misplaced continuation can still attach
    // to an existing ancestor in the structural parser below.
    if (tag === 'CONC' || tag === 'CONT') {
      const where = fileLabel + ':' + lineNo + (recordId ? ' ' + recordId : '');
      if (!continuedLine) {
        errors.push(where + ': ' + tag + ' har nivå ' + level + ', men saknar föregående rad att fortsätta (ingen förväntad nivå).');
      } else if (level !== continuedLine.level + 1) {
        errors.push(where + ': ' + tag + ' har nivå ' + level + ', förväntad nivå ' + (continuedLine.level + 1)
          + ' (fortsätter ' + continuedLine.tag + ' på nivå ' + continuedLine.level + ', rad ' + continuedLine.lineNo + ').');
      }
    } else {
      continuedLine = { level, tag, lineNo };
    }

    if (level === 0) {
      records.push(node);
      stack.length = 0;
      stack[0] = node;
      if (xref) {
        const firstLine = definedXrefs.get(xref);
        if (firstLine !== undefined) {
          errors.push(`${fileLabel}:${lineNo}: ID ${xref} är redan definierat på rad ${firstLine}. Varje post måste ha ett unikt ID. Om två parallella PR:er har gett nya poster samma ID: kör \`node scripts/numrera_om_krockande_id.mjs\` från datarepots rot efter rebase, om datarepot har det skriptet (det finns inte i motorn). Annars: numrera om PR:ens egna nya poster till lediga ID:n för hand och uppdatera alla referenser till dem. Ändra aldrig ID på poster som redan finns på main.`);
        } else {
          definedXrefs.set(xref, lineNo);
        }
      }
    } else {
      const parent = stack[level - 1];
      if (!parent) {
        badLines++;
        errors.push(`Rad ${lineNo} hoppar över nivå (level=${level}).`);
        continue;
      }
      parent.children.push(node);
      stack[level] = node;
      stack.length = level + 1;
    }
  }

  return { records, linesCount: lines.length, maxLineLen, badLines, errors };
}

function joinText(node) {
  let out = node.val || '';
  for (const ch of node.children) {
    if (ch.tag === 'CONT') out += '\n' + (ch.val || '');
    else if (ch.tag === 'CONC') out += (ch.val || '');
  }
  return out;
}

function childVal(node, tag) {
  const c = node.children.find(x => x.tag === tag);
  return c ? joinText(c) : '';
}

function formatSwedishTimestamp(date = new Date()) {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Stockholm',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(date);
  const get = t => (parts.find(p => p.type === t) || {}).value || '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
}

function buildTreeData(parsed, config) {
  const { records, errors } = parsed;

  const repoMap = new Map();
  const sourMap = new Map();
  const objeMap = new Map();
  const reportTexts = {};
  const indis = {};
  const fams = {};
  const indiOrder = [];
  const famOrder = [];
  let eventSours = 0;

  // First pass: index REPO, SOUR and top-level OBJE records
  for (const rec of records) {
    if (rec.tag === 'REPO' && rec.xref) {
      repoMap.set(rec.xref, {
        id: rec.xref,
        name: childVal(rec, 'NAME'),
        www: childVal(rec, 'WWW')
      });
    }
  }
  for (const rec of records) {
    if (rec.tag === 'SOUR' && rec.xref) {
      const textNodes = rec.children.filter(c => c.tag === 'TEXT');
      const txt = textNodes.length
        ? textNodes.map(joinText).join('\n')
        : childVal(rec, 'TITL');
      const repoRef = childVal(rec, 'REPO').trim();
      let repoName = '';
      if (repoRef && /^@[^@]+@$/.test(repoRef)) {
        const rr = repoMap.get(repoRef);
        if (!rr) {
          errors.push(`${rec.xref} pekar på saknat REPO-objekt ${repoRef} (rad ${rec.lineNo}).`);
        } else {
          repoName = rr.name || '';
        }
      }
      sourMap.set(rec.xref, { id: rec.xref, titl: childVal(rec, 'TITL'), text: txt, repo: repoName });
    } else if (rec.tag === 'OBJE' && rec.xref) {
      const fileNode = rec.children.find(c => c.tag === 'FILE');
      const file = fileNode ? fileNode.val.trim() : '';
      const form = fileNode ? childVal(fileNode, 'FORM') : childVal(rec, 'FORM');
      const title = childVal(rec, 'TITL');
      const url = childVal(rec, '_URL') || childVal(rec, 'WWW');
      const origText = childVal(rec, '_ORIG_TXT');
      const modernText = childVal(rec, '_MOD_TXT');
      const svText = childVal(rec, '_SV_TXT');
      objeMap.set(rec.xref, {
        file,
        form,
        title,
        ...(url ? { url } : {}),
        ...(origText ? { origText } : {}),
        ...(modernText ? { modernText } : {}),
        ...(svText ? { svText } : {})
      });
    }
  }

  function parseObjeNode(node, ownerId) {
    if (node.val && /^@[^@]+@$/.test(node.val.trim())) {
      const ref = node.val.trim();
      const target = objeMap.get(ref);
      if (!target) {
        errors.push(`${ownerId} pekar på saknat OBJE-objekt ${ref}.`);
        return null;
      }
      return { ...target };
    }
    const fileNode = node.children.find(c => c.tag === 'FILE');
    const file = fileNode ? fileNode.val.trim() : '';
    const form = fileNode ? childVal(fileNode, 'FORM') : childVal(node, 'FORM');
    const title = childVal(node, 'TITL');
    const url = childVal(node, '_URL') || childVal(node, 'WWW');
    const origText = childVal(node, '_ORIG_TXT');
    const modernText = childVal(node, '_MOD_TXT');
    const svText = childVal(node, '_SV_TXT');
    if (!file) {
      errors.push(`${ownerId} har OBJE utan 2 FILE (rad ${node.lineNo}).`);
      return null;
    }
    return {
      file,
      form,
      title,
      ...(url ? { url } : {}),
      ...(origText ? { origText } : {}),
      ...(modernText ? { modernText } : {}),
      ...(svText ? { svText } : {})
    };
  }

  function parseSourCitations(node, ownerId, isEventLevel = false) {
    const out = [];
    for (const sn of node.children.filter(c => c.tag === 'SOUR')) {
      const sv = sn.val.trim();
      const page = childVal(sn, 'PAGE');
      const quay = childVal(sn, 'QUAY').trim();
      if (quay && !/^[0-3]$/.test(quay)) {
        errors.push(`${ownerId} har ogiltigt QUAY-värde "${quay}" (rad ${sn.lineNo}; ska vara 0–3).`);
      }
      const dataNode = sn.children.find(c => c.tag === 'DATA');
      const dataText = dataNode ? childVal(dataNode, 'TEXT') : '';
      let baseText = '';
      if (/^@[^@]+@$/.test(sv)) {
        const srec = sourMap.get(sv);
        if (!srec) {
          errors.push(`${ownerId} pekar på saknad SOUR ${sv} (rad ${sn.lineNo}).`);
          continue;
        }
        baseText = isEventLevel ? (srec.titl || srec.text || sv) : (srec.text || srec.titl || sv);
      } else if (sv) {
        baseText = joinText(sn);
      }
      if (!baseText && !page && !dataText) continue;
      let formatted = baseText;
      if (page) formatted = formatted ? `${formatted} – ${page}` : page;
      if (dataText) formatted = formatted ? `${formatted} ("${dataText}")` : dataText;
      out.push(formatted);
      if (isEventLevel) eventSours++;
    }
    return out;
  }

  function collectMedia(node, ownerId, mediaArr, seenMedia) {
    for (const on of node.children.filter(c => c.tag === 'OBJE')) {
      const mObj = parseObjeNode(on, ownerId);
      if (!mObj) continue;
      if (!/^https?:\/\//i.test(mObj.file)) {
        const absPath = path.resolve(REPO_ROOT, mObj.file);
        if (!fs.existsSync(absPath)) {
          errors.push(`${ownerId} refererar till saknad bildfil: ${mObj.file}`);
        }
      }
      const key = `${mObj.file}|${mObj.title || ''}`;
      if (!seenMedia.has(key)) {
        seenMedia.add(key);
        mediaArr.push(mObj);
      }
    }
  }

  // Second pass: INDI and FAM
  for (const rec of records) {
    if (rec.tag === 'INDI' && rec.xref) {
      const id = rec.xref;
      const nameNodes = rec.children.filter(c => c.tag === 'NAME');
      let name = '';
      let givn = '';
      let surn = '';
      let nick = '';
      const alt = [];

      nameNodes.forEach((nn, idx) => {
        const parts = parseNameParts(nn.val);
        const subGivn = childVal(nn, 'GIVN');
        const subSurn = childVal(nn, 'SURN');
        const subNick = childVal(nn, 'NICK');
        if (idx === 0) {
          givn = subGivn || parts.givn;
          surn = subSurn || parts.surn;
          name = parts.name || [givn, surn].filter(Boolean).join(' ');
          if (subNick) nick = subNick;
        } else {
          const altStr = parts.name;
          if (altStr && altStr !== name && !alt.includes(altStr)) alt.push(altStr);
          if (!nick && subNick) nick = subNick;
        }
      });

      const sex = childVal(rec, 'SEX');
      const rawOrig = childVal(rec, '_ORIG').toUpperCase();
      const origin = rawOrig === 'AI_NEW'
        ? 'ai_new'
        : (rawOrig === 'AI_UPDATED'
          ? 'ai_updated'
          : (rawOrig === 'EXT_LEAD' ? 'ext_lead' : 'orig'));
      const refn = childVal(rec, 'REFN');
      const tags = rec.children.filter(c => c.tag === '_TAG').map(joinText).filter(Boolean);
      const milAkt = childVal(rec, '_MIL_AKT');
      const reports = [];
      for (const rn of rec.children.filter(c => c.tag === '_REPORT')) {
        const file = rn.val.trim();
        let title = childVal(rn, 'TITL');
        if (!file) {
          errors.push(`${id} har _REPORT utan filväg (rad ${rn.lineNo}).`);
          continue;
        }
        if (!/^https?:\/\//i.test(file)) {
          const absPath = path.resolve(REPO_ROOT, file);
          if (!fs.existsSync(absPath)) {
            errors.push(`${id} refererar till saknad rapportfil: ${file}`);
          } else if (/\.md$/i.test(file) && !reportTexts[file]) {
            reportTexts[file] = fs.readFileSync(absPath, 'utf8');
          }
          if (!title && /\.md$/i.test(file) && reportTexts[file]) {
            const h1Match = reportTexts[file].match(/^#\s+(.+)$/m);
            if (h1Match) title = h1Match[1].trim();
          }
        }
        reports.push({ file, title: title || path.basename(file) });
      }

      const birtNode = rec.children.find(c => c.tag === 'BIRT');
      const birtDate = birtNode ? childVal(birtNode, 'DATE') : '';
      const birtYear = extractYear(birtDate);
      const birtPlac = birtNode ? childVal(birtNode, 'PLAC') : '';

      const chrNode = rec.children.find(c => c.tag === 'CHR');
      const chrDate = chrNode ? childVal(chrNode, 'DATE') : '';

      const deatNode = rec.children.find(c => c.tag === 'DEAT');
      const deatDate = deatNode ? childVal(deatNode, 'DATE') : '';
      const deatYear = extractYear(deatDate);
      const deatPlac = deatNode ? childVal(deatNode, 'PLAC') : '';
      const deatCaus = deatNode ? childVal(deatNode, 'CAUS') : '';

      const buriNode = rec.children.find(c => c.tag === 'BURI');
      const buriDate = buriNode ? childVal(buriNode, 'DATE') : '';

      const occuItems = rec.children
        .filter(c => c.tag === 'OCCU')
        .map(n => {
          const val = joinText(n).trim();
          const date = childVal(n, 'DATE').trim();
          const plac = childVal(n, 'PLAC').trim();
          const note = childVal(n, 'NOTE').trim();
          const primRaw = childVal(n, '_PRIMARY').trim().toUpperCase();
          const primary = primRaw === 'Y' || primRaw === 'YES' || primRaw === '1' || primRaw === 'TRUE';
          return val ? {
            val,
            ...(date ? { date } : {}),
            ...(plac ? { plac } : {}),
            ...(note ? { note } : {}),
            ...(primary ? { primary: true } : {}),
          } : null;
        })
        .filter(Boolean);
      const occu = [...new Set(occuItems.map(o => o.val))].join('; ');
      const titlNode = rec.children.find(c => c.tag === 'TITL');
      const titl = titlNode ? joinText(titlNode).trim() : '';

      const resis = rec.children.filter(c => c.tag === 'RESI' && childVal(c, '_LEVEL').toLowerCase() !== 'context').map(n => childVal(n, 'PLAC') || joinText(n)).filter(Boolean);
      const resi = resis.join('; ');

      // Structured chronological life events (BIRT, CHR, CONF, EDUC, OCCU, RESI, EMIG, IMMI, WILL, PROB, RETI, EVEN, CENS, DEAT, BURI; MARR/ENGA/MARB/DIV added in post-pass)
      const events = [];
      const eventSourceTexts = [];
      const media = [];
      const seenMedia = new Set();
      let evSeq = 0;
      const pushEv = (kind, label, date, plac, detail, stage, minor = false, srcNode = null, context = false) => {
        if (!date && !plac && !detail) return;
        const sk = dateSortKey(date);
        const evCites = srcNode ? parseSourCitations(srcNode, id, true) : [];
        for (const ct of evCites) {
          if (!eventSourceTexts.includes(ct)) eventSourceTexts.push(ct);
        }
        if (srcNode) collectMedia(srcNode, id, media, seenMedia);
        events.push({
          kind,
          label,
          ...(date ? { date } : {}),
          ...(plac ? { plac } : {}),
          ...(detail ? { detail } : {}),
          ...(minor ? { minor: true } : {}),
          ...(context ? { context: true } : {}),
          ...(evCites.length ? { sources: evCites } : {}),
          _sk: sk,
          _st: stage,
          _seq: evSeq++
        });
      };

      if (birtNode) pushEv('BIRT', 'Födelse', birtDate, birtPlac, '', 10, false, birtNode);
      if (chrNode) pushEv('CHR', 'Dop', chrDate, childVal(chrNode, 'PLAC'), childVal(chrNode, 'NOTE'), 15, false, chrNode);
      for (const cn of rec.children.filter(c => c.tag === 'CONF')) {
        pushEv('CONF', 'Konfirmation', childVal(cn, 'DATE'), childVal(cn, 'PLAC'), childVal(cn, 'NOTE'), 25, false, cn);
      }
      for (const edn of rec.children.filter(c => c.tag === 'EDUC')) {
        const ev = joinText(edn);
        const enote = childVal(edn, 'NOTE');
        const elvl = childVal(edn, '_LEVEL').toLowerCase();
        pushEv('EDUC', ev || 'Utbildning', childVal(edn, 'DATE'), childVal(edn, 'PLAC'), enote, 30, elvl === 'detail' || elvl === 'minor', edn, elvl === 'context');
      }
      for (const on of rec.children.filter(c => c.tag === 'OCCU')) {
        const od = childVal(on, 'DATE');
        const op = childVal(on, 'PLAC');
        const ov = joinText(on);
        const onote = childVal(on, 'NOTE');
        const olvl = childVal(on, '_LEVEL').toLowerCase();
        if (od || op) pushEv('OCCU', 'Yrke', od, op, [ov, onote].filter(Boolean).join(' · '), 40, olvl === 'detail' || olvl === 'minor', on, olvl === 'context');
      }
      for (const rn of rec.children.filter(c => c.tag === 'RESI')) {
        const rd = childVal(rn, 'DATE');
        const rp = childVal(rn, 'PLAC');
        const rv = joinText(rn);
        const rnote = childVal(rn, 'NOTE');
        const rlvl = childVal(rn, '_LEVEL').toLowerCase();
        const plac = rp || rv;
        const det = [rp && rv && rv !== rp ? rv : '', rnote].filter(Boolean).join(' · ');
        pushEv('RESI', rd ? 'Bostad' : 'Hemort', rd, plac, det, 50, rlvl === 'detail' || rlvl === 'minor', rn, rlvl === 'context');
      }
      for (const en of rec.children.filter(c => c.tag === 'EMIG')) {
        pushEv('EMIG', 'Utvandring', childVal(en, 'DATE'), childVal(en, 'PLAC'), childVal(en, 'NOTE'), 65, false, en);
      }
      for (const imn of rec.children.filter(c => c.tag === 'IMMI')) {
        const imv = joinText(imn);
        pushEv('IMMI', imv || 'Återkomst / Invandring', childVal(imn, 'DATE'), childVal(imn, 'PLAC'), childVal(imn, 'NOTE'), 66, false, imn);
      }
      for (const wn of rec.children.filter(c => c.tag === 'WILL')) {
        const wv = joinText(wn);
        pushEv('WILL', wv || 'Testamente', childVal(wn, 'DATE'), childVal(wn, 'PLAC'), childVal(wn, 'NOTE'), 68, false, wn);
      }
      for (const pn of rec.children.filter(c => c.tag === 'PROB')) {
        const pv = joinText(pn);
        pushEv('PROB', pv || 'Bouppteckning', childVal(pn, 'DATE'), childVal(pn, 'PLAC'), childVal(pn, 'NOTE'), 70, false, pn);
      }
      for (const rtn of rec.children.filter(c => c.tag === 'RETI')) {
        const rtv = joinText(rtn);
        pushEv('RETI', rtv || 'Pensionering', childVal(rtn, 'DATE'), childVal(rtn, 'PLAC'), childVal(rtn, 'NOTE'), 72, false, rtn);
      }
      for (const evn of rec.children.filter(c => c.tag === 'EVEN')) {
        const evVal = joinText(evn);
        const evType = childVal(evn, 'TYPE');
        const evDate = childVal(evn, 'DATE');
        const evPlac = childVal(evn, 'PLAC');
        const evNote = childVal(evn, 'NOTE');
        const evLvl = childVal(evn, '_LEVEL').toLowerCase();
        const typeLabel = evType === 'Move' ? 'Flytt' : (evType || 'Händelse');
        const label = evVal || typeLabel;
        pushEv('EVEN', label, evDate, evPlac, evNote, 45, evLvl === 'detail' || evLvl === 'minor', evn, evLvl === 'context');
      }
      for (const csn of rec.children.filter(c => c.tag === 'CENS')) {
        const csVal = joinText(csn);
        const csType = childVal(csn, 'TYPE');
        const csDate = childVal(csn, 'DATE');
        const csPlac = childVal(csn, 'PLAC');
        const csNote = childVal(csn, 'NOTE');
        const label = csVal || csType || 'Husförhör / Mantalslängd';
        pushEv('CENS', label, csDate, csPlac, csNote, 52, true, csn);
      }
      if (deatNode) pushEv('DEAT', 'Död', deatDate, deatPlac, deatCaus ? `Orsak: ${deatCaus}` : '', 90, false, deatNode);
      if (buriNode) pushEv('BURI', 'Begravning', buriDate, childVal(buriNode, 'PLAC'), childVal(buriNode, 'NOTE'), 95, false, buriNode);

      const famcNode = rec.children.find(c => c.tag === 'FAMC');
      const famc = famcNode ? famcNode.val.trim() : '';
      const famsList = rec.children.filter(c => c.tag === 'FAMS').map(n => n.val.trim()).filter(Boolean);

      const notes = rec.children.filter(c => c.tag === 'NOTE').map(joinText).filter(s => s.length > 0);

      const sourceTexts = parseSourCitations(rec, id, false);
      for (const ct of eventSourceTexts) {
        if (!sourceTexts.includes(ct)) sourceTexts.push(ct);
      }

      collectMedia(rec, id, media, seenMedia);

      const slug = id.replace(/@/g, '');
      const indiObj = {
        id,
        slug,
        urlHash: `#person-${slug}`,
        name,
        givn,
        surn,
        ...(nick ? { nick } : {}),
        alt,
        sex,
        origin,
        refn,
        ...(tags.length ? { tags } : {}),
        ...(milAkt ? { milAkt } : {}),
        ...(reports.length ? { reports } : {}),
        birtDate,
        birtYear,
        birtPlac,
        chrDate,
        deatDate,
        deatYear,
        deatPlac,
        deatCaus,
        buriDate,
        occu,
        ...(occuItems.length ? { occus: occuItems } : {}),
        ...(titl ? { titl } : {}),
        resi,
        ...(events.length ? { events } : {}),
        famc,
        fams: famsList,
        notes,
        sourceTexts,
        ...(media.length ? { media } : {})
      };

      indis[id] = indiObj;
      indiOrder.push(id);
    } else if (rec.tag === 'FAM' && rec.xref) {
      const id = rec.xref;
      const husb = childVal(rec, 'HUSB').trim();
      const wife = childVal(rec, 'WIFE').trim();
      const chil = rec.children.filter(c => c.tag === 'CHIL').map(n => n.val.trim()).filter(Boolean);
      const marrNode = rec.children.find(c => c.tag === 'MARR');
      const marrDate = marrNode ? childVal(marrNode, 'DATE') : '';
      const marrYear = extractYear(marrDate);
      const marrPlac = marrNode ? childVal(marrNode, 'PLAC') : '';
      const marrNote = marrNode ? childVal(marrNode, 'NOTE') : '';
      const marrSources = marrNode ? parseSourCitations(marrNode, id, true) : [];
      const famEvents = [];
      for (const feTag of ['ENGA', 'MARB', 'DIV']) {
        for (const fn of rec.children.filter(c => c.tag === feTag)) {
          const fLvl = childVal(fn, '_LEVEL').toLowerCase();
          famEvents.push({
            kind: feTag,
            date: childVal(fn, 'DATE'),
            plac: childVal(fn, 'PLAC'),
            note: childVal(fn, 'NOTE'),
            minor: fLvl === 'detail' || fLvl === 'minor',
            context: fLvl === 'context',
            sources: parseSourCitations(fn, id, true)
          });
        }
      }
      const notes = rec.children.filter(c => c.tag === 'NOTE').map(joinText).filter(s => s.length > 0);

      fams[id] = { id, husb, wife, chil, marrDate, marrYear, marrPlac, notes, ...(marrNote ? { marrNote } : {}), ...(marrSources.length ? { marrSources } : {}), ...(famEvents.length ? { famEvents } : {}) };
      famOrder.push(id);
    }
  }

  // Post-pass: add MARR/ENGA/MARB/DIV events from FAMS to each spouse & sort each person's events chronologically
  for (const id of indiOrder) {
    const p = indis[id];
    const evList = p.events || [];
    for (const fid of (p.fams || [])) {
      const fm = fams[fid];
      if (!fm) continue;
      const spId = fm.husb === id ? fm.wife : fm.husb;
      const spName = spId && indis[spId] ? indis[spId].name : '';
      for (const fe of (fm.famEvents || [])) {
        const label = fe.kind === 'ENGA'
          ? (spName ? `Förlovning med ${spName}` : 'Förlovning')
          : fe.kind === 'MARB'
            ? (spName ? `Lysning med ${spName}` : 'Lysning')
            : (spName ? `Skilsmässa från ${spName}` : 'Skilsmässa');
        const st = fe.kind === 'ENGA' ? 48 : (fe.kind === 'MARB' ? 59 : 62);
        evList.push({
          kind: fe.kind,
          label,
          ...(fe.date ? { date: fe.date } : {}),
          ...(fe.plac ? { plac: fe.plac } : {}),
          ...(fe.note ? { detail: fe.note } : {}),
          ...(fe.minor ? { minor: true } : {}),
          ...(fe.context ? { context: true } : {}),
          ...(fe.sources && fe.sources.length ? { sources: fe.sources } : {}),
          _sk: dateSortKey(fe.date),
          _st: st,
          _seq: evList.length + 100
        });
        for (const ct of (fe.sources || [])) {
          if (!p.sourceTexts.includes(ct)) p.sourceTexts.push(ct);
        }
      }
      if (fm.marrDate || fm.marrPlac || spName) {
        evList.push({
          kind: 'MARR',
          label: spName ? `Vigsel med ${spName}` : 'Vigsel',
          ...(fm.marrDate ? { date: fm.marrDate } : {}),
          ...(fm.marrPlac ? { plac: fm.marrPlac } : {}),
          ...(fm.marrNote ? { detail: fm.marrNote } : {}),
          ...(fm.marrSources && fm.marrSources.length ? { sources: fm.marrSources } : {}),
          _sk: dateSortKey(fm.marrDate),
          _st: 60,
          _seq: evList.length + 100
        });
        for (const ct of (fm.marrSources || [])) {
          if (!p.sourceTexts.includes(ct)) p.sourceTexts.push(ct);
        }
      }
    }
    if (evList.length) {
      const birtSk = (evList.find(e => e.kind === 'BIRT' && e._sk) || {})._sk || null;
      const deatSk = (evList.find(e => e.kind === 'DEAT' && e._sk) || {})._sk || null;
      evList.sort((a, b) => {
        const eff = ev => {
          if (ev._sk !== null) return ev._sk;
          if (ev.kind === 'BIRT') return -1;
          if (ev.kind === 'CHR') return birtSk !== null ? birtSk + 1 : 0;
          if (ev.kind === 'DEAT') return 99990000;
          if (ev.kind === 'BURI') return deatSk !== null ? deatSk + 1 : 99990100;
          return deatSk !== null ? deatSk - 1 : 99980000; // Undated RESI/MARR/EVEN sit before dated DEAT (or at end if no DEAT)
        };
        const ka = eff(a);
        const kb = eff(b);
        if (ka !== kb) return ka - kb;
        if (a._st !== b._st) return a._st - b._st;
        return a._seq - b._seq;
      });
      p.events = evList.map(({ _sk, _st, _seq, ...clean }) => clean);
    }
  }

  const placeCoords = loadPlaceCoords(config);
  const photoTags = customGedcomPath ? {} : loadPhotoTags(indis, errors);

  // Also embed all kallor/*.md and rapporter/*.md so clicking any .md link in slakttrad.html renders formatted Markdown offline
  for (const dirName of ['kallor', 'rapporter']) {
    const absDir = path.join(REPO_ROOT, dirName);
    if (!fs.existsSync(absDir)) continue;
    for (const f of fs.readdirSync(absDir).filter(x => /\.md$/i.test(x)).sort()) {
      const relKey = `${dirName}/${f}`;
      if (!reportTexts[relKey]) {
        reportTexts[relKey] = fs.readFileSync(path.join(absDir, f), 'utf8');
      }
    }
  }

  // Strip internal-only FAM fields before emitting TREE_DATA
  for (const fid of famOrder) {
    delete fams[fid].marrNote;
    delete fams[fid].marrSources;
    delete fams[fid].famEvents;
  }

  // Referential & symmetry validation
  let dangling = 0;
  let asymSpouse = 0;
  let asymChild = 0;

  // Validate and collect ASSO references on INDI records
  for (const rec of records) {
    if (rec.tag === 'INDI' && rec.xref) {
      const assos = [];
      for (const an of rec.children.filter(c => c.tag === 'ASSO')) {
        const av = an.val.trim();
        if (/^@[^@]+@$/.test(av)) {
          if (!indis[av]) {
            dangling++;
            errors.push(`Bruten ASSO-referens: ${rec.xref} -> ${av} (rad ${an.lineNo})`);
          } else {
            const rela = childVal(an, 'RELA') || 'Kopplad person';
            assos.push({ id: av, rela });
          }
        }
      }
      if (assos.length && indis[rec.xref]) indis[rec.xref].assos = assos;
    }
  }

  // Validate top-level OBJE records are referenced at least once (INDI, FAM, SOUR or event)
  const referencedObje = new Set();
  const walkObjeRefs = (node) => {
    if (node.level >= 1 && node.tag === 'OBJE' && /^@[^@]+@$/.test((node.val || '').trim())) {
      referencedObje.add(node.val.trim());
    }
    for (const ch of (node.children || [])) walkObjeRefs(ch);
  };
  for (const rec of records) walkObjeRefs(rec);
  for (const oid of objeMap.keys()) {
    if (!referencedObje.has(oid)) {
      errors.push(`Orefererad toppnivå-OBJE: ${oid} används inte av någon post.`);
    }
  }

  for (const id of indiOrder) {
    const p = indis[id];
    if (p.famc) {
      const fm = fams[p.famc];
      if (!fm) {
        dangling++;
        errors.push(`Bruten FAMC-referens: ${id} -> ${p.famc}`);
      } else if (!fm.chil.includes(id)) {
        asymChild++;
        errors.push(`Asymmetrisk FAMC/CHIL: ${id} har FAMC ${p.famc}, men familjen saknar CHIL ${id}`);
      }
    }
    for (const fid of p.fams) {
      const fm = fams[fid];
      if (!fm) {
        dangling++;
        errors.push(`Bruten FAMS-referens: ${id} -> ${fid}`);
      } else if (fm.husb !== id && fm.wife !== id) {
        asymSpouse++;
        errors.push(`Asymmetrisk FAMS/HUSB/WIFE: ${id} har FAMS ${fid}, men familjen har inte ${id} som HUSB/WIFE`);
      }
    }
  }

  for (const fid of famOrder) {
    const fm = fams[fid];
    if (fm.husb) {
      if (!indis[fm.husb]) {
        dangling++;
        errors.push(`Bruten HUSB-referens: ${fid} -> ${fm.husb}`);
      } else if (!indis[fm.husb].fams.includes(fid)) {
        asymSpouse++;
        errors.push(`Asymmetrisk HUSB/FAMS: ${fid} har HUSB ${fm.husb}, som saknar FAMS ${fid}`);
      }
    }
    if (fm.wife) {
      if (!indis[fm.wife]) {
        dangling++;
        errors.push(`Bruten WIFE-referens: ${fid} -> ${fm.wife}`);
      } else if (!indis[fm.wife].fams.includes(fid)) {
        asymSpouse++;
        errors.push(`Asymmetrisk WIFE/FAMS: ${fid} har WIFE ${fm.wife}, som saknar FAMS ${fid}`);
      }
    }
    for (const cid of fm.chil) {
      if (!indis[cid]) {
        dangling++;
        errors.push(`Bruten CHIL-referens: ${fid} -> ${cid}`);
      } else if (indis[cid].famc !== fid) {
        asymChild++;
        errors.push(`Asymmetrisk CHIL/FAMC: ${fid} har CHIL ${cid}, men personen har FAMC=${indis[cid].famc || '(tom)'}`);
      }
    }
  }

  // Count ai_new ancestors reachable from key roots
  function countAiNewAncestors(rootId, maxGen = 12) {
    const seen = new Set();
    const aiSet = new Set();
    function walk(id, gen) {
      if (!id || !indis[id] || gen > maxGen || seen.has(id)) return;
      seen.add(id);
      if (indis[id].origin === 'ai_new') aiSet.add(id);
      const famc = indis[id].famc;
      if (famc && fams[famc]) {
        if (fams[famc].husb) walk(fams[famc].husb, gen + 1);
        if (fams[famc].wife) walk(fams[famc].wife, gen + 1);
      }
    }
    walk(rootId, 0);
    return aiSet.size;
  }

  const now = new Date();
  const roots = (config.roots || []).map(r => {
    const ai = countAiNewAncestors(r.id);
    const label = (ai === 0 && r.labelZeroAi)
      ? r.labelZeroAi
      : (r.labelTemplate ? r.labelTemplate.replace(/\{ai\}/g, String(ai)) : (r.label || r.displayName || r.id));
    const entry = {
      label,
      displayName: r.displayName || r.id,
      id: r.id
    };
    if (r.centerLabel) entry.centerLabel = r.centerLabel;
    if (r.centerSub) entry.centerSub = r.centerSub;
    if (Array.isArray(r.branchLabels)) entry.branchLabels = r.branchLabels;
    return entry;
  });

  const meta = {
    schemaVersion: config.schemaVersion || 1,
    title: config.title || DEFAULT_SITE_CONFIG.title,
    subtitle: config.subtitle || DEFAULT_SITE_CONFIG.subtitle,
    timelineSubtitle: config.timelineSubtitle || '',
    gallerySubtitle: config.gallerySubtitle || '',
    defaultHomeId: config.defaultHomeId || (roots[0] ? roots[0].id : ''),
    updatedAt: formatSwedishTimestamp(now),
    updatedIso: now.toISOString(),
    roots
  };

  const uniqueObjeFiles = new Set();
  for (const p of Object.values(indis)) {
    for (const m of (p.media || [])) {
      if (m.file) uniqueObjeFiles.add(m.file);
    }
  }

  const photoTagCount = Object.values(photoTags).reduce((acc, list) => acc + list.length, 0);

  const stats = {
    indis: indiOrder.length,
    fams: famOrder.length,
    sours: sourMap.size,
    repos: repoMap.size,
    objeRecs: objeMap.size,
    eventSours,
    aiNew: Object.values(indis).filter(p => p.origin === 'ai_new').length,
    aiUpdated: Object.values(indis).filter(p => p.origin === 'ai_updated').length,
    extLead: Object.values(indis).filter(p => p.origin === 'ext_lead').length,
    mediaCount: Object.values(indis).reduce((acc, p) => acc + (p.media ? p.media.length : 0), 0),
    uniqueObje: uniqueObjeFiles.size,
    photoTags: photoTagCount,
    photoTagFiles: Object.keys(photoTags).length,
    dangling,
    asymSpouse,
    asymChild
  };

  return {
    treeData: {
      schemaVersion: config.schemaVersion || 1,
      meta,
      indis,
      fams,
      reportTexts,
      placeCoords,
      mapParishes: config.mapParishes || [],
      regionLabels: config.regionLabels || [],
      photoTags
    },
    stats
  };
}

function cleanInlineMarkdown(text) {
  return String(text || '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseTodoItemLine(rawItem, indis, errors, sectionLabel) {
  const personIds = [];
  for (const pm of rawItem.matchAll(/@I\d+@/g)) {
    const pid = pm[0];
    if (!personIds.includes(pid)) personIds.push(pid);
  }
  for (const pid of personIds) {
    if (!indis[pid]) {
      errors.push(`TODO.md ("${sectionLabel}"): ogiltigt person-ID ${pid} saknas i GEDCOM.`);
    }
  }

  let title = '';
  let detail = '';
  const boldColon = rawItem.match(/^\*\*(.+?)\*\*\s*:?\s*(.*)$/);
  if (boldColon) {
    title = boldColon[1].replace(/:+\s*$/, '').trim();
    detail = boldColon[2].replace(/^[–—-]\s*/, '').trim();
  } else {
    const sep = rawItem.match(/^(.+?):\s+(.+)$/);
    if (sep) {
      title = sep[1].trim();
      detail = sep[2].trim();
    } else {
      title = rawItem.trim();
    }
  }

  // Strip ID tokens (including ranges like @I1@–@I2@) and empty parentheses from the human-readable title.
  title = cleanInlineMarkdown(title)
    .replace(/@I\d+@(?:\s*[/,&–—-]\s*@I\d+@)*/g, '')
    .replace(/\(\s*[,;/&\s–—-]*\)/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.:;!?])/g, '$1')
    .trim();

  // Detect leading urgent/time-critical prefix such as [TIDSKRITISKT t.o.m. 2027-01-02 – ...]
  let urgent = false;
  let urgentBadge = '';
  const urgentMatch = title.match(/^\[(TIDSKRITISKT|BRÅDSKANDE)(?:\s+([^\]]+))?\]\s*(.*)$/i);
  if (urgentMatch) {
    urgent = true;
    const rawDetailBadge = (urgentMatch[2] || '').replace(/^[–—-]\s*/, '').trim();
    const restTitle = (urgentMatch[3] || '').replace(/^[:–—-]\s*/, '').trim();
    if (restTitle) {
      urgentBadge = rawDetailBadge || 'Tidskritiskt';
      title = restTitle;
    } else {
      urgentBadge = 'Tidskritiskt';
      title = rawDetailBadge || urgentMatch[1];
    }
  }

  detail = cleanInlineMarkdown(detail)
    .replace(/,\s*föräldrar\s+@I\d+@(?:\s*[/,&]\s*@I\d+@)*/gi, '')
    .replace(/\(\s*(?:föräldrar\s+)?@I\d+@(?:\s*[/,&]\s*@I\d+@)*\s*\)/gi, '')
    .replace(/@I\d+@(?:\s*[/,&–—-]\s*@I\d+@)*/g, '')
    .replace(/\(\s*[,;/&\s–—-]*\)/g, '')
    .replace(/,\s*\)/g, ')')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.:;!?])/g, '$1')
    .trim();

  // Keep only the concrete action sentence when an explicit "Nästa:" / "Nästa steg:" / "Gör:" marker is present.
  const actionMatch = detail.match(/(?:^|[.!?]\s+)(?:Nästa(?:\s+steg)?|Gör)\s*:\s*(.+)$/i);
  if (actionMatch && actionMatch[1]) {
    const act = actionMatch[1].trim();
    detail = act ? act.charAt(0).toUpperCase() + act.slice(1) : '';
  }

  const item = { title, detail, personIds };
  if (urgent) {
    item.urgent = true;
    item.urgentBadge = urgentBadge;
  }
  return item;
}

function stripResolvedParens(text) {
  return String(text || '').replace(/\([^)]*\b(?:l[öo]st|klar[at]?|avf[öo]rd|verifierad[e]?)\b[^)]*\)/gi, '');
}

function collectValidPersonIds(text, indis) {
  const found = [];
  const add = pid => {
    if (indis[pid] && !found.includes(pid)) found.push(pid);
  };
  const src = String(text || '');
  for (const rm of src.matchAll(/@I(\d+)@\s*[`*]*\s*[–—-]\s*[`*]*\s*@I(\d+)@/g)) {
    const start = Number(rm[1]);
    const end = Number(rm[2]);
    if (end > start && end - start <= 25) {
      for (let n = start; n <= end; n++) add(`@I${n}@`);
    }
  }
  for (const pm of src.matchAll(/@I\d+@/g)) add(pm[0]);
  return found;
}

function extractTodoPersonIds(rawItem, indis) {
  const bold = String(rawItem || '').match(/^\*\*(.+?)\*\*\s*:?\s*(.*)$/);
  if (bold) {
    const fromTitle = collectValidPersonIds(stripResolvedParens(bold[1]), indis);
    if (fromTitle.length) return fromTitle;
    return collectValidPersonIds(stripResolvedParens(bold[2]), indis);
  }
  return collectValidPersonIds(stripResolvedParens(rawItem), indis);
}

function parseNextStepsFromTodo(todoPath, indis, errors, warnings) {
  if (!todoPath || !fs.existsSync(todoPath)) {
    return { foundSection: false, items: [], manualItems: [], openTodos: {} };
  }
  const raw = fs.readFileSync(todoPath, 'utf8').replace(/^\ufeff/, '');
  const lines = raw.split(/\r?\n/);
  let activeMode = null; // 'agent' | 'manual' | null
  let foundSection = false;
  let expectedCount = 5;
  let currentSection = '';
  let inDetails = false;
  let skipTodoSection = false;
  const openLines = [];
  const manualLines = [];
  const openTodos = {};
  const seenTodoKeys = new Map();

  for (const line of lines) {
    if (/<details\b/i.test(line)) {
      inDetails = true;
      continue;
    }
    if (/<\/details>/i.test(line)) {
      inDetails = false;
      continue;
    }
    if (/^---\s*$/.test(line)) {
      activeMode = null;
      continue;
    }
    const secMatch = line.match(/^##\s+(.+)$/);
    if (secMatch) {
      currentSection = secMatch[1].trim();
      skipTodoSection = /\b(?:UI-|funktionsid[eé]|teknisk[a]?|metodikf[öo]rslag)\b/i.test(currentSection);
      const agentMatch = line.match(/^##\s+(?:Topp\s*(\d+)\s*[–—-]\s*)?Nästa steg\b/i);
      if (agentMatch) {
        activeMode = 'agent';
        foundSection = true;
        expectedCount = Number(agentMatch[1]) || 5;
        continue;
      }
      if (/^##\s+(?:Kräver mänsklig insats|Fysiska arkiv|Manuella uppgifter|Tidskritiska fönster)\b/i.test(line)) {
        activeMode = 'manual';
        continue;
      }
      activeMode = null;
      continue;
    }
    const m = line.match(/^\s*-\s+\[\s\]\s+(.+)$/);
    if (!m) continue;
    const rawItem = m[1].trim();
    if (activeMode === 'agent') openLines.push(rawItem);
    else if (activeMode === 'manual') manualLines.push(rawItem);

    if (!inDetails && !skipTodoSection) {
      const pids = extractTodoPersonIds(rawItem, indis);
      if (pids.length) {
        const parsedItem = parseTodoItemLine(rawItem, indis, [], currentSection || 'TODO');
        const dedupKey = (parsedItem.title || parsedItem.detail || rawItem).trim().toLowerCase();
        const entry = {
          title: parsedItem.title,
          detail: parsedItem.detail,
          section: currentSection || 'TODO',
          ...(parsedItem.urgent ? { urgent: true, urgentBadge: parsedItem.urgentBadge } : {}),
        };
        for (const pid of pids) {
          if (!seenTodoKeys.has(pid)) seenTodoKeys.set(pid, new Set());
          const seen = seenTodoKeys.get(pid);
          if (seen.has(dedupKey)) continue;
          seen.add(dedupKey);
          if (!openTodos[pid]) openTodos[pid] = [];
          openTodos[pid].push(entry);
        }
      }
    }
  }

  const items = foundSection
    ? openLines.map(rawItem => parseTodoItemLine(rawItem, indis, errors, 'Nästa steg'))
    : [];
  const manualItems = manualLines.map(rawItem =>
    parseTodoItemLine(rawItem, indis, errors, 'Kräver mänsklig insats')
  );

  if (foundSection && openLines.length !== expectedCount) {
    warnings.push(
      `TODO.md ("Nästa steg") har ${openLines.length} öppna punkt(er) (rekommenderat: ${expectedCount}). Uppdatera listan i TODO.md.`
    );
  }

  return { foundSection, items: items.slice(0, 5), manualItems, openTodos };
}

function validateRepoHygiene(stats, config) {
  const errors = [];
  const readmePath = path.join(REPO_ROOT, 'README.md');
  const readme = fs.existsSync(readmePath) ? fs.readFileSync(readmePath, 'utf8') : '';
  // A data repository may generate its README source list and database counter after merge.
  // With the marker <!-- readme:genererad -->, source documents are listed by the generator
  // (for example in KALLFORTECKNING.md, linked from README.md) and the database counter is
  // maintained by the generator, so neither is checked against README.md here.
  const generatedReadme = readme.includes('<!-- readme:genererad -->');

  // 1. Protected original files (from slakt.config.json) must exist and remain unmodified in git
  const protectedFiles = config.protectedFiles || [];
  for (const pf of protectedFiles) {
    if (!fs.existsSync(path.join(REPO_ROOT, pf))) {
      errors.push(`Skyddad originalfil saknas: ${pf}`);
    }
  }
  if (protectedFiles.length > 0 && fs.existsSync(path.join(REPO_ROOT, '.git'))) {
    try {
      const diffOut = execFileSync('git', ['diff', '--name-only', 'HEAD', '--', ...protectedFiles], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore']
      }).trim();
      if (diffOut) {
        for (const f of diffOut.split(/\r?\n/).filter(Boolean)) {
          errors.push(`Skyddad originalfil har ändrats (förbjudet enligt AGENTS.md regel 3): ${f}`);
        }
      }
    } catch {
      // Ignore if git is unavailable in minimal environments
    }
  }

  // 2. No stray .html files in repo root (only slakttrad.html allowed)
  const rootEntries = fs.readdirSync(REPO_ROOT, { withFileTypes: true });
  for (const ent of rootEntries) {
    if (ent.isFile() && /\.html?$/i.test(ent.name) && ent.name !== 'slakttrad.html') {
      errors.push(`Lös HTML-fil i repots rot: ${ent.name} (flytta till sidoprojekt/<namn>/ eller exporter/ enligt AGENTS.md regel 2).`);
    }
  }

  // Helper: check GFM table column symmetry in a markdown file
  const checkGfmTables = (relPath, text) => {
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    const isSep = l => /^\s*\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/.test(l);
    const countCols = l => l.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).length;
    for (let i = 0; i < lines.length - 1; i++) {
      if (lines[i].includes('|') && isSep(lines[i + 1])) {
        const expectedCols = countCols(lines[i]);
        const sepCols = countCols(lines[i + 1]);
        if (sepCols !== expectedCols) {
          errors.push(`${relPath} rad ${i + 2}: trasig GFM-tabellseparator (${sepCols} kolumner, förväntade ${expectedCols}).`);
        }
        let j = i + 2;
        while (j < lines.length && lines[j].trim() && lines[j].includes('|')) {
          const rowCols = countCols(lines[j]);
          if (rowCols !== expectedCols) {
            errors.push(`${relPath} rad ${j + 1}: GFM-tabellrad har ${rowCols} kolumner, förväntade ${expectedCols} (kontrollera oescapade |-tecken).`);
          }
          j++;
        }
        i = j;
      }
    }
  };

  // 3. Check kallor/*.md: linked in README, embedded images exist, no unembedded bilder/*.png refs, valid GFM tables
  const kallorDir = path.join(REPO_ROOT, 'kallor');
  if (fs.existsSync(kallorDir)) {
    const mdFiles = fs.readdirSync(kallorDir).filter(f => /\.md$/i.test(f)).sort();
    const mdContents = new Map();
    const allEmbeddedImgs = new Set();
    for (const f of mdFiles) {
      const content = fs.readFileSync(path.join(kallorDir, f), 'utf8');
      mdContents.set(f, content);
      for (const m of content.matchAll(/!\[[^\]]*\]\((bilder\/[^)\s]+)\)/g)) {
        allEmbeddedImgs.add(m[1]);
      }
    }
    for (const f of mdFiles) {
      const rel = `kallor/${f}`;
      const content = mdContents.get(f);
      if (!generatedReadme && readme && !readme.includes(rel)) {
        errors.push(`Källdokumentet ${rel} saknas som länk i README.md (enligt AGENTS.md regel 4c).`);
      }
      for (const m of content.matchAll(/!\[[^\]]*\]\(((?:bilder|dokument|foton)\/[^)\s]+)\)/g)) {
        const imgRel = m[1];
        if (!fs.existsSync(path.join(kallorDir, imgRel))) {
          errors.push(`${rel} bäddar in saknad bildfil: kallor/${imgRel}`);
        }
      }
      // Flag any bare image paths (kallor/bilder/foo.png or bilder/foo.png) that are never embedded in ANY kallor/*.md
      const reportedHere = new Set();
      for (const m of content.matchAll(/(?:kallor\/)?(bilder\/[A-Za-z0-9_.\-]+\.(?:png|jpe?g|webp))/gi)) {
        const imgRel = m[1];
        if (!allEmbeddedImgs.has(imgRel) && !reportedHere.has(imgRel)) {
          errors.push(`${rel} refererar till ${imgRel} utan att bilden är inbäddad med ![](${imgRel}) i något källdokument (AGENTS.md regel 4c).`);
          reportedHere.add(imgRel);
        }
      }
      checkGfmTables(rel, content);
    }
  }

  // 4. Check rapporter/*.md and *.pdf: linked in README, valid GFM tables, no non-report links under Rapporter in README
  const rappDir = path.join(REPO_ROOT, 'rapporter');
  if (fs.existsSync(rappDir)) {
    const rFiles = fs.readdirSync(rappDir).filter(f => /\.(md|pdf)$/i.test(f)).sort();
    for (const f of rFiles) {
      const rel = `rapporter/${f}`;
      if (readme && !readme.includes(rel)) {
        errors.push(`Rapporten ${rel} saknas som länk i README.md (enligt AGENTS.md regel 4f).`);
      }
      if (/\.md$/i.test(f)) {
        checkGfmTables(rel, fs.readFileSync(path.join(rappDir, f), 'utf8'));
      }
    }
  }

  if (readme) {
    const repSecMatch = readme.match(/## Rapporter och biografier([\s\S]*?)(?=\n## |\n---|$)/);
    if (repSecMatch) {
      const repSec = repSecMatch[1];
      for (const m of repSec.matchAll(/\]\(([^)\s]+)\)/g)) {
        const target = m[1];
        if (/^(karta|sidoprojekt)\//i.test(target) || /\.html?$/i.test(target)) {
          errors.push(`README.md under "## Rapporter och biografier" innehåller icke-rapportlänk: ${target} (AGENTS.md regel 2).`);
        }
      }
    }

    // 5. Verify README.md database counter matches actual GEDCOM stats
    const cntM = generatedReadme ? null : readme.match(/gedcom\/Slakttrad_sammanfogat\.ged`[^(\n]*\((\d+)\s+personer,\s+(\d+)\s+familjer,\s+(\d+)\s+källposter\s+och\s+(\d+)\s+unika/);
    if (cntM) {
      const [, rIndis, rFams, rSours, rObje] = cntM.map(Number);
      if (rIndis !== stats.indis || rFams !== stats.fams || rSours !== stats.sours || rObje !== stats.uniqueObje) {
        errors.push(
          `Databasräknaren i README.md är i osynk: README anger (${rIndis} pers, ${rFams} fam, ${rSours} källor, ${rObje} unika OBJE) ` +
          `men GEDCOM har (${stats.indis} pers, ${stats.fams} fam, ${stats.sours} källor, ${stats.uniqueObje} unika OBJE).`
        );
      }
    }
  }

  // 6. Check FORSKNINGSLOGG.md index & loggar/*.md branch logs
  const logIndexPath = path.join(REPO_ROOT, 'FORSKNINGSLOGG.md');
  const logIndexText = fs.existsSync(logIndexPath) ? fs.readFileSync(logIndexPath, 'utf8') : '';
  if (logIndexText) {
    checkGfmTables('FORSKNINGSLOGG.md', logIndexText);
    const indexLines = logIndexText.replace(/\r\n/g, '\n').split('\n').length;
    if (indexLines > 120) {
      errors.push(`FORSKNINGSLOGG.md är ${indexLines} rader (> 120): den ska vara ett kort index — lägg detaljerade sökloggar i loggar/<Gren>.md (AGENTS.md regel 4b).`);
    }
  }
  // Separata sammanfattningar kan registrera nya grenloggar utan att den gemensamma indexfilen ändras.
  const registeredLogs = new Set();
  // Endast filändelsen .md är oberoende av versaler och gemener.
  const normLog = p => p.replace(/\.md$/i, '.md');
  const summaryDir = path.join(REPO_ROOT, 'forskningslogg', 'inlagg');
  if (fs.existsSync(summaryDir)) {
    for (const f of fs.readdirSync(summaryDir).filter(f => /\.md$/i.test(f))) {
      const text = fs.readFileSync(path.join(summaryDir, f), 'utf8');
      for (const line of text.split(/\r?\n/)) {
        const heading = line.trim();
        const plain = heading.match(/^## (loggar\/[^/\\\[\]]+\.md)$/i);
        if (plain) {
          registeredLogs.add(normLog(plain[1]));
          continue;
        }
        const linked = heading.match(/^## \[(loggar\/[^/\\\[\]]+\.md)\]\(([^()\s]+)\)$/i);
        if (linked && (normLog(linked[2]) === '../../' + normLog(linked[1]) || normLog(linked[2]) === normLog(linked[1]))) {
          registeredLogs.add(normLog(linked[1]));
        }
      }
    }
  }
  const loggarDir = path.join(REPO_ROOT, 'loggar');
  if (fs.existsSync(loggarDir)) {
    const logFiles = fs.readdirSync(loggarDir).filter(f => /\.md$/i.test(f)).sort();
    for (const f of logFiles) {
      const rel = `loggar/${f}`;
      if (logIndexText && !logIndexText.includes(rel) && !registeredLogs.has(normLog(rel))) {
        errors.push(`Grenloggen ${rel} saknas i forskningsindexet: länka den i FORSKNINGSLOGG.md eller registrera den med rubriken ## loggar/<Gren>.md i en fil under forskningslogg/inlagg/ (AGENTS.md regel 4b).`);
      }
      checkGfmTables(rel, fs.readFileSync(path.join(loggarDir, f), 'utf8'));
    }
  }

  return errors;
}

function checkLargeSourcePngs(bilderDir) {
  if (!bilderDir || !fs.existsSync(bilderDir)) return;
  const large = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile() && path.extname(ent.name).toLowerCase() === '.png') {
        const size = fs.statSync(full).size;
        if (size > PNG_WARN_BYTES) large.push({ full, size });
      }
    }
  };
  walk(bilderDir);
  if (!large.length) return;
  large.sort((a, b) => b.size - a.size);
  const fmtMB = bytes => (bytes / (1024 * 1024)).toFixed(2).replace('.', ',') + ' MB';
  const toDisplay = full => {
    const rel = path.relative(REPO_ROOT, full);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return rel.split(path.sep).join('/');
    return path.basename(full);
  };
  const relDir = path.relative(REPO_ROOT, bilderDir);
  const displayDir = (relDir && !relDir.startsWith('..') && !path.isAbsolute(relDir))
    ? relDir.split(path.sep).join('/') + '/'
    : bilderDir;
  console.warn(`VARNING: ${large.length} PNG-skärmdump(ar) i ${displayDir} över 1,00 MB (spara gärna nya skärmdumpar som WebP eller skarp JPEG ~0,85 för att bromsa repots tillväxt):`);
  for (const { full, size } of large.slice(0, 15)) {
    console.warn(`  - ${toDisplay(full)} (${fmtMB(size)})`);
  }
  if (large.length > 15) {
    console.warn(`  ... och ${large.length - 15} till`);
  }
  if (process.env.GITHUB_ACTIONS === 'true') {
    for (const { full, size } of large) {
      const rel = toDisplay(full);
      console.log(`::warning file=${rel},title=Stor PNG i kallor/bilder::${rel} är ${fmtMB(size)} (> 1,00 MB). Spara gärna nya skärmdumpar som WebP eller skarp JPEG (~0,85).`);
    }
  }
}

function runLintAndAudit(parsed, treeData, config, dataRoot) {
  const lintOpts = {
    dataRoot,
    ...(typeof customKallorWarnMB === 'number' && Number.isFinite(customKallorWarnMB) && customKallorWarnMB > 0
      ? { kallorWarnMB: customKallorWarnMB }
      : {}),
  };
  const lintRes = lintGedcom(parsed.records, treeData, config, lintOpts);
  const audit = buildSourceAudit(parsed.records, treeData, config);
  console.log(
    `GEDCOM lint: ${lintRes.active.length} varning(ar) (kvitterade=${lintRes.suppressed.length}) | ` +
    `Käll-audit: BIRT 2 SOUR=${audit.birtWithSour}/${audit.birtTotal}, MARR 2 SOUR=${audit.marrWithSour}/${audit.marrTotal}`
  );
  for (const w of lintRes.active.slice(0, 25)) {
    console.warn(`  [${w.code}] ${w.id}: ${w.message}`);
  }
  if (lintRes.active.length > 25) {
    console.warn(`  ... och ${lintRes.active.length - 25} till`);
  }
  if (auditOutPath) {
    fs.mkdirSync(path.dirname(auditOutPath), { recursive: true });
    fs.writeFileSync(auditOutPath, formatAuditMarkdown(audit, lintRes), 'utf8');
    console.log(`Skrev käll-audit & linterrapport: ${auditOutPath}`);
  }
}

function main() {
  if (customGedcomPath && !checkOnly) {
    console.error('--gedcom=<fil> får enbart användas tillsammans med --check.');
    process.exit(1);
  }
  const configErrors = [];
  const config = loadSiteConfig(configErrors);
  const rawBytes = fs.readFileSync(ACTIVE_GED_PATH);
  const parsed = parseGedcom(rawBytes);
  const { treeData, stats } = buildTreeData(parsed, config);

  console.log(
    `GEDCOM validering: indis=${stats.indis} fams=${stats.fams} sours=${stats.sours} repos=${stats.repos} objeRecs=${stats.objeRecs} eventSours=${stats.eventSours} ` +
    `ai_new=${stats.aiNew} ai_updated=${stats.aiUpdated} ext_lead=${stats.extLead} media=${stats.mediaCount} (unika=${stats.uniqueObje}) photoTags=${stats.photoTags} (${stats.photoTagFiles} filer) ` +
    `lines=${parsed.linesCount} maxLineLen=${parsed.maxLineLen} ` +
    `badLines=${parsed.badLines} dangling=${stats.dangling} ` +
    `asymSpouse=${stats.asymSpouse} asymChild=${stats.asymChild}`
  );

  const todoErrors = [];
  const todoWarnings = [];
  const activeTodoPath = customTodoPath || (customGedcomPath ? null : path.join(DATA_ROOT, 'TODO.md'));
  const nextStepsRes = parseNextStepsFromTodo(activeTodoPath, treeData.indis, todoErrors, todoWarnings);
  treeData.nextSteps = nextStepsRes.items;
  treeData.manualNextSteps = nextStepsRes.manualItems || [];
  treeData.openTodos = nextStepsRes.openTodos || {};
  if (todoWarnings.length > 0) {
    for (const tw of todoWarnings) {
      console.warn(`VARNING: ${tw}`);
      if (process.env.GITHUB_ACTIONS === 'true') {
        console.log(`::warning file=TODO.md,title=Nästa steg (Topp 5)::${tw}`);
      }
    }
  }

  // Fixture-läge (--check --gedcom=<fil>): validera enbart GEDCOM (+ ev. --config=/--todo=) utan repohygien eller HTML-skrivning
  if (customGedcomPath) {
    if (configErrors.length > 0 || parsed.errors.length > 0 || todoErrors.length > 0) {
      if (configErrors.length > 0) {
        console.error('\nFEL I KONFIGURATION:');
        for (const err of configErrors) console.error('  - ' + err);
      }
      if (parsed.errors.length > 0) {
        console.error('\nFEL I GEDCOM:');
        for (const err of parsed.errors) console.error('  - ' + err);
      }
      if (todoErrors.length > 0) {
        console.error('\nFEL I TODO.md:');
        for (const err of todoErrors) console.error('  - ' + err);
      }
      process.exit(1);
    }
    if (customBilderDir) checkLargeSourcePngs(customBilderDir);
    if (runLintInFixture) {
      try {
        runLintAndAudit(parsed, treeData, config, customGedcomPath ? path.dirname(customGedcomPath) : DATA_ROOT);
      } catch (e) {
        console.warn('VARNING: GEDCOM-lintern/auditen avbröts:', e.message);
      }
    }
    console.log(`GEDCOM fixture OK (--check --gedcom)${nextStepsRes.foundSection ? ` [nextSteps=${treeData.nextSteps.length}]` : ''}${treeData.manualNextSteps.length ? ` [manualNextSteps=${treeData.manualNextSteps.length}]` : ''}.`);
    return;
  }

  // Storlekskontroll av foton i kallor/foton/ (issue #4): varning > 1 MB, fel > 1,5 MB.
  // Körs här så att den befintliga workflowen validate.yml stoppar PR:er med för stora foton.
  let photoSizeFailed = false;
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'check_foto_storlek.mjs'), `--root=${DATA_ROOT}`], {
      cwd: DATA_ROOT,
      stdio: 'inherit',
    });
  } catch {
    photoSizeFailed = true;
  }

  // Mjuk varning (icke-fatal) för stora PNG-skärmdumpar (> 1 MB) i kallor/bilder/.
  checkLargeSourcePngs(customBilderDir || path.join(REPO_ROOT, 'kallor', 'bilder'));

  // Semantisk/biologisk GEDCOM-linter + käll-audit (alltid mjuka varningar, aldrig exit 1).
  try {
    runLintAndAudit(parsed, treeData, config, DATA_ROOT);
  } catch (e) {
    console.warn('VARNING: GEDCOM-lintern/auditen avbröts:', e.message);
  }

  const hygieneErrors = validateRepoHygiene(stats, config);
  if (configErrors.length > 0 || parsed.errors.length > 0 || todoErrors.length > 0 || hygieneErrors.length > 0 || photoSizeFailed) {
    if (configErrors.length > 0) {
      console.error('\nFEL I KONFIGURATION:');
      for (const err of configErrors) console.error('  - ' + err);
    }
    if (parsed.errors.length > 0) {
      console.error('\nFEL I GEDCOM:');
      for (const err of parsed.errors) console.error('  - ' + err);
    }
    if (todoErrors.length > 0) {
      console.error('\nFEL I TODO.md:');
      for (const err of todoErrors) console.error('  - ' + err);
    }
    if (hygieneErrors.length > 0) {
      console.error('\nFEL I REPOHYGIEN / DOKUMENTATION (AGENTS.md):');
      for (const err of hygieneErrors) console.error('  - ' + err);
    }
    process.exit(1);
  }

  // Validate web/ source files and JS syntax
  for (const [label, p] of [['web/index.html', WEB_INDEX_PATH], ['web/styles.css', WEB_CSS_PATH], ['web/app.js', WEB_APP_PATH], ['web/chat.js', WEB_CHAT_JS_PATH], ['web/chat.css', WEB_CHAT_CSS_PATH]]) {
    if (!fs.existsSync(p)) {
      console.error(`Saknar källfil för webbappen: ${label}`);
      process.exit(1);
    }
  }
  const appJs = fs.readFileSync(WEB_APP_PATH, 'utf8');
  try {
    new Function(appJs);
  } catch (e) {
    console.error('JavaScript-syntaxfel i web/app.js:', e.message);
    process.exit(1);
  }
  const chatJs = fs.readFileSync(WEB_CHAT_JS_PATH, 'utf8');
  try {
    new Function(chatJs);
  } catch (e) {
    console.error('JavaScript-syntaxfel i web/chat.js:', e.message);
    process.exit(1);
  }

  const jsonStr = JSON.stringify(treeData);
  const jsonSafe = jsonStr.replace(/<\/script/gi, '<\\/script');
  const dataJs = `window.TREE_DATA = ${jsonSafe};\n`;
  try {
    new Function(dataJs);
  } catch (e) {
    console.error('JavaScript-syntaxfel i genererad data/tree-data.js:', e.message);
    process.exit(1);
  }

  if (checkOnly) {
    console.log('Repohygien, web/ & JS-syntax OK (--check: inga filer skrevs).');
    return;
  }

  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DATA_JSON_PATH, jsonStr, 'utf8');
  fs.writeFileSync(DATA_JS_PATH, dataJs, 'utf8');
  if (path.resolve(DATA_ROOT) !== path.resolve(ENGINE_ROOT)) {
    const targetWebDir = path.join(DATA_ROOT, 'web');
    fs.mkdirSync(targetWebDir, { recursive: true });
    for (const ent of fs.readdirSync(WEB_DIR, { withFileTypes: true })) {
      if (ent.isFile()) {
        fs.copyFileSync(path.join(WEB_DIR, ent.name), path.join(targetWebDir, ent.name));
      }
    }
  }
  fs.copyFileSync(WEB_INDEX_PATH, LOCAL_HTML_PATH);
  console.log(`Byggde data/tree-data.json (${jsonStr.length} tecken), data/tree-data.js och lokal slakttrad.html. Repohygien & JS-syntax OK!`);
}

main();
