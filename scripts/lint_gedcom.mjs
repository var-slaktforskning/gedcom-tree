// Semantic & biological GEDCOM 5.5.1 linter + non-blocking source audit.
// Produces soft warnings with stable rule codes (never hard errors).
// Supports per-person/pair acknowledgements via config.lintIgnore:
//   [{ code: "W-AGE-MOTHER", id: "@I123@", reason: "Verified in source" }]

import fs from "node:fs";
import path from "node:path";

const MONTH_MAP = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
  JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
};

const POST_DEATH_ALLOWED = new Set(["DEAT", "BURI", "PROB", "WILL", "EVEN"]);
const POST_DEATH_CHECKED = new Set(["RESI", "OCCU", "MARR", "CONF", "EDUC", "EMIG", "IMMI", "CENS"]);
const DEFAULT_KALLOR_WARN_MB = 450;

function joinText(node) {
  let out = node.val || "";
  for (const ch of node.children || []) {
    if (ch.tag === "CONT") out += "\n" + (ch.val || "");
    else if (ch.tag === "CONC") out += ch.val || "";
  }
  return out;
}

function childVal(node, tag) {
  const c = (node.children || []).find((x) => x.tag === tag);
  return c ? joinText(c) : "";
}

function parseSimplePoint(raw) {
  let s = String(raw || "").trim().toUpperCase();
  if (!s) return null;

  // Dual year e.g. "12 FEB 1710/11" or "1699/1700" -> keep the primary year range
  const dualMatch = s.match(/\b(\d{4})\/(\d{2}|\d{4})\b/);
  if (dualMatch) {
    const y1 = Number(dualMatch[1]);
    const tail = dualMatch[2];
    const y2 = tail.length === 2 ? Math.floor(y1 / 100) * 100 + Number(tail) : Number(tail);
    const mon = extractMonth(s);
    const day = mon ? extractDay(s, mon) : null;
    if (day && mon) {
      return {
        year: y1,
        month: mon,
        day,
        minKey: y1 * 10000 + mon * 100 + day,
        maxKey: y2 * 10000 + mon * 100 + day,
        exact: false,
        dual: true,
        raw: s,
      };
    }
    return {
      year: y1,
      month: mon,
      day: null,
      minKey: y1 * 10000 + (mon || 1) * 100 + 1,
      maxKey: y2 * 10000 + (mon || 12) * 100 + 31,
      exact: false,
      dual: true,
      raw: s,
    };
  }

  const yM = s.match(/\b(1[0-9]{3}|20[0-9]{2})\b/);
  if (!yM) return null;
  const year = Number(yM[1]);
  const month = extractMonth(s);
  const day = month ? extractDay(s, month) : null;
  if (day && month) {
    const key = year * 10000 + month * 100 + day;
    return { year, month, day, minKey: key, maxKey: key, exact: true, dual: false, raw: s };
  }
  if (month) {
    return {
      year,
      month,
      day: null,
      minKey: year * 10000 + month * 100 + 1,
      maxKey: year * 10000 + month * 100 + 31,
      exact: false,
      dual: false,
      raw: s,
    };
  }
  return {
    year,
    month: null,
    day: null,
    minKey: year * 10000 + 101,
    maxKey: year * 10000 + 1231,
    exact: false,
    dual: false,
    raw: s,
  };
}

function extractMonth(upperStr) {
  for (const [mon, num] of Object.entries(MONTH_MAP)) {
    if (new RegExp(`\\b${mon}\\b`).test(upperStr)) return num;
  }
  return null;
}

function extractDay(upperStr, monthNum) {
  const monName = Object.entries(MONTH_MAP).find(([, n]) => n === monthNum)?.[0];
  if (!monName) return null;
  const m = upperStr.match(new RegExp(`\\b(\\d{1,2})\\s+${monName}\\b`));
  if (!m) return null;
  const d = Number(m[1]);
  return d >= 1 && d <= 31 ? d : null;
}

function toApproxDays(year, month, day) {
  return Date.UTC(year, (month || 1) - 1, day || 1) / 86_400_000;
}

export function parseGedcomDateInfo(dateStr) {
  const raw = String(dateStr || "").trim();
  if (!raw) return null;
  const isJulianEsc = /@#DJULIAN@/i.test(raw);
  const stripped = raw.replace(/@#D[^@]+@\s*/gi, "").trim();
  const upper = stripped.toUpperCase();

  let modifier = "";
  let pointA = null;
  let pointB = null;

  const betM = upper.match(/^BET\s+(.+?)\s+AND\s+(.+)$/);
  const fromToM = upper.match(/^FROM\s+(.+?)\s+TO\s+(.+)$/);
  const fromM = upper.match(/^FROM\s+(.+)$/);
  const toM = upper.match(/^TO\s+(.+)$/);
  const modM = upper.match(/^(ABT|BEF|AFT|EST|CAL)\s+(.+)$/);

  if (betM) {
    modifier = "BET";
    pointA = parseSimplePoint(betM[1]);
    pointB = parseSimplePoint(betM[2]);
  } else if (fromToM) {
    modifier = "FROM_TO";
    pointA = parseSimplePoint(fromToM[1]);
    pointB = parseSimplePoint(fromToM[2]);
  } else if (fromM) {
    modifier = "FROM";
    pointA = parseSimplePoint(fromM[1]);
  } else if (toM) {
    modifier = "TO";
    pointA = parseSimplePoint(toM[1]);
  } else if (modM) {
    modifier = modM[1];
    pointA = parseSimplePoint(modM[2]);
  } else {
    pointA = parseSimplePoint(upper);
  }

  if (!pointA) return null;

  let minYear = pointA.year;
  let maxYear = pointB ? pointB.year : pointA.year;
  let minKey = pointA.minKey;
  let maxKey = pointB ? pointB.maxKey : pointA.maxKey;

  if (modifier === "ABT" || modifier === "EST" || modifier === "CAL") {
    // Allow ±2 year slack on approximate dates to avoid false positives.
    minYear = pointA.year - 2;
    maxYear = pointA.year + 2;
    minKey = minYear * 10000 + 101;
    maxKey = maxYear * 10000 + 1231;
  } else if (modifier === "BEF") {
    minYear = -Infinity;
    minKey = -Infinity;
  } else if (modifier === "AFT") {
    maxYear = Infinity;
    maxKey = Infinity;
  } else if (modifier === "TO") {
    minYear = -Infinity;
    minKey = -Infinity;
  } else if (modifier === "FROM") {
    maxYear = Infinity;
    maxKey = Infinity;
  } else if (modifier === "BET" && pointB) {
    if (pointB.year < pointA.year) {
      minYear = pointB.year;
      maxYear = pointA.year;
    }
    minKey = Math.min(pointA.minKey, pointB.minKey);
    maxKey = Math.max(pointA.maxKey, pointB.maxKey);
  }

  return {
    raw,
    stripped,
    isJulianEsc,
    modifier,
    year: pointA.year,
    month: pointA.month,
    day: pointA.day,
    exact: !modifier && pointA.exact,
    dual: pointA.dual || Boolean(pointB?.dual),
    startPoint: pointA,
    endPoint: pointB,
    minYear,
    maxYear,
    minKey,
    maxKey,
  };
}

function normalizeSwedishToken(token) {
  let s = String(token || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-zåäö]/g, "");
  if (!s) return "";

  // Common historic Swedish spelling equivalents
  s = s
    .replace(/w/g, "v")
    .replace(/ph/g, "f")
    .replace(/ch|ck/g, "k")
    .replace(/c(?=[aou])/g, "k")
    .replace(/dt/g, "t")
    .replace(/th/g, "t")
    .replace(/ie/g, "e")
    .replace(/([a-z])h(?=[a-z])/g, "$1") // Pehr -> Per, Johan -> Joan (safe for comparison)
    .replace(/([bcdfgklmnprstvz])\1+/g, "$1");

  // Normalize Swedish patronymic endings
  s = s
    .replace(/(?:s?doter|s?dotter|sdr|dtr|dr)$/, "doter")
    .replace(/(?:sson|son|sen)$/, "son");

  // Normalize a few frequent historic given-name variants
  const aliases = {
    kirstin: "kerstin",
    kerstin: "kerstin",
    kjersin: "kerstin",
    marta: "marita",
    marita: "marita",
    margreta: "margareta",
    margareta: "margareta",
    gret: "greta",
    kajsa: "kaisa",
    catarina: "katarina",
    catharina: "katarina",
    katarina: "katarina",
    karin: "katarina",
    pahr: "per",
    par: "per",
    petter: "per",
    peter: "per",
    joran: "goran",
  };
  return aliases[s] || s;
}

export function normalizeSwedishName(name) {
  const cleaned = String(name || "").replace(/\//g, " ").replace(/\([^)]*\)/g, " ").trim();
  if (!cleaned) return "";
  const parts = cleaned.split(/\s+/).map(normalizeSwedishToken).filter(Boolean);
  if (!parts.length) return "";
  // Keep first given name + last surname to match e.g. "Per Olof Svensson" vs "Pehr Swensson"
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1]}`;
}

function getSwedishNameKeys(name) {
  const cleaned = String(name || "").replace(/\//g, " ").replace(/\([^)]*\)/g, " ").trim();
  if (!cleaned) return [];
  const parts = cleaned.split(/\s+/).map(normalizeSwedishToken).filter(Boolean);
  if (parts.length < 2) return [];
  const keys = new Set();
  keys.add(`${parts[0]} ${parts[parts.length - 1]}`);
  // For 3+ parts where the second part is a patronymic (e.g. "Jonas Nilsson Skog"),
  // also index "first patronymic" to match records omitting the farm/soldier name.
  if (parts.length >= 3 && /(?:son|doter)$/.test(parts[1])) {
    keys.add(`${parts[0]} ${parts[1]}`);
  }
  return [...keys];
}

function getAllDateNodes(node, parentTag = "", out = []) {
  for (const ch of node.children || []) {
    if (ch.tag === "DATE") {
      out.push({ node: ch, parentTag, value: joinText(ch).trim() });
    }
    getAllDateNodes(ch, ch.tag, out);
  }
  return out;
}

function folderBytes(dir) {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) total += folderBytes(full);
    else if (ent.isFile()) total += fs.statSync(full).size;
  }
  return total;
}

function collectDirectAncestors(startId, indis, fams, maxGen = 12) {
  const seen = new Map();
  const walk = (id, gen) => {
    if (!id || !indis[id] || gen > maxGen || seen.has(id)) return;
    seen.set(id, gen);
    const famc = indis[id].famc;
    if (famc && fams[famc]) {
      if (fams[famc].husb) walk(fams[famc].husb, gen + 1);
      if (fams[famc].wife) walk(fams[famc].wife, gen + 1);
    }
  };
  walk(startId, 0);
  return seen;
}

function extractParishLabel(plac) {
  const s = String(plac || "").trim();
  if (!s) return "(utan plats)";
  const parts = s.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 3) return parts[parts.length - 3];
  if (parts.length === 2) return parts[0];
  return parts[0];
}

export function lintGedcom(records, treeData, config = {}, options = {}) {
  const rawWarnings = [];
  const indis = treeData?.indis || {};
  const fams = treeData?.fams || {};
  const indiRecs = new Map();
  const famRecs = new Map();

  for (const rec of records || []) {
    if (rec.tag === "INDI" && rec.xref) indiRecs.set(rec.xref, rec);
    else if (rec.tag === "FAM" && rec.xref) famRecs.set(rec.xref, rec);
  }

  const push = (code, id, message) => {
    rawWarnings.push({ code, id, message });
  };

  // Pre-parse birth/death dates per person
  const birtInfo = new Map();
  const deatInfo = new Map();
  for (const [id, rec] of indiRecs) {
    const bn = rec.children.find((c) => c.tag === "BIRT");
    const dn = rec.children.find((c) => c.tag === "DEAT");
    const bd = bn ? parseGedcomDateInfo(childVal(bn, "DATE")) : null;
    const dd = dn ? parseGedcomDateInfo(childVal(dn, "DATE")) : null;
    if (bd) birtInfo.set(id, bd);
    if (dd) deatInfo.set(id, dd);
  }

  // 1, 2, 7, 10: Per-person checks
  for (const [id, p] of Object.entries(indis)) {
    const rec = indiRecs.get(id);
    const bd = birtInfo.get(id);
    const dd = deatInfo.get(id);

    // W-DEAT-BEFORE-BIRT & W-LIFESPAN
    if (bd && dd && bd.minKey !== -Infinity && dd.maxKey !== Infinity) {
      if (dd.maxKey < bd.minKey) {
        push("W-DEAT-BEFORE-BIRT", id, `${p.name}: dödsdatum (${dd.raw}) ligger före födelsedatum (${bd.raw}).`);
      } else if (Number.isFinite(bd.maxYear) && Number.isFinite(dd.minYear)) {
        const minAge = dd.minYear - bd.maxYear;
        if (minAge > 105) {
          push("W-LIFESPAN", id, `${p.name}: beräknad livslängd > 105 år (${bd.raw} – ${dd.raw}, minst ${minAge} år).`);
        }
      }
    }

    // W-EV-AFTER-DEAT (only start date of event; ignore BURI/PROB/WILL/DEAT and open-ended ranges starting before death)
    if (rec && dd && dd.maxKey !== Infinity) {
      for (const ch of rec.children || []) {
        if (!POST_DEATH_CHECKED.has(ch.tag) || POST_DEATH_ALLOWED.has(ch.tag)) continue;
        const evRaw = childVal(ch, "DATE");
        const evDate = parseGedcomDateInfo(evRaw);
        if (!evDate) continue;
        const startMin = evDate.modifier === "FROM_TO" || evDate.modifier === "FROM"
          ? evDate.startPoint.minKey
          : evDate.minKey;
        if (startMin !== -Infinity && startMin > dd.maxKey) {
          push("W-EV-AFTER-DEAT", id, `${p.name}: händelse ${ch.tag} (${evRaw}) startar efter dödsdatum (${dd.raw}).`);
        }
      }
    }

    // W-AI-NO-SOUR (evidence floor for AI_NEW individuals)
    if (rec && p.origin === "ai_new") {
      const hasTopSour = rec.children.some((c) => c.tag === "SOUR");
      const hasEventSour = rec.children.some((c) => (c.children || []).some((gc) => gc.tag === "SOUR"));
      if (!hasTopSour && !hasEventSour) {
        push("W-AI-NO-SOUR", id, `${p.name}: märkt AI_NEW men saknar helt SOUR-koppling (varken 1 SOUR eller 2 SOUR).`);
      }
    }
  }

  // 3, 4, 5, 6: Family biological plausibility checks
  for (const [fid, fm] of Object.entries(fams)) {
    const motherId = fm.wife || "";
    const fatherId = fm.husb || "";
    const motherDeath = motherId ? deatInfo.get(motherId) : null;
    const fatherDeath = fatherId ? deatInfo.get(fatherId) : null;
    const motherBirth = motherId ? birtInfo.get(motherId) : null;
    const fatherBirth = fatherId ? birtInfo.get(fatherId) : null;

    // Check MARR after death of spouse
    const fRec = famRecs.get(fid);
    if (fRec) {
      const marrNode = fRec.children.find((c) => c.tag === "MARR");
      const marrDate = marrNode ? parseGedcomDateInfo(childVal(marrNode, "DATE")) : null;
      if (marrDate && marrDate.minKey !== -Infinity) {
        for (const [spId, spDeath] of [[fatherId, fatherDeath], [motherId, motherDeath]]) {
          if (spId && spDeath && spDeath.maxKey !== Infinity && marrDate.minKey > spDeath.maxKey) {
            const spName = indis[spId]?.name || spId;
            push("W-EV-AFTER-DEAT", spId, `${spName}: vigsel (${marrDate.raw}) i ${fid} ligger efter dödsdatum (${spDeath.raw}).`);
          }
        }
      }
    }

    for (const cid of fm.chil || []) {
      const cb = birtInfo.get(cid);
      if (!cb) continue;
      const cName = indis[cid]?.name || cid;

      if (motherBirth && Number.isFinite(motherBirth.minYear) && Number.isFinite(motherBirth.maxYear) && Number.isFinite(cb.minYear) && Number.isFinite(cb.maxYear)) {
        const minMotherAge = cb.minYear - motherBirth.maxYear;
        const maxMotherAge = cb.maxYear - motherBirth.minYear;
        if (maxMotherAge < 14) {
          push("W-AGE-MOTHER", cid, `${cName}: mor (${indis[motherId]?.name || motherId}) verkar yngre än 14 år vid födseln (${motherBirth.raw} → ${cb.raw}).`);
        } else if (minMotherAge > 52) {
          push("W-AGE-MOTHER", cid, `${cName}: mor (${indis[motherId]?.name || motherId}) verkar äldre än 52 år vid födseln (${motherBirth.raw} → ${cb.raw}).`);
        }
      }

      if (fatherBirth && Number.isFinite(fatherBirth.minYear) && Number.isFinite(fatherBirth.maxYear) && Number.isFinite(cb.minYear) && Number.isFinite(cb.maxYear)) {
        const minFatherAge = cb.minYear - fatherBirth.maxYear;
        const maxFatherAge = cb.maxYear - fatherBirth.minYear;
        if (maxFatherAge < 14) {
          push("W-AGE-FATHER", cid, `${cName}: far (${indis[fatherId]?.name || fatherId}) verkar yngre än 14 år vid födseln (${fatherBirth.raw} → ${cb.raw}).`);
        } else if (minFatherAge > 80) {
          push("W-AGE-FATHER", cid, `${cName}: far (${indis[fatherId]?.name || fatherId}) verkar äldre än 80 år vid födseln (${fatherBirth.raw} → ${cb.raw}).`);
        }
      }

      if (motherDeath && motherDeath.maxKey !== Infinity && cb.minKey !== -Infinity && cb.minKey > motherDeath.maxKey) {
        push("W-CHILD-AFTER-MOTHER", cid, `${cName}: född (${cb.raw}) efter moderns (${indis[motherId]?.name || motherId}) död (${motherDeath.raw}).`);
      }

      if (fatherDeath && fatherDeath.maxKey !== Infinity && cb.minKey !== -Infinity) {
        let tooLate = false;
        if (fatherDeath.exact && cb.exact) {
          const diffDays = toApproxDays(cb.year, cb.month, cb.day) - toApproxDays(fatherDeath.year, fatherDeath.month, fatherDeath.day);
          if (diffDays > 305) tooLate = true; // > ~10 months
        } else if (fatherDeath.month && cb.month && !fatherDeath.modifier && !cb.modifier) {
          const diffMonths = (cb.year - fatherDeath.year) * 12 + (cb.month - fatherDeath.month);
          if (diffMonths > 10) tooLate = true;
        } else if (Number.isFinite(fatherDeath.maxYear) && Number.isFinite(cb.minYear)) {
          if (cb.minYear - fatherDeath.maxYear >= 2) tooLate = true;
        }
        if (tooLate) {
          push("W-CHILD-AFTER-FATHER", cid, `${cName}: född (${cb.raw}) mer än ca 10 mån efter faderns (${indis[fatherId]?.name || fatherId}) död (${fatherDeath.raw}).`);
        }
      }
    }
  }

  // 8: W-JULIAN-CAL across all DATE nodes
  for (const rec of records || []) {
    const owner = rec.xref || rec.tag;
    const dates = getAllDateNodes(rec, rec.tag);
    for (const d of dates) {
      const info = parseGedcomDateInfo(d.value);
      if (!info) continue;
      // Check startPoint and endPoint separately for Swedish calendar & 1753 skip
      const pts = [info.startPoint, info.endPoint].filter(Boolean);
      for (const pt of pts) {
        // Only check exact/single dates for strict skip & Swedish calendar @#DJULIAN@ rules
        if (info.isJulianEsc && pt.year >= 1700 && pt.year <= 1712) {
          push("W-JULIAN-CAL", owner, `${d.parentTag} DATE "${d.value}" använder @#DJULIAN@ under svenska kalendern (1700–1712).`);
          break;
        }
        if (info.isJulianEsc && !pt.dual && ((pt.year > 1753) || (pt.year === 1753 && pt.month && (pt.month > 3 || (pt.month === 3 && (!pt.day || pt.day >= 1)))))) {
          push("W-JULIAN-CAL", owner, `${d.parentTag} DATE "${d.value}" använder @#DJULIAN@ efter 1 mars 1753.`);
          break;
        }
        if (!info.isJulianEsc && pt.year === 1753 && pt.month === 2 && pt.day && pt.day >= 18 && pt.day <= 28) {
          push("W-JULIAN-CAL", owner, `${d.parentTag} DATE "${d.value}" infaller i det överhoppade datumspannet 18–28 feb 1753 (Sverige gick från 17 feb till 1 mars).`);
          break;
        }
      }
    }
  }

  // 9: W-DUP-CANDIDATE (normalized spelling + patronymics, birth year ±2)
  const buckets = new Map();
  for (const [id, p] of Object.entries(indis)) {
    const keys = getSwedishNameKeys(p.name);
    const by = typeof p.birtYear === "number" ? p.birtYear : null;
    if (!keys.length || by === null) continue;
    for (const norm of keys) {
      if (!buckets.has(norm)) buckets.set(norm, []);
      buckets.get(norm).push({ id, name: p.name, sex: p.sex || "", by });
    }
  }
  const seenPairs = new Set();
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.id.localeCompare(b.id));
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        if (a.id === b.id) continue;
        if (a.sex && b.sex && a.sex !== b.sex) continue;
        if (Math.abs(a.by - b.by) <= 2) {
          const pairId = `${a.id}/${b.id}`;
          if (seenPairs.has(pairId)) continue;
          seenPairs.add(pairId);
          push("W-DUP-CANDIDATE", pairId, `Möjlig dubblett: ${a.name} (${a.id}, f. ${a.by}) ↔ ${b.name} (${b.id}, f. ${b.by}).`);
        }
      }
    }
  }

  // 11: W-KALLOR-SIZE (soft warning before kallor/ hits ~500 MB)
  if (options.dataRoot) {
    const warnMB = typeof options.kallorWarnMB === "number" && Number.isFinite(options.kallorWarnMB)
      ? options.kallorWarnMB
      : (typeof config.kallorWarnMB === "number" && Number.isFinite(config.kallorWarnMB) ? config.kallorWarnMB : DEFAULT_KALLOR_WARN_MB);
    const kallorDir = path.join(options.dataRoot, "kallor");
    const bytes = folderBytes(kallorDir);
    const warnBytes = warnMB * 1024 * 1024;
    if (bytes > warnBytes) {
      const mib = (bytes / (1024 * 1024)).toFixed(1).replace(".", ",");
      push("W-KALLOR-SIZE", "kallor/", `Mappen kallor/ är ${mib} MiB (> ${warnMB} MiB) — utvärdera extern lagring (t.ex. Cloudflare R2) för stora mediafiler.`);
    }
  }

  // Apply config.lintIgnore acknowledgements
  const ignoreSet = new Set();
  for (const item of Array.isArray(config.lintIgnore) ? config.lintIgnore : []) {
    if (item && typeof item.code === "string" && typeof item.id === "string") {
      ignoreSet.add(`${item.code.trim()}|${item.id.trim()}`);
    }
  }

  const active = [];
  const suppressed = [];
  for (const w of rawWarnings) {
    if (ignoreSet.has(`${w.code}|${w.id}`)) suppressed.push(w);
    else active.push(w);
  }

  return { active, suppressed, total: rawWarnings.length };
}

export function buildSourceAudit(records, treeData, config = {}) {
  const indis = treeData?.indis || {};
  const fams = treeData?.fams || {};
  let indiTopSour = 0;
  let eventSour = 0;
  let indiObje = 0;
  let eventObje = 0;
  let birtTotal = 0;
  let birtWithSour = 0;
  let deatTotal = 0;
  let deatWithSour = 0;
  let marrTotal = 0;
  let marrWithSour = 0;

  const missingByParish = new Map();
  const addMissingParish = (plac) => {
    const key = extractParishLabel(plac);
    missingByParish.set(key, (missingByParish.get(key) || 0) + 1);
  };

  const homeId = config.defaultHomeId || (Array.isArray(config.roots) && config.roots[0]?.id) || "";
  const directMap = homeId && indis[homeId] ? collectDirectAncestors(homeId, indis, fams, 12) : new Map();
  const directMissing = [];

  for (const rec of records || []) {
    if (rec.tag === "INDI" && rec.xref) {
      const p = indis[rec.xref];
      let hasBirtMissing = false;
      for (const ch of rec.children || []) {
        if (ch.tag === "SOUR") indiTopSour++;
        if (ch.tag === "OBJE") indiObje++;
        if (["BIRT", "CHR", "CONF", "DEAT", "BURI", "RESI", "OCCU", "EVEN", "CENS", "EMIG", "IMMI", "WILL", "PROB", "EDUC", "RETI"].includes(ch.tag)) {
          const evS = (ch.children || []).filter((gc) => gc.tag === "SOUR").length;
          const evO = (ch.children || []).filter((gc) => gc.tag === "OBJE").length;
          eventSour += evS;
          eventObje += evO;
          if (ch.tag === "BIRT") {
            birtTotal++;
            if (evS > 0) birtWithSour++;
            else {
              hasBirtMissing = true;
              addMissingParish(childVal(ch, "PLAC"));
            }
          } else if (ch.tag === "DEAT") {
            deatTotal++;
            if (evS > 0) deatWithSour++;
          }
        }
      }
      if (hasBirtMissing && directMap.has(rec.xref)) {
        directMissing.push({
          id: rec.xref,
          name: p?.name || rec.xref,
          gen: directMap.get(rec.xref),
          birtDate: p?.birtDate || "",
          birtPlac: p?.birtPlac || "",
        });
      }
    } else if (rec.tag === "FAM" && rec.xref) {
      for (const ch of rec.children || []) {
        if (ch.tag === "OBJE") indiObje++;
        if (["MARR", "MARB", "ENGA", "DIV"].includes(ch.tag)) {
          const evS = (ch.children || []).filter((gc) => gc.tag === "SOUR").length;
          const evO = (ch.children || []).filter((gc) => gc.tag === "OBJE").length;
          eventSour += evS;
          eventObje += evO;
          if (ch.tag === "MARR") {
            marrTotal++;
            if (evS > 0) marrWithSour++;
            else addMissingParish(childVal(ch, "PLAC"));
          }
        }
      }
    }
  }

  directMissing.sort((a, b) => a.gen - b.gen || a.id.localeCompare(b.id));
  const topMissingParishes = [...missingByParish.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 15)
    .map(([parish, count]) => ({ parish, count }));

  return {
    birtTotal,
    birtWithSour,
    birtMissing: birtTotal - birtWithSour,
    marrTotal,
    marrWithSour,
    marrMissing: marrTotal - marrWithSour,
    deatTotal,
    deatWithSour,
    deatMissing: deatTotal - deatWithSour,
    indiTopSour,
    eventSour,
    indiObje,
    eventObje,
    topMissingParishes,
    directMissing,
    directHomeId: homeId,
  };
}

export function formatAuditMarkdown(audit, lintResult) {
  const lines = [
    "# GEDCOM Source Audit & Linter Report",
    "",
    "## Source Coverage Summary",
    "",
    "| Metric | With `2 SOUR` | Missing `2 SOUR` | Total |",
    "| :--- | ---: | ---: | ---: |",
    `| \`BIRT\` | ${audit.birtWithSour} | ${audit.birtMissing} | ${audit.birtTotal} |`,
    `| \`MARR\` | ${audit.marrWithSour} | ${audit.marrMissing} | ${audit.marrTotal} |`,
    `| \`DEAT\` | ${audit.deatWithSour} | ${audit.deatMissing} | ${audit.deatTotal} |`,
    "",
    `- Person-level \`1 SOUR\`: **${audit.indiTopSour}** · Event-level \`2 SOUR\`: **${audit.eventSour}**`,
    `- Person/family-level \`1 OBJE\`: **${audit.indiObje}** · Event-level \`2 OBJE\`: **${audit.eventObje}**`,
    "",
    "## Top Parishes/Places Missing Event-Level `2 SOUR` (`BIRT` + `MARR`)",
    "",
    "| Place / Parish | Missing count |",
    "| :--- | ---: |",
  ];
  for (const row of audit.topMissingParishes) {
    lines.push(`| ${row.parish} | ${row.count} |`);
  }
  lines.push("");
  if (audit.directHomeId) {
    lines.push(`## Direct Ancestors Missing \`BIRT\` \`2 SOUR\` (from \`${audit.directHomeId}\`, top 40)`, "");
    lines.push("| Gen | ID | Name | Birth Date | Birth Place |");
    lines.push("| ---: | :--- | :--- | :--- | :--- |");
    for (const row of audit.directMissing.slice(0, 40)) {
      lines.push(`| ${row.gen} | \`${row.id}\` | ${row.name} | ${row.birtDate || "–"} | ${row.birtPlac || "–"} |`);
    }
    if (audit.directMissing.length > 40) {
      lines.push("", `*... and ${audit.directMissing.length - 40} more direct ancestors.*`);
    }
    lines.push("");
  }

  const byCode = new Map();
  for (const w of lintResult.active) {
    if (!byCode.has(w.code)) byCode.set(w.code, []);
    byCode.get(w.code).push(w);
  }
  lines.push("## Semantic & Biological Linter Warnings", "");
  lines.push(`- Active warnings: **${lintResult.active.length}** · Acknowledged (\`lintIgnore\`): **${lintResult.suppressed.length}**`, "");
  if (lintResult.active.length === 0) {
    lines.push("No active linter warnings.");
  } else {
    lines.push("| Rule Code | Count |");
    lines.push("| :--- | ---: |");
    for (const [code, list] of [...byCode.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      lines.push(`| \`${code}\` | ${list.length} |`);
    }
    lines.push("");
    for (const [code, list] of [...byCode.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      lines.push(`### \`${code}\` (${list.length})`, "");
      for (const w of list.slice(0, 50)) {
        lines.push(`- \`${w.id}\`: ${w.message}`);
      }
      if (list.length > 50) lines.push(`- *... and ${list.length - 50} more*`);
      lines.push("");
    }
  }
  return lines.join("\n") + "\n";
}
