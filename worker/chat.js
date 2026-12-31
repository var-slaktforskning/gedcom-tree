// Read-only family chat. Retrieves rich, relevant excerpts from data/tree-data.json
// (people, events, notes, reports, and computed summaries) and asks Workers AI.
// Conversations are not stored.

export const CHAT_MODEL = "@cf/zai-org/glm-4.7-flash";
const MAX_QUESTION = 400;
const MAX_HISTORY = 6;
const MAX_TURN = 400;
const MAX_CONTEXT = 12000;
const SCHEMA_VERSION = 1;

const SITE_HELP = [
  {
    keys: ["sök", "sok", "hitta", "ctrl"],
    title: "Sök",
    text: "Sökrutan högst upp hittar en person på namn, plats, tagg eller ID, till exempel I146. Ett tryck öppnar personen i trädet.",
  },
  {
    keys: ["träd", "trad", "släktträd", "solfjäder", "anträd", "zooma", "generation"],
    title: "Släktträdet",
    text: "Vyn Träd visar släkten som solfjäder eller anträd. Zooma med plus och minus. Hem-knappen tar dig tillbaka till din valda person.",
  },
  {
    keys: ["person", "profil", "panel", "berättelse", "källor", "händelser", "foton"],
    title: "Personpanelen",
    text: "Ett tryck på en person öppnar sidopanelen med berättelse, familj, foton, källor och händelser. Där finns också en länkknapp.",
  },
  {
    keys: ["tidslinje", "årtal"],
    title: "Tidslinje",
    text: "Tidslinjen samlar berättelser, livshändelser, vigslar och födelser. Knappen för husförhör visar extra detaljer.",
  },
  {
    keys: ["karta", "plats", "livsresa"],
    title: "Kartan",
    text: "Kartan visar släktens platser. Välj en person under Livsresa för att följa händelserna i ordning.",
  },
  {
    keys: ["galleri", "foto", "bild", "rapport", "dokument"],
    title: "Galleri",
    text: "Galleri samlar foton, brev, kyrkboksurklipp och rapporter. Filterrutan söker på titel, person eller plats.",
  },
  {
    keys: ["statistik", "livslängd"],
    title: "Statistik",
    text: "Statistik visar täckning per generation, livslängd, vanliga namn och yrken, räknat från din hem-person.",
  },
  {
    keys: ["filter", "tagg", "ledtråd"],
    title: "Filter",
    text: "Filter uppe till höger visar eller döljer nya fynd och overifierade ledtrådar, och kan markera personer efter tagg.",
  },
  {
    keys: ["fråga", "chatt", "hjälp"],
    title: "Fråga",
    text: "Knappen Fråga öppnar en enkel chatt. Den svarar utifrån släktarkivet och hur sidan används. Den ändrar inga uppgifter.",
  },
  {
    keys: ["logga", "inlogg", "access", "lösen"],
    title: "Inloggning",
    text: "Sidan är privat. Familjen loggar in med e-post och en engångskod. Chatten ligger bakom samma inloggning.",
  },
];

const STOP = new Set([
  "och", "att", "det", "den", "som", "for", "med", "har", "hade", "var", "vad", "vem", "vilka",
  "vilken", "vilket", "hur", "kan", "jag", "min", "mitt", "mina", "om", "till", "fran", "pa",
  "en", "ett", "de", "dem", "denna", "detta", "ar", "finns", "fanns", "beratta", "snalla",
  "hans", "hennes", "deras", "heter", "hette", "gjorde", "blev", "dog", "foddes", "fraga",
  "slakt", "slakten", "slaktingar", "slakttrad", "slakttradet", "person", "personer", "trad",
  "tradet", "hande", "nagon", "nagra", "inga", "inte", "alla", "mycket", "manga", "sa", "sig",
]);

const FOLLOWUP_WORDS = new Set([
  "han", "hon", "hen", "hans", "hennes", "honom", "henne", "dem", "deras", "denne", "denna",
]);

const KINSHIP_WORDS = new Set([
  "far", "mor", "pappa", "mamma", "farfar", "farmor", "morfar", "mormor", "forfader",
  "anor", "ana", "slakt", "slaktskap", "slakting", "foraldrar", "syskon", "bror", "syster",
  "barn", "son", "dotter", "partner", "gift", "vigsel", "make", "maka", "fru",
]);

const SELF_WORDS = new Set(["jag", "mig", "min", "mitt", "mina"]);

function resolveHomePerson(tree, homeId) {
  if (!tree || !tree.indis) return null;
  const raw = typeof homeId === "string" ? homeId.trim() : "";
  const m = raw.match(/^@?(I\d+)@?$/i);
  if (m) {
    const key = `@${m[1].toUpperCase()}@`;
    if (tree.indis[key]) return tree.indis[key];
  }
  const def = typeof tree.meta?.defaultHomeId === "string" ? tree.meta.defaultHomeId.trim() : "";
  if (def && tree.indis[def]) return tree.indis[def];
  return null;
}

function resolveSelfRelatives(homePerson, tree, queryFold) {
  if (!homePerson) return [];
  const qWords = new Set(wordsOf(queryFold));
  const out = [];
  const seen = new Set();
  const add = (p) => {
    if (p && !seen.has(p.id)) {
      seen.add(p.id);
      out.push(p);
    }
  };
  const { father, mother } = parentsOf(homePerson, tree);
  if (qWords.has("far") || qWords.has("pappa")) add(father);
  if (qWords.has("mor") || qWords.has("mamma")) add(mother);
  if (father) {
    const fp = parentsOf(father, tree);
    if (qWords.has("farfar")) add(fp.father);
    if (qWords.has("farmor")) add(fp.mother);
  }
  if (mother) {
    const mp = parentsOf(mother, tree);
    if (qWords.has("morfar")) add(mp.father);
    if (qWords.has("mormor")) add(mp.mother);
  }
  return out;
}

function findKinshipPath(fromPerson, toPerson, tree, maxDepth = 10) {
  if (!fromPerson || !toPerson || fromPerson.id === toPerson.id) return null;
  const queue = [{ id: fromPerson.id, path: [{ id: fromPerson.id, rel: "start" }] }];
  const visited = new Set([fromPerson.id]);
  while (queue.length) {
    const cur = queue.shift();
    if (cur.path.length - 1 >= maxDepth) continue;
    const p = tree.indis[cur.id];
    if (!p) continue;
    const neighbors = [];
    const cf = familyOf(tree, p.famc);
    if (cf) {
      if (cf.husb) neighbors.push({ id: cf.husb, rel: "far" });
      if (cf.wife) neighbors.push({ id: cf.wife, rel: "mor" });
    }
    for (const fid of p.fams || []) {
      const f = familyOf(tree, fid);
      if (!f) continue;
      const partner = f.husb === p.id ? f.wife : f.husb;
      if (partner) neighbors.push({ id: partner, rel: "partner" });
      for (const cid of f.chil || []) {
        if (cid !== p.id) neighbors.push({ id: cid, rel: "barn" });
      }
    }
    for (const nb of neighbors) {
      if (!tree.indis[nb.id] || visited.has(nb.id)) continue;
      const nextPath = [...cur.path, nb];
      if (nb.id === toPerson.id) {
        return nextPath.map((step, i) => {
          const person = tree.indis[step.id];
          const lbl = `${personLabel(person)}${person.birtYear ? ` (f. ${person.birtYear})` : ""} [${person.slug}]`;
          return i === 0 ? lbl : `→ ${step.rel}: ${lbl}`;
        }).join(" ");
      }
      visited.add(nb.id);
      queue.push({ id: nb.id, path: nextPath });
    }
  }
  return null;
}

const CATEGORY_DEFS = [
  {
    tag: "Soldat",
    label: "Soldater",
    triggers: ["soldat", "soldater", "soldaten", "soldaterna", "militar", "militarer", "regemente", "livgrenadjar", "livgrenadjarer", "batsman", "grenadjar", "dragon", "ryttare", "indelt"],
    matchPerson: (p) => (p.tags || []).includes("Soldat") || Boolean(p.milAkt),
  },
  {
    tag: "Emigrant",
    label: "Emigranter",
    triggers: ["emigrant", "emigranter", "emigrera", "emigrerade", "utvandrare", "utvandra", "utvandrade", "amerika", "usa"],
    matchPerson: (p) => (p.tags || []).includes("Emigrant") || (p.events || []).some((e) => e.kind === "EMIG"),
  },
  {
    tag: "Krig",
    label: "Personer med krigskoppling",
    triggers: ["krig", "kriget", "krigsfange", "krigsfangenskap", "slag", "fange", "falt"],
    matchPerson: (p) => (p.tags || []).includes("Krig"),
  },
  {
    tag: "Förtroendeuppdrag",
    label: "Personer med förtroendeuppdrag",
    triggers: ["fortroendeuppdrag", "namndeman", "namndemannen", "kyrkvard", "kyrkovaktare", "fjardingsman", "sexman", "klockare"],
    matchPerson: (p) => (p.tags || []).includes("Förtroendeuppdrag"),
  },
  {
    tag: "Bruk & hantverk",
    label: "Bruk & hantverk",
    triggers: ["bruk", "bruket", "bruksfolk", "vallon", "valloner", "vallonslakt", "masmastare", "smed", "smeder", "hantverk", "hantverkare"],
    matchPerson: (p) => (p.tags || []).includes("Bruk & hantverk"),
  },
  {
    tag: "Bråd död",
    label: "Bråd död / olyckor",
    triggers: ["brad", "olycka", "olyckor", "brand", "branden", "stugbrand", "stugbranden", "drunkna", "drunknade"],
    matchPerson: (p) => (p.tags || []).includes("Bråd död"),
  },
  {
    tag: "Brott & straff",
    label: "Brott & straff",
    triggers: ["brott", "brottsling", "brottslingar", "brottmal", "straff", "straffad", "domd", "domdes", "domstol", "dombok", "haradsratt", "hovratt", "tinget", "fangelse", "tukthus", "stold", "boter", "kyrkoplikt", "horsbrott"],
    matchPerson: (p) => (p.tags || []).includes("Brott & straff"),
  },
];

function fold(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

function wordsOf(value) {
  return fold(value)
    .split(/[^a-z0-9]+/i)
    .filter(Boolean);
}

function stemSv(word) {
  let w = word;
  const suffixes = ["erade", "erande", "erna", "arna", "orna", "aren", "are", "era", "ade", "nde", "er", "ar", "or", "en", "et", "na", "s"];
  for (const suf of suffixes) {
    if (w.length - suf.length >= 5 && w.endsWith(suf)) {
      w = w.slice(0, -suf.length);
      break;
    }
  }
  return w;
}

function wordMatches(word, qToken) {
  if (!word || !qToken) return false;
  if (word === qToken) return true;
  // Short tokens (e.g. "usa", "sj") must match as complete words so "usa" never matches "Susanna".
  if (qToken.length <= 3 || word.length <= 3) return false;
  if (qToken.length >= 5 && word.startsWith(qToken)) return true;
  if (word.length >= 5 && qToken.startsWith(word)) return true;
  const sw = stemSv(word);
  const sq = stemSv(qToken);
  return sw.length >= 5 && sw === sq;
}

function baseQueryTokens(query) {
  const raw = wordsOf(query).filter((part) => part.length >= 3 && !STOP.has(part));
  const out = [];
  for (const part of raw) {
    const base = part.endsWith("s") && part.length > 4 ? part.slice(0, -1) : part;
    if (!out.includes(base)) out.push(base);
  }
  return out;
}

function compilePhraseRegex(phrase) {
  const folded = fold(phrase).trim();
  if (folded.length < 5) return null;
  const escaped = folded.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, "i");
}

function containsPhrase(foldedText, phraseOrRegex) {
  if (!foldedText || !phraseOrRegex) return false;
  if (phraseOrRegex instanceof RegExp) return phraseOrRegex.test(foldedText);
  const foldedPhrase = fold(phraseOrRegex).trim();
  if (foldedPhrase.length < 5 || !foldedText.includes(foldedPhrase)) return false;
  return compilePhraseRegex(foldedPhrase).test(foldedText);
}

function tokens(query) {
  const raw = wordsOf(query).filter((part) => part.length >= 3 && !STOP.has(part));
  const out = [];
  for (const part of raw) {
    out.push(part);
    if (part.endsWith("s") && part.length > 4) out.push(part.slice(0, -1));
  }
  return [...new Set(out)];
}

function clip(value, max) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function personLabel(person) {
  return person.nick ? `${person.name} (${person.nick})` : person.name;
}

function eventBits(date, place) {
  return [date, place].filter(Boolean).join(", ");
}

function lifespan(person) {
  const b = person.birtYear || "";
  const d = person.deatYear || "";
  if (!b && !d) return "";
  return `${b || "?"}–${d || ""}`;
}

function familyOf(tree, familyId) {
  return familyId ? tree.fams?.[familyId] : null;
}

function parentsOf(person, tree) {
  const family = familyOf(tree, person.famc);
  if (!family) return { father: null, mother: null };
  return {
    father: family.husb ? tree.indis[family.husb] || null : null,
    mother: family.wife ? tree.indis[family.wife] || null : null,
  };
}

function describeAncestor(person, compact = false) {
  const born = compact ? (person.birtYear ? `f. ${person.birtYear}` : "") : (eventBits(person.birtDate, person.birtPlac) ? `f. ${eventBits(person.birtDate, person.birtPlac)}` : "");
  return `${personLabel(person)}${born ? ` (${born})` : ""} [${person.slug}] ${person.urlHash}`;
}

function ancestorLine(person, tree, compact = false) {
  const bits = [];
  const add = (label, who) => {
    if (who) bits.push(`${label}: ${describeAncestor(who, compact)}`);
  };
  const p = parentsOf(person, tree);
  add("Far", p.father);
  add("Mor", p.mother);
  const sides = [
    [p.father, "Farfar", "Farmor"],
    [p.mother, "Morfar", "Mormor"],
  ];
  for (const [parent, ff, fm] of sides) {
    if (!parent) continue;
    const gp = parentsOf(parent, tree);
    add(ff, gp.father);
    add(fm, gp.mother);
    if (!compact) {
      for (const [label, gpPerson] of [[ff, gp.father], [fm, gp.mother]]) {
        if (!gpPerson) continue;
        const gg = parentsOf(gpPerson, tree);
        add(`${label}s far`, gg.father);
        add(`${label}s mor`, gg.mother);
      }
    }
  }
  return bits.length ? `Släktled för ${personLabel(person)} (sett från den personen). ${bits.join(". ")}` : "";
}

function relativesLine(person, tree) {
  const names = (ids) => ids.map((id) => tree.indis[id]).filter(Boolean).map((who) => `${personLabel(who)} [${who.slug}]`);
  const parents = [];
  const partners = [];
  const children = [];
  const siblings = [];
  const childFamily = familyOf(tree, person.famc);
  if (childFamily) {
    parents.push(...names([childFamily.husb, childFamily.wife].filter(Boolean)));
    siblings.push(...names((childFamily.chil || []).filter((id) => id !== person.id)));
  }
  for (const familyId of person.fams || []) {
    const family = familyOf(tree, familyId);
    if (!family) continue;
    const partner = family.husb === person.id ? family.wife : family.husb;
    if (partner) partners.push(...names([partner]));
    children.push(...names(family.chil || []));
  }
  const parts = [];
  if (parents.length) parts.push(`Föräldrar: ${parents.join(", ")}`);
  if (partners.length) parts.push(`Partner: ${partners.join(", ")}`);
  if (children.length) parts.push(`Barn: ${children.slice(0, 12).join(", ")}`);
  if (siblings.length) parts.push(`Syskon: ${siblings.slice(0, 12).join(", ")}`);
  return parts.join(". ");
}

function formatOccus(person) {
  if (Array.isArray(person.occus) && person.occus.length) {
    const parts = person.occus.map((o) => {
      const bits = [o.val];
      if (o.date) bits.push(`(${o.date})`);
      if (o.plac && (!o.val || !fold(o.val).includes(fold(o.plac.split(",")[0])))) bits.push(o.plac.split(",").slice(0, 2).join(","));
      return bits.join(" ");
    });
    return clip(parts.join("; "), 800);
  }
  return person.occu ? clip(person.occu, 800) : "";
}

function formatEvents(person, queryTokens, maxItems = 10, maxChars = 800) {
  const all = (person.events || []).filter((e) => e && !e.minor && e.kind !== "CENS");
  if (!all.length) return "";
  const scored = all.map((e, idx) => {
    const txt = [e.label, e.date, e.plac, e.detail].filter(Boolean).join(" ");
    const sc = queryTokens.length ? scoreText(txt, queryTokens, "") : 0;
    return { e, txt, sc, idx };
  });
  const matched = scored.filter((x) => x.sc > 0).sort((a, b) => b.sc - a.sc || a.idx - b.idx);
  const rest = scored.filter((x) => x.sc === 0);
  const picked = [...matched, ...rest].slice(0, maxItems).sort((a, b) => a.idx - b.idx);
  return clip(picked.map((x) => x.txt).join("; "), maxChars);
}

function formatNotes(person, queryTokens, maxChars) {
  const notes = (person.notes || []).map((n) => String(n || "").replace(/\s+/g, " ").trim()).filter(Boolean);
  if (!notes.length) return "";
  const scored = notes.map((n, idx) => ({
    n,
    sc: queryTokens.length ? scoreText(n, queryTokens, "") : 0,
    isStory: idx === 0 && n.length > 100,
    idx,
  }));
  scored.sort((a, b) => {
    if (b.sc !== a.sc) return b.sc - a.sc;
    if (a.isStory !== b.isStory) return a.isStory ? -1 : 1;
    return a.idx - b.idx;
  });
  const out = [];
  let len = 0;
  for (const item of scored) {
    if (len >= maxChars) break;
    const avail = maxChars - len;
    if (avail < 40) break;
    const piece = clip(item.n, avail);
    out.push(piece);
    len += piece.length + 3;
  }
  return out.join(" | ");
}

function personExcerpt(person, tree, queryTokens = [], opts = {}) {
  const primary = Boolean(opts.primary);
  const includeAncestors = opts.includeAncestors !== false;
  const compactAncestors = Boolean(opts.compactAncestors);
  const reports = (person.reports || []).map((item) => item.title).filter(Boolean).slice(0, 3).join("; ");
  const occu = formatOccus(person);
  const events = formatEvents(person, queryTokens, primary ? 10 : 5, primary ? 800 : 400);
  const note = formatNotes(person, queryTokens, primary ? 1600 : 600);
  const tags = (person.tags || []).join(", ");
  return [
    `${personLabel(person)} [${person.slug}] ${person.urlHash}`,
    eventBits(person.birtDate, person.birtPlac) ? `Född: ${eventBits(person.birtDate, person.birtPlac)}` : "",
    eventBits(person.deatDate, person.deatPlac) ? `Död: ${eventBits(person.deatDate, person.deatPlac)}` : "",
    occu ? `Yrke: ${occu}` : "",
    person.milAkt ? `Soldatakt: ${person.milAkt}` : "",
    tags ? `Taggar: ${tags}` : "",
    person.resi && !events ? `Hemort: ${clip(person.resi, 260)}` : "",
    relativesLine(person, tree),
    includeAncestors ? ancestorLine(person, tree, compactAncestors) : "",
    reports ? `Rapporter: ${reports}` : "",
    events ? `Händelser: ${events}` : "",
    note ? `Anteckningar: ${note}` : "",
  ].filter(Boolean).join(". ");
}

function scoreText(haystack, queryTokens, queryPhraseRe) {
  const text = fold(haystack);
  if (!text) return 0;
  const words = text.split(/[^a-z0-9]+/i).filter(Boolean);
  let score = 0;
  if (queryPhraseRe && containsPhrase(text, queryPhraseRe)) score += 12;
  for (const token of queryTokens) {
    if (words.some((w) => wordMatches(w, token))) {
      score += token.length >= 6 ? 4 : 3;
    }
  }
  return score;
}

export function extractPersonIds(text) {
  const ids = new Set();
  const re = /(?<![a-z0-9])@?(i\d+)@?(?![a-z0-9])/gi;
  for (const match of String(text || "").matchAll(re)) ids.add(match[1].toLowerCase());
  return ids;
}

function nameScore(person, queryTokens, queryFold, queryPhraseRe, queryIds) {
  const names = [person.name, person.nick, person.givn, person.surn, ...(person.alt || [])]
    .filter(Boolean)
    .join(" ");
  let score = scoreText(names, queryTokens, queryPhraseRe) * 3;
  if (containsPhrase(queryFold, person.name)) score += 18;
  if (person.slug && queryIds.has(fold(person.slug))) score += 24;
  return score;
}

function collectRelated(person, tree, into) {
  into.set(person.id, person);
  const childFamily = familyOf(tree, person.famc);
  if (childFamily) {
    for (const id of [childFamily.husb, childFamily.wife, ...(childFamily.chil || [])]) {
      if (id && tree.indis[id]) into.set(id, tree.indis[id]);
    }
  }
  for (const familyId of person.fams || []) {
    const family = familyOf(tree, familyId);
    if (!family) continue;
    for (const id of [family.husb, family.wife, ...(family.chil || [])]) {
      if (id && tree.indis[id]) into.set(id, tree.indis[id]);
    }
  }
  const walk = (who, depth) => {
    if (!who || depth > 3) return;
    const parents = parentsOf(who, tree);
    for (const parent of [parents.father, parents.mother]) {
      if (!parent) continue;
      into.set(parent.id, parent);
      walk(parent, depth + 1);
    }
  };
  walk(person, 0);
}

function matchedNameTokens(person, baseQTokens) {
  const nameWords = [...new Set(wordsOf([person.name, person.nick, person.givn, person.surn, ...(person.alt || [])].filter(Boolean).join(" ")))].filter((w) => w.length >= 3);
  return baseQTokens.filter((qt) => nameWords.some((nw) => wordMatches(nw, qt)));
}

function peopleWithName(tree, name) {
  const key = fold(name);
  return Object.values(tree.indis).filter((person) => fold(person.name) === key);
}

function isStrongNameHit(person, baseQTokens, queryFold, tree, queryIds) {
  if (person.slug && queryIds.has(fold(person.slug))) return true;
  if (containsPhrase(queryFold, person.name) && peopleWithName(tree, person.name).length === 1) {
    return true;
  }
  const matched = matchedNameTokens(person, baseQTokens);
  if (matched.length >= 2) {
    const same = Object.values(tree.indis).filter((other) => matchedNameTokens(other, matched).length >= 2);
    return same.length === 1;
  }
  if (matched.length === 1) {
    const token = matched[0];
    const same = Object.values(tree.indis).filter((other) => matchedNameTokens(other, [token]).length === 1);
    return same.length === 1;
  }
  return false;
}

function isNameMention(person, queryFold) {
  return containsPhrase(queryFold, person.name);
}

function reportTitle(file, text) {
  const m = String(text || "").match(/^#\s+(.+)$/m);
  return m ? m[1].trim() : file;
}

function searchReports(tree, queryTokens, queryFold) {
  const reportTexts = tree.reportTexts || {};
  const entries = Object.entries(reportTexts);
  if (!entries.length || !queryTokens.length) return [];
  const queryPhraseRe = compilePhraseRegex(queryFold);

  const scored = [];
  for (const [file, rawText] of entries) {
    if (typeof rawText !== "string" || !rawText.trim()) continue;
    const isMainReport = file.startsWith("rapporter/");
    const title = reportTitle(file, rawText);
    const titleScore = scoreText(`${file.replace(/[/_.-]+/g, " ")} ${title}`, queryTokens, queryPhraseRe) * 4;
    const bodyWords = wordsOf(rawText);
    const matchedTokens = queryTokens.filter((qt) => bodyWords.some((bw) => wordMatches(bw, qt)));
    const bodyScore = matchedTokens.reduce((sum, t) => sum + (t.length >= 6 ? 4 : 3), 0);
    const total = titleScore + bodyScore + (isMainReport ? 2 : 0);
    if (total < 8) continue;
    if (matchedTokens.length < 2 && titleScore === 0) continue;

    // Pick title + intro + highest-density paragraphs
    const paras = rawText
      .split(/\r?\n\s*\r?\n/)
      .map((p) => p.replace(/\s+/g, " ").trim())
      .filter((p) => p && !p.startsWith("![") && !p.startsWith("|---"));
    const bestParas = paras
      .map((p, idx) => ({ p, sc: scoreText(p, queryTokens, queryPhraseRe), idx }))
      .filter((x) => x.sc > 0)
      .sort((a, b) => b.sc - a.sc || a.idx - b.idx)
      .slice(0, 2)
      .sort((a, b) => a.idx - b.idx)
      .map((x) => clip(x.p, 650));

    const excerpt = [
      `Rapport: ${title} (${file})`,
      ...bestParas,
    ].join("\n");
    scored.push({ file, title, score: total, excerpt: clip(excerpt, 1400), isMainReport });
  }

  return scored
    .sort((a, b) => (b.isMainReport - a.isMainReport) || (b.score - a.score))
    .slice(0, 2);
}

function detectCategories(queryFold) {
  const qWords = new Set(wordsOf(queryFold));
  return CATEGORY_DEFS.filter((cat) =>
    cat.triggers.some((t) => qWords.has(t) || [...qWords].some((w) => wordMatches(w, t)))
  );
}

function buildAggregateChunks(question, tree, queryFold, hasStrongPersonHit) {
  if (hasStrongPersonHit) return { chunks: [], hasCategoryList: false };
  const chunks = [];
  const people = Object.values(tree.indis);
  const fams = Object.values(tree.fams);
  const reportList = Object.entries(tree.reportTexts || {})
    .filter(([file]) => file.startsWith("rapporter/"))
    .map(([file, text]) => reportTitle(file, text));

  const wantsStats = /(hur manga|antal|totalt|oversikt|databas|hur stort|vilka rapporter|rapporter finns)/.test(queryFold);
  if (wantsStats) {
    const tagCounts = {};
    let aiNew = 0;
    let extLead = 0;
    let earliest = null;
    let latest = null;
    for (const p of people) {
      if (p.origin === "ai_new") aiNew++;
      if (p.origin === "ext_lead") extLead++;
      for (const t of p.tags || []) tagCounts[t] = (tagCounts[t] || 0) + 1;
      if (p.birtYear && (!earliest || p.birtYear < earliest.birtYear)) earliest = p;
      if (p.birtYear && (!latest || p.birtYear > latest.birtYear)) latest = p;
    }
    const tagStr = Object.entries(tagCounts).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t}: ${n}`).join(", ");
    chunks.push([
      `Arkivöversikt: ${people.length} personer, ${fams.length} familjer.`,
      `Nya AI-fynd: ${aiNew}, overifierade ledtrådar: ${extLead}.`,
      tagStr ? `Taggar: ${tagStr}.` : "",
      earliest ? `Äldsta kända födelseår: ${personLabel(earliest)} (f. ${earliest.birtYear}) [${earliest.slug}].` : "",
      latest ? `Nyaste kända födelseår: ${personLabel(latest)} (f. ${latest.birtYear}) [${latest.slug}].` : "",
      reportList.length ? `Rapporter (${reportList.length}): ${reportList.join("; ")}.` : "",
    ].filter(Boolean).join(" "));
  }

  const wantsOldest = /(aldst|tidigast|forsta an|langst tillbaka)/.test(queryFold);
  if (wantsOldest) {
    const oldest = people
      .filter((p) => p.birtYear)
      .sort((a, b) => a.birtYear - b.birtYear || a.slug.localeCompare(b.slug))
      .slice(0, 8)
      .map((p) => `${personLabel(p)} (f. ${p.birtYear}${p.birtPlac ? `, ${p.birtPlac.split(",")[0]}` : ""}) [${p.slug}]`);
    if (oldest.length) chunks.push(`Äldsta personerna i trädet: ${oldest.join("; ")}.`);
  }

  const wantsLongestLife = /(langst liv|hogst alder|blev aldst|gammal|aldsta som dog)/.test(queryFold);
  if (wantsLongestLife) {
    const lived = people
      .filter((p) => p.birtYear && p.deatYear && p.deatYear - p.birtYear >= 0 && p.deatYear - p.birtYear <= 115)
      .map((p) => ({ p, age: p.deatYear - p.birtYear }))
      .sort((a, b) => b.age - a.age)
      .slice(0, 8)
      .map(({ p, age }) => `${personLabel(p)} (${p.birtYear}–${p.deatYear}, ca ${age} år) [${p.slug}]`);
    if (lived.length) chunks.push(`Längst livslängd: ${lived.join("; ")}.`);
  }

  const wantsMostChildren = /(flest barn|barnrik|manga barn)/.test(queryFold);
  if (wantsMostChildren) {
    const bigFams = fams
      .map((f) => ({ f, count: (f.chil || []).length }))
      .filter((x) => x.count >= 5)
      .sort((a, b) => b.count - a.count)
      .slice(0, 6)
      .map(({ f, count }) => {
        const parents = [f.husb, f.wife].map((id) => tree.indis[id]).filter(Boolean).map((p) => `${personLabel(p)} [${p.slug}]`).join(" & ");
        return `${parents || f.id} (${count} barn)`;
      });
    if (bigFams.length) chunks.push(`Barnrikaste familjerna: ${bigFams.join("; ")}.`);
  }

  // Category lists when the question isn't asking about a specific single person
  const cats = !hasStrongPersonHit ? detectCategories(queryFold) : [];
  for (const cat of cats) {
    const matches = people
      .filter(cat.matchPerson)
      .sort((a, b) => (a.birtYear || 9999) - (b.birtYear || 9999));
    if (!matches.length) continue;
    const summary = matches.slice(0, 20).map((p) => {
      const yr = lifespan(p);
      const extra = p.occu ? `, ${clip(p.occu.split(";")[0], 45)}` : (p.birtPlac ? `, ${p.birtPlac.split(",")[0]}` : "");
      return `${personLabel(p)}${yr ? ` (${yr})` : ""}${extra} [${p.slug}]`;
    }).join("; ");
    chunks.push(`${cat.label} (${matches.length} st): ${summary}.`);
  }

  return { chunks, hasCategoryList: cats.length > 0 };
}

function isFollowUpQuestion(question) {
  const qWords = wordsOf(question);
  return qWords.some((w) => FOLLOWUP_WORDS.has(w));
}

function searchPeople(queryText, tree) {
  const queryFold = fold(queryText);
  const queryTokens = tokens(queryText);
  const baseQTokens = baseQueryTokens(queryText);
  const queryPhraseRe = compilePhraseRegex(queryFold);
  const queryIds = extractPersonIds(queryText);
  const people = Object.values(tree.indis);

  const hits = people
    .map((person) => {
      const nScore = nameScore(person, queryTokens, queryFold, queryPhraseRe, queryIds);
      const evText = (person.events || [])
        .map((e) => [e.label, e.date, e.plac, e.detail].filter(Boolean).join(" "))
        .join(" ");
      const other = scoreText(
        `${person.birtPlac || ""} ${person.deatPlac || ""} ${person.occu || ""} ${person.resi || ""} ${person.milAkt || ""} ${(person.notes || []).join(" ")} ${(person.tags || []).join(" ")} ${evText}`,
        queryTokens,
        queryPhraseRe,
      );
      return { person, score: nScore + other, nameScore: nScore };
    })
    .filter((hit) => isStrongNameHit(hit.person, baseQTokens, queryFold, tree, queryIds) || isNameMention(hit.person, queryFold) || hit.score >= 4)
    .sort((a, b) => b.score - a.score || a.person.slug.localeCompare(b.person.slug));

  const uniqueNameHits = hits.filter((hit) => isStrongNameHit(hit.person, baseQTokens, queryFold, tree, queryIds)).slice(0, 3);
  const namedHits = uniqueNameHits.length
    ? uniqueNameHits
    : hits.filter((hit) => isNameMention(hit.person, queryFold)).slice(0, 3);

  return { queryFold, queryTokens, queryIds, hits, uniqueNameHits, namedHits };
}

export function retrieveContext(question, tree, history, options = {}) {
  if (!tree || tree.schemaVersion !== SCHEMA_VERSION || !tree.indis || !tree.fams) {
    return { context: "Arkivfilen saknas eller har fel version.", people: [], focus: [], grounded: false };
  }

  const homePerson = resolveHomePerson(tree, options?.homeId);
  const qFoldRaw = fold(question);
  const isSelfRef = wordsOf(qFoldRaw).some((w) => SELF_WORDS.has(w));

  const lastUserTurn = Array.isArray(history)
    ? [...history].reverse().find((turn) => turn?.role === "user" && turn.content)?.content || ""
    : "";

  // Always search on the current question alone first so old turns never pollute new topics.
  let res = searchPeople(question, tree);
  let agg = buildAggregateChunks(question, tree, res.queryFold, res.uniqueNameHits.length > 0);
  let reportHits = searchReports(tree, res.queryTokens, res.queryFold);

  const shouldBlendHistory = lastUserTurn
    && res.uniqueNameHits.length === 0
    && !isSelfRef
    && (isFollowUpQuestion(question) || (res.hits.length === 0 && agg.chunks.length === 0 && reportHits.length === 0));

  if (shouldBlendHistory) {
    const blended = `${lastUserTurn} ${question}`.trim();
    const resBlended = searchPeople(blended, tree);
    if (resBlended.hits.length > 0 || resBlended.uniqueNameHits.length > 0) {
      res = resBlended;
      agg = buildAggregateChunks(question, tree, fold(question), res.uniqueNameHits.length > 0);
      reportHits = searchReports(tree, res.queryTokens, res.queryFold);
    }
  }

  const { queryFold, queryTokens, hits, uniqueNameHits, namedHits } = res;
  const qWords = wordsOf(queryFold);
  const wantsKinship = qWords.some((w) => KINSHIP_WORDS.has(w));
  const mentionedHits = (namedHits.length
    ? namedHits
    : (agg.hasCategoryList ? hits.slice(0, 3) : hits.slice(0, 4))
  ).slice();

  const selfRelatives = isSelfRef ? resolveSelfRelatives(homePerson, tree, qFoldRaw) : [];
  if (isSelfRef && homePerson) {
    for (const rel of selfRelatives.slice().reverse()) {
      if (!mentionedHits.some((h) => h.person.id === rel.id)) {
        mentionedHits.unshift({ person: rel, score: 90, nameScore: 90 });
      }
    }
    if (!mentionedHits.some((h) => h.person.id === homePerson.id)) {
      mentionedHits.unshift({ person: homePerson, score: 85, nameScore: 85 });
    }
  }

  const chunks = [];
  const related = new Map();

  // Always tell the model who "home" ("jag") is, without marking unrelated questions as grounded.
  if (homePerson) {
    chunks.push(`Användarens valda hem-person i trädet ("jag", om inget annat sägs i chatten): ${personLabel(homePerson)} [${homePerson.slug}] ${homePerson.urlHash}.`);
  }

  // Exact shortest kinship path from home ("jag") to any matched target person when asking about relationships
  if (homePerson && (isSelfRef || wantsKinship)) {
    const targets = uniqueNameHits.length ? uniqueNameHits : namedHits;
    for (const hit of targets.slice(0, 2)) {
      if (hit.person.id === homePerson.id) continue;
      const pathStr = findKinshipPath(homePerson, hit.person, tree, 10);
      if (pathStr) {
        chunks.push(`Släktband från ${personLabel(homePerson)} [${homePerson.slug}] till ${personLabel(hit.person)} [${hit.person.slug}]: ${pathStr}.`);
      }
    }
  }

  // 1. Aggregate / overview / category lists first so the model always sees exact counts & lists
  chunks.push(...agg.chunks);

  // 2. Main reports (rapporter/*.md) before individual person excerpts
  const mainReportHits = reportHits.filter((r) => r.isMainReport);
  const sourceReportHits = reportHits.filter((r) => !r.isMainReport);
  for (const r of mainReportHits) {
    chunks.push(r.excerpt);
    for (const p of Object.values(tree.indis)) {
      if ((p.reports || []).some((pr) => pr.file === r.file)) related.set(p.id, p);
    }
  }

  // 3. Detailed person excerpts (generous limits for jobs, events, and notes)
  const compactAncestors = mentionedHits.length > 2 && !wantsKinship;
  const includeAncestors = mentionedHits.length <= 4 || wantsKinship || isSelfRef;
  for (let i = 0; i < mentionedHits.length; i++) {
    const hit = mentionedHits[i];
    chunks.push(personExcerpt(hit.person, tree, queryTokens, {
      primary: i === 0 || uniqueNameHits.includes(hit) || selfRelatives.some((r) => r.id === hit.person.id),
      includeAncestors,
      compactAncestors: compactAncestors && hit.person.id !== homePerson?.id,
    }));
    collectRelated(hit.person, tree, related);
  }

  // 4. Secondary source-clip notes (kallor/*.md) after person excerpts
  for (const r of sourceReportHits) {
    chunks.push(r.excerpt);
    for (const p of Object.values(tree.indis)) {
      if ((p.reports || []).some((pr) => pr.file === r.file)) related.set(p.id, p);
    }
  }

  if (!uniqueNameHits.length && !agg.hasCategoryList && !isSelfRef && mentionedHits.length > 1) {
    chunks.push("Flera personer kan passa frågan. Skilj dem åt med ID, årtal eller plats. Länka inte till en person om det är oklart vem som avses.");
  }

  const helpHits = SITE_HELP
    .map((item) => ({ item, score: item.keys.reduce((sum, key) => sum + (scoreText(question, [fold(key)], "") > 0 ? 5 : 0), 0) }))
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2);
  for (const hit of helpHits) {
    chunks.push(`Sajten, ${hit.item.title}: ${hit.item.text}`);
  }

  const hasAny = agg.chunks.length + reportHits.length + mentionedHits.length + helpHits.length > 0;
  if (!hasAny) {
    chunks.push("Inga träffar i arkivet för den här frågan.");
  }

  let context = chunks.join("\n\n");
  if (context.length > MAX_CONTEXT) context = context.slice(0, MAX_CONTEXT);
  return {
    context,
    people: [...related.values()],
    focus: agg.hasCategoryList ? [] : uniqueNameHits.map((hit) => hit.person),
    grounded: hasAny,
  };
}

export function pickLinks(answer, retrieved) {
  const text = fold(answer);
  const links = [];
  const add = (person) => {
    if (!person || links.some((item) => item.slug === person.slug)) return;
    links.push({
      slug: person.slug,
      urlHash: person.urlHash,
      label: person.nick || person.name,
    });
  };

  const pool = retrieved.people || [];
  const answerIds = extractPersonIds(answer);
  for (const person of pool) {
    if (person.slug && answerIds.has(fold(person.slug))) add(person);
  }

  const byName = new Map();
  for (const person of pool) {
    const key = fold(person.name);
    if (!key) continue;
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(person);
  }
  for (const [name, group] of byName) {
    if (name.length < 5 || !text.includes(name)) continue;
    if (group.length === 1) add(group[0]);
  }

  if (!links.length && (retrieved.focus || []).length === 1) add(retrieved.focus[0]);
  return links.slice(0, 3);
}

function cleanQuestion(value) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, MAX_QUESTION);
}

function cleanHistory(history) {
  if (!Array.isArray(history)) return [];
  return history.slice(-MAX_HISTORY).flatMap((turn) => {
    const role = turn?.role === "assistant" ? "assistant" : turn?.role === "user" ? "user" : "";
    const content = cleanQuestion(turn?.content).slice(0, MAX_TURN);
    return role && content ? [{ role, content }] : [];
  });
}

function answerText(result) {
  if (!result) return "";
  if (typeof result === "string") return result.trim();
  if (typeof result.response === "string") return result.response.trim();
  const content = result.choices?.[0]?.message?.content;
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part === "string" ? part : part?.text || "")).join("").trim();
  }
  return "";
}

export function tidyAnswer(text) {
  return String(text || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/^[\s\S]*<\/think>/i, "")
    .replace(/<\|?think\|?>[\s\S]*?<\|?\/?think\|?>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 2200);
}

let cachedTree = null;

export async function loadTree(env, request) {
  if (cachedTree) return cachedTree;
  if (!env.ASSETS) return null;
  const url = new URL("/data/tree-data.json", request.url);
  const response = await env.ASSETS.fetch(url);
  if (!response.ok) return null;
  const tree = await response.json();
  if (tree?.schemaVersion !== SCHEMA_VERSION) return null;
  cachedTree = tree;
  return tree;
}

export async function answerChat(request, env) {
  let payload;
  try {
    payload = await request.json();
  } catch {
    return { error: "Skriv en fråga först.", status: 400 };
  }
  const question = cleanQuestion(payload?.question);
  if (!question) return { error: "Skriv en fråga först.", status: 400 };
  if (!env.AI) return { error: "Frågehjälpen är inte tillgänglig just nu.", status: 503 };

  const tree = await loadTree(env, request);
  if (!tree) return { error: "Arkivet kunde inte läsas just nu.", status: 503 };

  const history = cleanHistory(payload?.history);
  const retrieved = retrieveContext(question, tree, history, { homeId: payload?.homeId });
  const system = [
    "Du är en vänlig hjälpreda för familjens privata släktarkiv.",
    "Svara tydligt, varmt och enkelt, så att även äldre släktingar förstår. Svara på samma språk som besökarens senaste fråga. Om språket är otydligt, svara på svenska.",
    "Använd bara uppgifterna under Arkivutdrag. Hitta inte på namn, årtal, platser, yrken eller släktskap.",
    "Om användaren skriver 'jag', 'mig', 'min', 'mitt' eller 'mina' utgår du från användarens valda hem-person i Arkivutdrag, om inte användaren uttryckligen säger att den är någon annan.",
    "Om utdragen inte räcker, säg det rakt: Det står inte i arkivet.",
    "När du nämner en person, använd personens namn (och gärna årtal eller ID om flera har samma namn).",
    "Du kan inte ändra några uppgifter.",
    "Ge gärna 2–6 tydliga meningar, eller en kort punktlista vid uppräkningar av flera personer, jobb eller händelser.",
  ].join(" ");

  const messages = [
    { role: "system", content: system },
    { role: "system", content: `Arkivutdrag:\n${retrieved.context || "Inga träffar i arkivet."}` },
    ...history,
    { role: "user", content: question },
  ];

  let result;
  try {
    result = await env.AI.run(CHAT_MODEL, {
      messages,
      max_tokens: 750,
      temperature: 0.2,
      store: false,
      chat_template_kwargs: { enable_thinking: false },
    });
  } catch {
    return { error: "Frågehjälpen kunde inte svara just nu. Försök igen om en stund.", status: 502 };
  }

  const answer = tidyAnswer(answerText(result));
  if (!answer) return { error: "Frågehjälpen kunde inte svara just nu. Försök igen om en stund.", status: 502 };
  return {
    answer,
    links: pickLinks(answer, retrieved),
    grounded: retrieved.grounded,
  };
}
