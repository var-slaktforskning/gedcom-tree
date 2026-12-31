#!/usr/bin/env node
// Synthetic unit tests for worker/chat.js and worker/access.js.
// Uses strictly fictional data (no real family names or records).

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { requireAccess } from "../worker/access.js";
import { extractPersonIds, pickLinks, retrieveContext, tidyAnswer } from "../worker/chat.js";

const tree = {
  schemaVersion: 1,
  indis: {
    "@I1@": {
      id: "@I1@",
      slug: "I1",
      urlHash: "#person-I1",
      name: "Anna Andersdotter",
      givn: "Anna",
      surn: "Andersdotter",
      birtDate: "1900",
      birtPlac: "Norrby",
      occu: "Lärarinna",
      famc: "",
      fams: [],
      notes: [],
      tags: [],
      events: [],
    },
    "@I14@": {
      id: "@I14@",
      slug: "I14",
      urlHash: "#person-I14",
      name: "Per Nilsson",
      givn: "Per",
      surn: "Nilsson",
      birtDate: "1850",
      birtPlac: "Sörby",
      occu: "Torpare",
      famc: "",
      fams: [],
      notes: [],
      tags: [],
      events: [],
    },
    "@I146@": {
      id: "@I146@",
      slug: "I146",
      urlHash: "#person-I146",
      name: "Erik Lindberg",
      givn: "Erik",
      surn: "Lindberg",
      birtDate: "1820",
      birtPlac: "Testby",
      resi: "Testby",
      occu: "Snickare",
      famc: "@F1@",
      fams: [],
      notes: ["Bodde hela livet i Testby."],
      tags: ["Hantverk"],
      events: [],
    },
    "@I150@": {
      id: "@I150@",
      slug: "I150",
      urlHash: "#person-I150",
      name: "Karl Lindberg",
      givn: "Karl",
      surn: "Lindberg",
      birtDate: "1790",
      birtPlac: "Testby",
      famc: "@F2@",
      fams: ["@F1@"],
      notes: [],
      tags: [],
      events: [],
    },
    "@I200@": {
      id: "@I200@",
      slug: "I200",
      urlHash: "#person-I200",
      name: "Lars Eriksson",
      givn: "Lars",
      surn: "Eriksson",
      birtDate: "1760",
      birtPlac: "Ekbacken",
      famc: "",
      fams: ["@F2@"],
      notes: [],
      tags: [],
      events: [],
    },
    "@I300@": {
      id: "@I300@",
      slug: "I300",
      urlHash: "#person-I300",
      name: "Anders Andersson",
      givn: "Anders",
      surn: "Andersson",
      birtDate: "1810",
      birtPlac: "Alby",
      famc: "",
      fams: [],
      notes: [],
      tags: [],
      events: [],
    },
    "@I301@": {
      id: "@I301@",
      slug: "I301",
      urlHash: "#person-I301",
      name: "Anders Andersson",
      givn: "Anders",
      surn: "Andersson",
      birtDate: "1840",
      birtPlac: "Dalby",
      famc: "",
      fams: [],
      notes: [],
      tags: [],
      events: [],
    },
  },
  fams: {
    "@F1@": { id: "@F1@", husb: "@I150@", wife: "", chil: ["@I146@"] },
    "@F2@": { id: "@F2@", husb: "@I200@", wife: "", chil: ["@I150@"] },
  },
};

const erik = retrieveContext("Vem var Erik Lindbergs farfar?", tree);
assert.match(erik.context, /Erik Lindberg/);
assert.match(erik.context, /Farfar: Lars Eriksson/);
assert.match(erik.context, /#person-I146/);
assert.equal(erik.focus[0].slug, "I146");

const follow = retrieveContext("Vem var hans farfar?", tree, [{ role: "user", content: "Berätta om Erik Lindberg" }]);
assert.match(follow.context, /Farfar: Lars Eriksson/);

const ambiguous = retrieveContext("Berätta om Anders Andersson", tree);
assert.equal(ambiguous.focus.length, 0, "Tvetydiga namn ska inte pekas ut som en enda person");
assert.match(ambiguous.context, /Flera personer kan passa frågan/);
const ambiguousLinks = pickLinks("Anders Andersson var bonde.", ambiguous);
assert.equal(ambiguousLinks.length, 0, "Tvetydigt namn ska inte ge en personlänk");

const links = pickLinks("Erik Lindbergs farfar var Lars Eriksson.", erik);
assert.ok(links.some((link) => link.slug === "I146"));
assert.ok(links.every((link) => link.urlHash === `#person-${link.slug}`));

assert.equal(tidyAnswer("<think>hemligt</think>Lars Eriksson var farfar."), "Lars Eriksson var farfar.");
assert.equal(tidyAnswer("Svar först</think>Erik Lindberg"), "Erik Lindberg");

const unknown = retrieveContext("Vad heter kungen av Mars?", tree);
assert.equal(unknown.grounded, false);

assert.deepEqual([...extractPersonIds("Berätta om I146 och @I146@")], ["i146"]);
assert.equal(extractPersonIds("I146").has("i1"), false);
assert.equal(extractPersonIds("I146").has("i14"), false);

const byId = retrieveContext("Berätta om I146", tree);
assert.equal(byId.focus.length, 1);
assert.equal(byId.focus[0].slug, "I146");
assert.match(byId.context, /Erik Lindberg/);
assert.doesNotMatch(byId.context, /Anna Andersdotter/);
assert.doesNotMatch(byId.context, /Per Nilsson/);

const idLinks = pickLinks("Läs mer om I146.", {
  people: [tree.indis["@I1@"], tree.indis["@I14@"], tree.indis["@I146@"]],
  focus: [],
});
assert.deepEqual(idLinks.map((link) => link.slug), ["I146"]);

const place = retrieveContext("Vilka bodde i Testby?", tree);
assert.equal(place.grounded, true);
assert.match(place.context, /Testby/i);
assert.equal(place.focus.length, 0, "Platsfrågor ska inte autolänka en person");

const occupation = retrieveContext("Vem var snickare?", tree);
assert.equal(occupation.grounded, true);
assert.match(occupation.context, /Erik Lindberg/);

const surname = retrieveContext("Berätta om Lindberg", tree);
assert.equal(surname.grounded, true);
assert.match(surname.context, /Lindberg/);
assert.equal(surname.focus.length, 0, "Efternamn med flera bärare ska inte autolänkas");

// Access check must fail closed when ACCESS_TEAM_DOMAIN is unset.
const fakeJwt = "eyJhbGciOiJSUzI1NiIsImtpZCI6InRlc3QifQ.eyJleHAiOjk5OTk5OTk5OTksImlzcyI6Imh0dHBzOi8vZXhhbXBsZS5jbG91ZGZsYXJlYWNjZXNzLmNvbSJ9.c2ln";
const req = new Request("https://example.com/api/chat", {
  method: "POST",
  headers: { "Cf-Access-Jwt-Assertion": fakeJwt },
});
const denied = await requireAccess(req, {}, {});
assert.equal(denied.ok, false);
assert.equal(denied.response.status, 403);

const noToken = await requireAccess(new Request("https://example.com/api/chat", { method: "POST" }), {}, {});
assert.equal(noToken.ok, false);
assert.equal(noToken.response.status, 401);

// New retrieval quality tests (strictly synthetic data)
const richTree = {
  schemaVersion: 1,
  indis: {
    "@I10@": {
      id: "@I10@",
      slug: "I10",
      urlHash: "#person-I10",
      name: "Susanna Testqvist",
      birtYear: 1811,
      birtPlac: "Småland",
      famc: "",
      fams: [],
      notes: [],
      tags: [],
      events: [],
    },
    "@I11@": {
      id: "@I11@",
      slug: "I11",
      urlHash: "#person-I11",
      name: "Klas Utvandrare",
      birtYear: 1880,
      birtPlac: "Testby",
      famc: "",
      fams: [],
      notes: ["For till Amerika 1905."],
      tags: ["Emigrant"],
      events: [{ kind: "EMIG", label: "Utvandring", date: "1905", plac: "USA" }],
    },
    "@I12@": {
      id: "@I12@",
      slug: "I12",
      urlHash: "#person-I12",
      name: "Oskar Fält",
      birtYear: 1785,
      deatYear: 1850,
      birtPlac: "Åland",
      occu: "Soldat",
      famc: "",
      fams: [],
      notes: ["Fången på Åland 1809."],
      tags: ["Soldat", "Krig"],
      events: [{ kind: "EVEN", label: "Reträtt från Åland", date: "MAR 1809", plac: "Åland" }],
    },
    "@I13@": {
      id: "@I13@",
      slug: "I13",
      urlHash: "#person-I13",
      name: "Maja Mångsysslare",
      birtYear: 1930,
      occu: "Roll ett",
      occus: [
        { val: "Första långa yrkesbeskrivningen på ett fiktivt företag", date: "FROM 1950 TO 1955" },
        { val: "Andra långa yrkesbeskrivningen på ett annat fiktivt företag", date: "FROM 1955 TO 1965" },
        { val: "Tredje långa yrkesbeskrivningen på tredje fiktiva företaget", date: "FROM 1965 TO 1985" },
        { val: "Slutjobb hos Testbolaget", date: "FROM 1985 TO 1995" },
      ],
      famc: "",
      fams: [],
      notes: [
        "Kort första notis.",
        "Detaljerad andra anteckning med det viktiga ordet fyrtornet i texten.",
      ],
      tags: [],
      events: [],
    },
  },
  fams: {
    "@F10@": { id: "@F10@", husb: "@I11@", wife: "@I12@", chil: ["@C1@", "@C2@", "@C3@", "@C4@", "@C5@"] },
  },
  reportTexts: {
    "rapporter/Testbrand_1822.md": "# Testbranden 1822\n\nUnder vintern 1822 brann ett torp i Testby ned. Ingen skadades allvarligt.",
  },
};

// "USA" must match emigrant @I11@, NOT substring in "Susanna" (@I10@)
const usa = retrieveContext("Vilka emigrerade till USA?", richTree);
assert.equal(usa.grounded, true);
assert.match(usa.context, /Klas Utvandrare/);
assert.doesNotMatch(usa.context, /Susanna Testqvist/);

// "Åland" must match @I12@, NOT substring in "Småland" (@I10@)
const aland = retrieveContext("Vad hände på Åland 1809?", richTree);
assert.match(aland.context, /Oskar Fält/);
assert.doesNotMatch(aland.context, /Susanna Testqvist/);

// Plural "soldater" matches tag "Soldat"
const soldiers = retrieveContext("Vilka soldater finns i släkten?", richTree);
assert.match(soldiers.context, /Soldater \(1 st\): Oskar Fält/);

// Reports are searched even when keyword is only in reportTexts
const brand = retrieveContext("Berätta om testbranden 1822", richTree);
assert.equal(brand.grounded, true);
assert.match(brand.context, /Testbranden 1822/);

// Overview / oldest aggregates
const stats = retrieveContext("Hur många personer finns i trädet?", richTree);
assert.match(stats.context, /4 personer/);
const oldest = retrieveContext("Vem är äldst i släkten?", richTree);
assert.match(oldest.context, /Oskar Fält \(f\. 1785/);

// Long occus[] and notes[1] are not cut off at 140/240 chars
const maja = retrieveContext("Vilka jobb hade Maja Mångsysslare?", richTree);
assert.match(maja.context, /Slutjobb hos Testbolaget/);
assert.match(maja.context, /fyrtornet/);

// Unrelated new question is not polluted by previous history turn
const unpolluted = retrieveContext("Vilka soldater finns i släkten?", richTree, [
  { role: "user", content: "Berätta om Maja Mångsysslare" },
]);
assert.match(unpolluted.context, /Oskar Fält/);
assert.doesNotMatch(unpolluted.context, /Maja Mångsysslare/);

// Home person ("jag") tests
const homeFarfar = retrieveContext("Vem är min farfar?", tree, [], { homeId: "@I146@" });
assert.equal(homeFarfar.grounded, true);
assert.match(homeFarfar.context, /hem-person.*Erik Lindberg/i);
assert.match(homeFarfar.context, /Farfar: Lars Eriksson/);

const homeFar = retrieveContext("Berätta om min far", tree, [], { homeId: "@I146@" });
assert.equal(homeFar.grounded, true);
assert.match(homeFar.context, /Karl Lindberg \[I150\]/);

const homePath = retrieveContext("Hur är jag släkt med Lars Eriksson?", tree, [], { homeId: "@I146@" });
assert.match(homePath.context, /Släktband från Erik Lindberg \[I146\] till Lars Eriksson \[I200\]:/);

const homeUnrelated = retrieveContext("Vad heter kungen av Mars?", tree, [], { homeId: "@I146@" });
assert.equal(homeUnrelated.grounded, false, "Hem-person ensam ska inte göra orelaterade frågor grounded");
assert.match(homeUnrelated.context, /Erik Lindberg/);

const badHome = retrieveContext("Vad heter kungen av Mars?", tree, [], { homeId: "../../etc/passwd" });
assert.equal(badHome.grounded, false);
assert.doesNotMatch(badHome.context, /hem-person/i);

// PR #14 review regression tests:
// 1. Single query word "Anders" must NOT become a strong hit on "Anders Andersson"
const dupAndersTree = {
  schemaVersion: 1,
  indis: {
    "@I1@": { id: "@I1@", slug: "I1", urlHash: "#person-I1", name: "Anders Andersson", birtYear: 1810, famc: "", fams: [], notes: [], tags: [], events: [] },
    "@I2@": { id: "@I2@", slug: "I2", urlHash: "#person-I2", name: "Anders Lind", birtYear: 1820, famc: "", fams: [], notes: [], tags: [], events: [] },
  },
  fams: {},
};
const andersHit = retrieveContext("Anders", dupAndersTree);
assert.equal(andersHit.focus.length, 0, "Ett enda frågeord ska inte ge stark namnträff på Anders Andersson");

// 2a. Real pronoun follow-up blends previous turn
const followMaja = retrieveContext("Vad jobbade hon med?", richTree, [
  { role: "user", content: "Berätta om Maja Mångsysslare" },
]);
assert.match(followMaja.context, /Maja Mångsysslare/);
assert.match(followMaja.context, /Slutjobb hos Testbolaget/);

// 2b. Unrelated question with "När" does NOT pull in Maja from previous turn
const narSoldiers = retrieveContext("När levde soldaterna?", richTree, [
  { role: "user", content: "Berätta om Maja Mångsysslare" },
]);
assert.match(narSoldiers.context, /Oskar Fält/);
assert.doesNotMatch(narSoldiers.context, /Maja Mångsysslare/);

// 2c. "Vem hade flest barn?" after Maja does NOT pull in Maja and returns Barnrikaste familjerna
const mostChildren = retrieveContext("Vem hade flest barn?", richTree, [
  { role: "user", content: "Berätta om Maja Mångsysslare" },
]);
assert.match(mostChildren.context, /Barnrikaste familjerna:/);
assert.doesNotMatch(mostChildren.context, /Maja Mångsysslare/);

// 3. Single-person question with "gammal" must NOT inject Längst livslängd or Arkivöversikt
const oskarAge = retrieveContext("Hur gammal blev Oskar Fält?", richTree);
assert.match(oskarAge.context, /Oskar Fält/);
assert.doesNotMatch(oskarAge.context, /Längst livslängd:/);
assert.doesNotMatch(oskarAge.context, /Arkivöversikt:/);

// 5. farmor / morfar / mormor + meta.defaultHomeId fallback (neutral names without kinship words)
const gpTree = {
  schemaVersion: 1,
  meta: { defaultHomeId: "@I1@" },
  indis: {
    "@I1@": { id: "@I1@", slug: "I1", urlHash: "#person-I1", name: "Nora Holm", famc: "@F1@", fams: [], notes: [], tags: [], events: [] },
    "@I2@": { id: "@I2@", slug: "I2", urlHash: "#person-I2", name: "Per Holm", famc: "@F2@", fams: ["@F1@"], notes: [], tags: [], events: [] },
    "@I3@": { id: "@I3@", slug: "I3", urlHash: "#person-I3", name: "Eva Ek", famc: "@F3@", fams: ["@F1@"], notes: [], tags: [], events: [] },
    "@I4@": { id: "@I4@", slug: "I4", urlHash: "#person-I4", name: "Astrid Holm", famc: "", fams: ["@F2@"], occu: "Bagare", notes: [], tags: [], events: [] },
    "@I5@": { id: "@I5@", slug: "I5", urlHash: "#person-I5", name: "Bengt Ek", famc: "", fams: ["@F3@"], occu: "Urmakare", notes: [], tags: [], events: [] },
    "@I6@": { id: "@I6@", slug: "I6", urlHash: "#person-I6", name: "Clara Ek", famc: "", fams: ["@F3@"], occu: "Sömmerska", notes: [], tags: [], events: [] },
  },
  fams: {
    "@F1@": { id: "@F1@", husb: "@I2@", wife: "@I3@", chil: ["@I1@"] },
    "@F2@": { id: "@F2@", husb: "", wife: "@I4@", chil: ["@I2@"] },
    "@F3@": { id: "@F3@", husb: "@I5@", wife: "@I6@", chil: ["@I3@"] },
  },
};
const gpRes = retrieveContext("Berätta om min farmor, morfar och mormor", gpTree);
assert.match(gpRes.context, /Nora Holm \[I1\]/, "Ska falla tillbaka på meta.defaultHomeId");
assert.match(gpRes.context, /Astrid Holm \[I4\].*Bagare/);
assert.match(gpRes.context, /Bengt Ek \[I5\].*Urmakare/);
assert.match(gpRes.context, /Clara Ek \[I6\].*Sömmerska/);

// --- Safe Markdown parser & DOM renderer tests (web/chat.js) ---
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const chatJsSource = fs.readFileSync(path.join(__dirname, "..", "web", "chat.js"), "utf8");
const mdMatch = chatJsSource.match(/\/\* CHAT_MARKDOWN_START \*\/([\s\S]*?)\/\* CHAT_MARKDOWN_END \*\//);
assert.ok(mdMatch, "web/chat.js must contain CHAT_MARKDOWN_START/END markers");
const { parseChatInline, parseChatMarkdown, renderChatMarkdown } = new Function(
  `${mdMatch[1]}\nreturn { parseChatInline, parseChatMarkdown, renderChatMarkdown };`
)();

function makeMockDoc() {
  function makeNode(tag) {
    return {
      tag,
      attrs: {},
      children: [],
      textContent: "",
      setAttribute(name, value) {
        this.attrs[name] = String(value);
      },
      appendChild(child) {
        this.children.push(child);
        return child;
      },
    };
  }
  return {
    createDocumentFragment() { return makeNode("#fragment"); },
    createElement(tag) { return makeNode(tag); },
    createTextNode(text) { return { tag: "#text", text }; },
  };
}

function serializeMock(node) {
  if (node.tag === "#text") return node.text;
  if (node.tag === "#fragment") return node.children.map(serializeMock).join("");
  if (node.tag === "br" || node.tag === "hr") return `<${node.tag}>`;
  const attrStr = Object.entries(node.attrs || {})
    .map(([k, v]) => ` ${k}="${v}"`)
    .join("");
  if (node.children.length === 0) return `<${node.tag}${attrStr}>${node.textContent}</${node.tag}>`;
  return `<${node.tag}${attrStr}>${node.children.map(serializeMock).join("")}</${node.tag}>`;
}

function collectTags(node, out = []) {
  if (node.tag && node.tag !== "#fragment" && node.tag !== "#text") out.push(node.tag);
  for (const child of node.children || []) collectTags(child, out);
  return out;
}

const renderMd = (src) => {
  const frag = renderChatMarkdown(src, makeMockDoc());
  return { html: serializeMock(frag), tags: collectTags(frag) };
};

// LLM-style soldier bullet list (fictional names only)
const listSample = [
  "Ja, här är en lista:",
  "",
  "* **Test Persson** (1700–1760), Soldat.",
  "* **Anna Svensdotter** (1725–1790), *Lantbrukare*.",
  "- **Per Karlsson** (`I146`), Ryttare.",
].join("\n");
const listOut = renderMd(listSample);
assert.equal(
  listOut.html,
  "<p>Ja, här är en lista:</p><ul><li><strong>Test Persson</strong> (1700–1760), Soldat.</li><li><strong>Anna Svensdotter</strong> (1725–1790), <em>Lantbrukare</em>.</li><li><strong>Per Karlsson</strong> (<code>I146</code>), Ryttare.</li></ul>"
);

// Ordered list, headings, blockquote, hr, fenced code, single-newline <br>
const richMd = [
  "## Rubrik",
  "#### Underrubrik",
  "Rad ett",
  "Rad två",
  "",
  "1. Första",
  "2. Andra",
  "",
  "> Citat **viktigt**",
  "",
  "---",
  "",
  "```",
  "I146 <raw>",
  "```",
].join("\n");
const richOut = renderMd(richMd);
assert.equal(
  richOut.html,
  "<h3>Rubrik</h3><h4>Underrubrik</h4><p>Rad ett<br>Rad två</p><ol><li>Första</li><li>Andra</li></ol><blockquote><p>Citat <strong>viktigt</strong></p></blockquote><hr><pre><code>I146 <raw></code></pre>"
);

// Inline variants: bold, italic, bold+italic, strike, nested, escaped
assert.equal(
  renderMd("**fet** __också__ *kursiv* _också_ ***både*** ~~struken~~").html,
  "<p><strong>fet</strong> <strong>också</strong> <em>kursiv</em> <em>också</em> <strong><em>både</em></strong> <del>struken</del></p>"
);
assert.equal(
  renderMd("**fet *och kursiv* fet**").html,
  "<p><strong>fet <em>och kursiv</em> fet</strong></p>"
);
assert.equal(
  renderMd("\\*inte kursiv\\* \\`inte kod\\`").html,
  "<p>*inte kursiv* `inte kod`</p>"
);

// Edge cases: math asterisks, snake_case, unclosed delimiter
assert.equal(renderMd("2 * 3 * 4").html, "<p>2 * 3 * 4</p>");
assert.equal(renderMd("foo_bar_baz och I_123").html, "<p>foo_bar_baz och I_123</p>");
assert.equal(renderMd("**oavslutad fetstil").html, "<p>**oavslutad fetstil</p>");
assert.ok(Array.isArray(parseChatInline("vanlig text")));
assert.ok(Array.isArray(parseChatMarkdown("vanlig text")));

// XSS safety: raw HTML tags must become inert text nodes, never real elements
const xssOut = renderMd('<script>alert(1)</script> <img src=x onerror=alert(1)> **ok**');
assert.ok(!xssOut.tags.includes("script"), "script tag must never be created");
assert.ok(!xssOut.tags.includes("img"), "img tag must never be created");
assert.ok(xssOut.tags.includes("strong"), "markdown bold still renders safely");

// PR #16 review items:
// 1. Loose ordered and unordered lists (blank line between items) stay in one list
assert.equal(
  renderMd("1. **A**\n\n2. **B**\n\n3. C").html,
  "<ol><li><strong>A</strong></li><li><strong>B</strong></li><li>C</li></ol>"
);
assert.equal(
  renderMd("* A\n\n* B\n\n* C").html,
  "<ul><li>A</li><li>B</li><li>C</li></ul>"
);

// 2. Non-1 ordered list preserves start attribute
assert.equal(
  renderMd("3. Tredje\n4. Fjärde").html,
  '<ol start="3"><li>Tredje</li><li>Fjärde</li></ol>'
);

// 3. Trailing '#' attached to text is preserved; space-separated ATX closing hashes are stripped
assert.equal(renderMd("## Språk C#").html, "<h3>Språk C#</h3>");
assert.equal(renderMd("## Rubrik ##").html, "<h3>Rubrik</h3>");

// 4. Indented continuation lines and nested sublists
assert.equal(
  renderMd("* rad ett\n  fortsättning").html,
  "<ul><li>rad ett<br>fortsättning</li></ul>"
);
assert.equal(
  renderMd("1. Topp\n   - under\n   - under två\n2. Nästa").html,
  "<ol><li>Topp<ul><li>under</li><li>under två</li></ul></li><li>Nästa</li></ol>"
);
assert.equal(
  renderMd("1. Topp\n   - under\n\n2. Nästa").html,
  "<ol><li>Topp<ul><li>under</li></ul></li><li>Nästa</li></ol>"
);

// 5. CommonMark backslash escapes at line start and inline
assert.equal(renderMd("\\# inte rubrik").html, "<p># inte rubrik</p>");
assert.equal(renderMd("1\\. inte lista").html, "<p>1. inte lista</p>");
assert.equal(renderMd("\\- inte punkt").html, "<p>- inte punkt</p>");
assert.equal(renderMd("\\> inte citat").html, "<p>> inte citat</p>");
assert.equal(renderMd("\\\\*kursiv*").html, "<p>\\<em>kursiv</em></p>");

// PR #16 round 2 review items:
// 1. Only ordered list starting at 1 may interrupt a paragraph (years at line start stay in paragraph)
assert.equal(
  renderMd("Han föddes i Testby och flyttade\n1850. Sedan gifte han sig").html,
  "<p>Han föddes i Testby och flyttade<br>1850. Sedan gifte han sig</p>"
);
assert.equal(
  renderMd("Text före lista\n1. Första punkten").html,
  "<p>Text före lista</p><ol><li>Första punkten</li></ol>"
);

// 2. Indented continuation paragraph after blank line stays inside the list item
assert.equal(
  renderMd("- a\n\n  stycke i punkt\n- b").html,
  "<ul><li>a<br>stycke i punkt</li><li>b</li></ul>"
);

// 3. Spaced horizontal rules
assert.equal(renderMd("* * *").html, "<hr>");
assert.equal(renderMd("- - -").html, "<hr>");
assert.equal(renderMd("_ _ _").html, "<hr>");

// PR #16 round 3 review item: indented heading & quote end the list and render as heading/blockquote
assert.equal(renderMd("- a\n\n  ## rubrik").html, "<ul><li>a</li></ul><h3>rubrik</h3>");
assert.equal(renderMd("- a\n\n  > citat").html, "<ul><li>a</li></ul><blockquote><p>citat</p></blockquote>");
assert.equal(renderMd("- a\n  ## rubrik").html, "<ul><li>a</li></ul><h3>rubrik</h3>");
assert.equal(renderMd("- a\n  > citat").html, "<ul><li>a</li></ul><blockquote><p>citat</p></blockquote>");

// Brott & straff category tests (strictly synthetic data, keeps richTree at 4 people)
const crimeTree = {
  schemaVersion: 1,
  indis: {
    "@I50@": {
      id: "@I50@",
      slug: "I50",
      urlHash: "#person-I50",
      name: "Stina Testman",
      birtYear: 1760,
      birtPlac: "Testby",
      famc: "",
      fams: [],
      notes: [],
      tags: ["Brott & straff"],
      events: [{ kind: "EVEN", label: "Dömd vid häradsrätten", date: "1788", plac: "Testby" }],
    },
    "@I51@": {
      id: "@I51@",
      slug: "I51",
      urlHash: "#person-I51",
      name: "Nils Granne",
      birtYear: 1765,
      birtPlac: "Testby",
      famc: "",
      fams: [],
      notes: [],
      tags: [],
      events: [],
    },
  },
  fams: {},
};
const crimeByBrott = retrieveContext("Vilka i släkten dömdes för brott?", crimeTree);
assert.match(crimeByBrott.context, /Brott & straff \(1 st\): Stina Testman/);
const crimeByStraff = retrieveContext("Finns det någon som fick straff?", crimeTree);
assert.match(crimeByStraff.context, /Brott & straff \(1 st\): Stina Testman/);
const colloquialDom = retrieveContext("Var bodde dom i Testby?", crimeTree);
assert.doesNotMatch(colloquialDom.context, /Brott & straff \(/);

console.log("Alla chatt- och Access-tester passerade.");
