#!/usr/bin/env node
// Synthetic unit tests for worker/chat.js and worker/access.js.
// Uses strictly fictional data (no real family names or records).

import assert from "node:assert/strict";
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

console.log("Alla chatt- och Access-tester passerade.");
