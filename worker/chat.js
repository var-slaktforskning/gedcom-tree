// Read-only family chat. Retrieves short excerpts from data/tree-data.json
// and asks Workers AI. Conversations are not stored.

export const CHAT_MODEL = "@cf/zai-org/glm-4.7-flash";
const MAX_QUESTION = 400;
const MAX_HISTORY = 4;
const MAX_TURN = 400;
const MAX_CONTEXT = 5500;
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
    keys: ["statistik", "yrke", "livslängd"],
    title: "Statistik",
    text: "Statistik visar täckning per generation, livslängd, vanliga namn och yrken, räknat från din hem-person.",
  },
  {
    keys: ["filter", "tagg", "soldat", "ledtråd"],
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
  "och", "att", "det", "den", "som", "for", "med", "har", "var", "vad", "vem", "vilka", "vilken",
  "hur", "kan", "jag", "min", "mitt", "mina", "om", "till", "fran", "pa", "en", "ett",
  "de", "dem", "denna", "detta", "ar", "finns", "beratta", "snalla", "hans", "hennes",
  "deras", "heter", "gjorde", "blev", "dog", "foddes", "fraga",
]);

function fold(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

function tokens(query) {
  const raw = fold(query)
    .split(/[^a-z0-9åäö]+/i)
    .map((part) => part.trim())
    .filter((part) => part.length >= 3 && !STOP.has(part));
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

function describeAncestor(person) {
  const born = eventBits(person.birtDate, person.birtPlac);
  return `${personLabel(person)}${born ? `, född ${born}` : ""} [${person.slug}] ${person.urlHash}`;
}

function ancestorLine(person, tree) {
  const bits = [];
  const add = (label, who) => {
    if (who) bits.push(`${label}: ${describeAncestor(who)}`);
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
    for (const [label, gpPerson] of [[ff, gp.father], [fm, gp.mother]]) {
      if (!gpPerson) continue;
      const gg = parentsOf(gpPerson, tree);
      add(`${label}s far`, gg.father);
      add(`${label}s mor`, gg.mother);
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
  if (children.length) parts.push(`Barn: ${children.slice(0, 8).join(", ")}`);
  if (siblings.length) parts.push(`Syskon: ${siblings.slice(0, 8).join(", ")}`);
  return parts.join(". ");
}

function personExcerpt(person, tree) {
  const reports = (person.reports || []).map((item) => item.title).filter(Boolean).slice(0, 2).join("; ");
  const note = clip((person.notes || [])[0] || "", 240);
  const events = (person.events || [])
    .filter((event) => event && !event.minor && event.kind !== "CENS")
    .slice(0, 4)
    .map((event) => [event.label, event.date, event.plac].filter(Boolean).join(" "))
    .join("; ");
  return [
    `${personLabel(person)} [${person.slug}] ${person.urlHash}`,
    eventBits(person.birtDate, person.birtPlac) ? `Född: ${eventBits(person.birtDate, person.birtPlac)}` : "",
    eventBits(person.deatDate, person.deatPlac) ? `Död: ${eventBits(person.deatDate, person.deatPlac)}` : "",
    person.occu ? `Yrke: ${clip(person.occu, 140)}` : "",
    relativesLine(person, tree),
    ancestorLine(person, tree),
    reports ? `Berättelse: ${reports}` : "",
    events ? `Händelser: ${clip(events, 220)}` : "",
    note ? `Anteckning: ${note}` : "",
  ].filter(Boolean).join(". ");
}

function scoreText(haystack, queryTokens, queryFold) {
  const text = fold(haystack);
  if (!text) return 0;
  let score = 0;
  if (queryFold.length >= 4 && text.includes(queryFold)) score += 12;
  for (const token of queryTokens) {
    if (text.includes(token)) score += token.length >= 6 ? 4 : 2;
  }
  return score;
}

export function extractPersonIds(text) {
  const ids = new Set();
  const re = /(?<![a-z0-9])@?(i\d+)@?(?![a-z0-9])/gi;
  for (const match of String(text || "").matchAll(re)) ids.add(match[1].toLowerCase());
  return ids;
}

function nameScore(person, queryTokens, queryFold, queryIds) {
  const names = [person.name, person.nick, person.givn, person.surn, ...(person.alt || [])]
    .filter(Boolean)
    .join(" ");
  let score = scoreText(names, queryTokens, queryFold) * 3;
  const foldedName = fold(person.name);
  if (foldedName && queryFold.includes(foldedName) && foldedName.length >= 5) score += 18;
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

function matchedNameTokens(person, queryTokens) {
  const nameTokens = tokens([person.name, person.nick, person.givn, person.surn, ...(person.alt || [])].filter(Boolean).join(" "));
  return queryTokens.filter((token) => nameTokens.includes(token));
}

function peopleWithName(tree, name) {
  const key = fold(name);
  return Object.values(tree.indis).filter((person) => fold(person.name) === key);
}

function isStrongNameHit(person, queryTokens, queryFold, tree, queryIds) {
  if (person.slug && queryIds.has(fold(person.slug))) return true;
  const foldedName = fold(person.name);
  if (foldedName.length >= 5 && queryFold.includes(foldedName) && peopleWithName(tree, person.name).length === 1) {
    return true;
  }
  const matched = matchedNameTokens(person, queryTokens);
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
  const foldedName = fold(person.name);
  return foldedName.length >= 5 && queryFold.includes(foldedName);
}

export function retrieveContext(question, tree, history) {
  if (!tree || tree.schemaVersion !== SCHEMA_VERSION || !tree.indis || !tree.fams) {
    return { context: "Arkivfilen saknas eller har fel version.", people: [], grounded: false };
  }
  const historyText = Array.isArray(history)
    ? history.filter((turn) => turn?.role === "user").map((turn) => turn.content).join(" ")
    : "";
  const combined = `${historyText} ${question}`.trim();
  const queryFold = fold(combined);
  const queryTokens = tokens(combined);
  const queryIds = extractPersonIds(combined);
  const people = Object.values(tree.indis);
  const hits = people
    .map((person) => {
      const nScore = nameScore(person, queryTokens, queryFold, queryIds);
      const other = scoreText(
        `${person.birtPlac || ""} ${person.deatPlac || ""} ${person.occu || ""} ${person.resi || ""} ${(person.notes || []).join(" ")} ${(person.tags || []).join(" ")}`,
        queryTokens,
        queryFold,
      );
      return { person, score: nScore + other, nameScore: nScore };
    })
    .filter((hit) => isStrongNameHit(hit.person, queryTokens, queryFold, tree, queryIds) || isNameMention(hit.person, queryFold) || hit.score >= 4)
    .sort((a, b) => b.score - a.score || a.person.slug.localeCompare(b.person.slug));

  const uniqueNameHits = hits.filter((hit) => isStrongNameHit(hit.person, queryTokens, queryFold, tree, queryIds)).slice(0, 3);
  const namedHits = uniqueNameHits.length
    ? uniqueNameHits
    : hits.filter((hit) => isNameMention(hit.person, queryFold)).slice(0, 3);
  const mentionedHits = namedHits.length ? namedHits : hits.slice(0, 5);

  const chunks = [];
  const related = new Map();
  for (const hit of mentionedHits) {
    chunks.push(personExcerpt(hit.person, tree));
    collectRelated(hit.person, tree, related);
  }
  if (!uniqueNameHits.length && mentionedHits.length > 1) {
    chunks.push("Flera personer kan passa frågan. Skilj dem åt med ID, årtal eller plats. Länka inte till en person om det är oklart vem som avses.");
  }

  const helpHits = SITE_HELP
    .map((item) => ({ item, score: item.keys.reduce((sum, key) => sum + (queryFold.includes(fold(key)) ? 5 : 0), 0) }))
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2);
  for (const hit of helpHits) {
    chunks.push(`Sajten, ${hit.item.title}: ${hit.item.text}`);
  }

  if (!mentionedHits.length && !helpHits.length) {
    chunks.push("Inga träffar i arkivet för den här frågan.");
  }

  let context = chunks.join("\n");
  if (context.length > MAX_CONTEXT) context = context.slice(0, MAX_CONTEXT);
  return {
    context,
    people: [...related.values()],
    focus: uniqueNameHits.map((hit) => hit.person),
    grounded: mentionedHits.length + helpHits.length > 0,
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
    .slice(0, 900);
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
  const retrieved = retrieveContext(question, tree, history);
  const system = [
    "Du är en vänlig hjälpreda för familjens privata släktarkiv.",
    "Svara kort på svenska, varmt och enkelt, så att även äldre släktingar förstår.",
    "Använd bara uppgifterna under Arkivutdrag. Hitta inte på namn, årtal, platser eller släktskap.",
    "Om utdragen inte räcker, säg det rakt: Det står inte i arkivet.",
    "När du nämner en person, använd personens namn. Hitta inte på andra personer med samma namn.",
    "Du kan inte ändra några uppgifter.",
    "Skriv högst 80 ord. Använd inte rubriker eller punktlistor om det inte behövs.",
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
      max_tokens: 400,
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
