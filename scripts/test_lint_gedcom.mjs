#!/usr/bin/env node
// Synthetic unit tests for scripts/lint_gedcom.mjs and sync_slakttrad.mjs --lint/--audit-out.
// Uses strictly fictional names and records (no real family data).

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildSourceAudit,
  formatAuditMarkdown,
  lintGedcom,
  normalizeSwedishName,
  parseGedcomDateInfo,
} from "./lint_gedcom.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SYNC_SCRIPT = path.join(__dirname, "sync_slakttrad.mjs");
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "gedcom-lint-test-"));

const HEAD = [
  "0 HEAD",
  "1 SOUR TEST",
  "1 GEDC",
  "2 VERS 5.5.1",
  "2 FORM LINEAGE-LINKED",
  "1 CHAR UTF-8",
  "1 LANG Swedish",
];

function writeGed(name, lines) {
  const file = path.join(tmpDir, name);
  fs.writeFileSync(file, lines.join("\r\n") + "\r\n", "utf8");
  return file;
}

function runSyncLint(gedPath, extraArgs = []) {
  return spawnSync(process.execPath, [SYNC_SCRIPT, "--check", `--gedcom=${gedPath}`, "--lint", ...extraArgs], {
    encoding: "utf8",
  });
}

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`✓ ${name}`);
}

try {
  test("normalizeSwedishName hanterar svensk historisk stavning och patronymikon", () => {
    assert.equal(normalizeSwedishName("Pehr /Swensson/"), normalizeSwedishName("Per /Svensson/"));
    assert.equal(normalizeSwedishName("Kierstin /Pehrsdotter/"), normalizeSwedishName("Kerstin /Persdr/"));
  });

  test("parseGedcomDateInfo hanterar ABT/BEF/AFT/BET/dubbeldatum utan fel", () => {
    assert.equal(parseGedcomDateInfo("ABT 1710").modifier, "ABT");
    assert.equal(parseGedcomDateInfo("BEF 1753").modifier, "BEF");
    assert.equal(parseGedcomDateInfo("AFT 1700").modifier, "AFT");
    assert.equal(parseGedcomDateInfo("BET 1705 AND 1712").modifier, "BET");
    assert.equal(parseGedcomDateInfo("12 FEB 1710/11").dual, true);
  });

  test("W-DEAT-BEFORE-BIRT och W-LIFESPAN varnar utan att faila", () => {
    const f = writeGed("lifespan.ged", [
      ...HEAD,
      "0 @I1@ INDI",
      "1 NAME Anna /Test/",
      "1 BIRT",
      "2 DATE 1800",
      "1 DEAT",
      "2 DATE 1795",
      "0 @I2@ INDI",
      "1 NAME Erik /Test/",
      "1 BIRT",
      "2 DATE 1700",
      "1 DEAT",
      "2 DATE 1810",
      "0 TRLR",
    ]);
    const r = runSyncLint(f);
    assert.equal(r.status, 0);
    assert.match(r.stderr, /\[W-DEAT-BEFORE-BIRT\] @I1@/);
    assert.match(r.stderr, /\[W-LIFESPAN\] @I2@/);
  });

  test("W-AGE-MOTHER, W-AGE-FATHER, W-CHILD-AFTER-MOTHER och W-CHILD-AFTER-FATHER (10 mån)", () => {
    const f = writeGed("bio.ged", [
      ...HEAD,
      "0 @I1@ INDI",
      "1 NAME Mor /Ung/",
      "1 SEX F",
      "1 BIRT",
      "2 DATE 1800",
      "1 DEAT",
      "2 DATE 10 JAN 1812",
      "1 FAMS @F1@",
      "0 @I2@ INDI",
      "1 NAME Far /Gammal/",
      "1 SEX M",
      "1 BIRT",
      "2 DATE 1710",
      "1 DEAT",
      "2 DATE 1 JAN 1812",
      "1 FAMS @F1@",
      "0 @I3@ INDI",
      "1 NAME Barn /Sent/",
      "1 SEX M",
      "1 BIRT",
      "2 DATE 1 DEC 1812",
      "1 FAMC @F1@",
      "0 @I4@ INDI",
      "1 NAME Barn /OK/",
      "1 SEX F",
      "1 BIRT",
      "2 DATE 1 SEP 1812",
      "1 FAMC @F2@",
      "0 @I5@ INDI",
      "1 NAME Far /OK/",
      "1 SEX M",
      "1 BIRT",
      "2 DATE 1785",
      "1 DEAT",
      "2 DATE 1 JAN 1812",
      "1 FAMS @F2@",
      "0 @F1@ FAM",
      "1 HUSB @I2@",
      "1 WIFE @I1@",
      "1 CHIL @I3@",
      "0 @F2@ FAM",
      "1 HUSB @I5@",
      "1 CHIL @I4@",
      "0 TRLR",
    ]);
    const r = runSyncLint(f);
    assert.equal(r.status, 0);
    assert.match(r.stderr, /\[W-AGE-MOTHER\] @I3@/);
    assert.match(r.stderr, /\[W-AGE-FATHER\] @I3@/);
    assert.match(r.stderr, /\[W-CHILD-AFTER-MOTHER\] @I3@/);
    assert.match(r.stderr, /\[W-CHILD-AFTER-FATHER\] @I3@/);
    assert.doesNotMatch(r.stderr, /\[W-CHILD-AFTER-FATHER\] @I4@/);
  });

  test("W-EV-AFTER-DEAT triggar på RESI efter död men inte på BURI/PROB/WILL eller pågående CENS-period", () => {
    const f = writeGed("post_death.ged", [
      ...HEAD,
      "0 @I1@ INDI",
      "1 NAME Test /Person/",
      "1 BIRT",
      "2 DATE 1850",
      "1 DEAT",
      "2 DATE 10 MAY 1892",
      "1 BURI",
      "2 DATE 18 MAY 1892",
      "1 PROB",
      "2 DATE 15 JUL 1892",
      "1 WILL",
      "2 DATE 20 JUL 1892",
      "1 CENS",
      "2 DATE FROM 1890 TO 1899",
      "1 RESI",
      "2 DATE 1895",
      "0 TRLR",
    ]);
    const r = runSyncLint(f);
    assert.equal(r.status, 0);
    assert.match(r.stderr, /\[W-EV-AFTER-DEAT\] @I1@.*RESI/);
    assert.doesNotMatch(r.stderr, /BURI|PROB|WILL|CENS/);
  });

  test("W-JULIAN-CAL hanterar svenska kalendern (30 FEB 1712) och övergången 17 feb -> 1 mars 1753", () => {
    const f = writeGed("calendar.ged", [
      ...HEAD,
      "0 @I1@ INDI",
      "1 NAME Kal /OK/",
      "1 BIRT",
      "2 DATE 30 FEB 1712",
      "1 EVEN OK före hopp",
      "2 DATE 17 FEB 1753",
      "1 EVEN OK efter hopp",
      "2 DATE 1 MAR 1753",
      "1 EVEN OK modifier",
      "2 DATE ABT 1710",
      "1 EVEN OK bef",
      "2 DATE BEF 1753",
      "1 EVEN OK aft",
      "2 DATE AFT 1700",
      "1 EVEN OK bet",
      "2 DATE BET 1705 AND 1712",
      "1 EVEN OK dual",
      "2 DATE 12 FEB 1710/11",
      "0 @I2@ INDI",
      "1 NAME Kal /Fel1/",
      "1 BIRT",
      "2 DATE @#DJULIAN@ 30 FEB 1712",
      "0 @I3@ INDI",
      "1 NAME Kal /Fel2/",
      "1 BIRT",
      "2 DATE 20 FEB 1753",
      "0 @I4@ INDI",
      "1 NAME Kal /Fel3/",
      "1 BIRT",
      "2 DATE @#DJULIAN@ 15 MAY 1755",
      "0 @I5@ INDI",
      "1 NAME Kal /JulianOK/",
      "1 BIRT",
      "2 DATE @#DJULIAN@ 20 FEB 1753",
      "0 TRLR",
    ]);
    const r = runSyncLint(f);
    assert.equal(r.status, 0);
    assert.doesNotMatch(r.stderr, /\[W-JULIAN-CAL\] @I1@/);
    assert.match(r.stderr, /\[W-JULIAN-CAL\] @I2@/);
    assert.match(r.stderr, /\[W-JULIAN-CAL\] @I3@/);
    assert.match(r.stderr, /\[W-JULIAN-CAL\] @I4@/);
    assert.doesNotMatch(r.stderr, /\[W-JULIAN-CAL\] @I5@/);
  });

  test("W-DUP-CANDIDATE matchar även förnamn + patronymikon utan soldatnamn/efternamn", () => {
    const f = writeGed("dup_patronymic.ged", [
      ...HEAD,
      "0 @I1@ INDI",
      "1 NAME Jonas /Nilsson Skog/",
      "1 SEX M",
      "1 BIRT",
      "2 DATE 1773",
      "0 @I2@ INDI",
      "1 NAME Jonas /Nilsson/",
      "1 SEX M",
      "1 BIRT",
      "2 DATE 1774",
      "0 TRLR",
    ]);
    const r = runSyncLint(f);
    assert.equal(r.status, 0);
    assert.match(r.stderr, /\[W-DUP-CANDIDATE\] @I1@\/@I2@/);
  });

  test("W-DUP-CANDIDATE och W-AI-NO-SOUR samt lintIgnore och --audit-out", () => {
    const f = writeGed("dup_sour.ged", [
      ...HEAD,
      "0 @I1@ INDI",
      "1 NAME Pehr /Swensson/",
      "1 SEX M",
      "1 _ORIG AI_NEW",
      "1 BIRT",
      "2 DATE 1750",
      "2 PLAC Testby, Testsocken, Testlän, Sverige",
      "0 @I2@ INDI",
      "1 NAME Per /Svensson/",
      "1 SEX M",
      "1 _ORIG AI_NEW",
      "1 BIRT",
      "2 DATE 1751",
      "2 SOUR @S1@",
      "0 @I3@ INDI",
      "1 NAME Per /Svensson/",
      "1 SEX M",
      "1 BIRT",
      "2 DATE 1780",
      "0 @S1@ SOUR",
      "1 TITL Test C:1",
      "0 TRLR",
    ]);
    const cfgPath = path.join(tmpDir, "ignore.config.json");
    fs.writeFileSync(cfgPath, JSON.stringify({
      schemaVersion: 1,
      defaultHomeId: "@I1@",
      roots: [{ id: "@I1@", displayName: "Pehr Swensson" }],
      lintIgnore: [{ code: "W-AI-NO-SOUR", id: "@I1@", reason: "Testacknowledge" }],
    }), "utf8");
    const auditOut = path.join(tmpDir, "audit.md");
    const r = runSyncLint(f, [`--config=${cfgPath}`, `--audit-out=${auditOut}`]);
    assert.equal(r.status, 0);
    assert.match(r.stderr, /\[W-DUP-CANDIDATE\] @I1@\/@I2@/);
    assert.doesNotMatch(r.stderr, /@I3@/);
    assert.doesNotMatch(r.stderr, /\[W-AI-NO-SOUR\] @I1@/);
    assert.doesNotMatch(r.stderr, /\[W-AI-NO-SOUR\] @I2@/);
    assert.match(r.stdout, /kvitterade=1/);
    assert.ok(fs.existsSync(auditOut));
    const md = fs.readFileSync(auditOut, "utf8");
    assert.match(md, /GEDCOM Source Audit & Linter Report/);
    assert.match(md, /Testsocken/);
    assert.match(md, /W-DUP-CANDIDATE/);
  });

  test("W-KALLOR-SIZE varnar mjukt över angiven gräns", () => {
    const dataRoot = path.join(tmpDir, "kallor_root");
    fs.mkdirSync(path.join(dataRoot, "kallor"), { recursive: true });
    fs.writeFileSync(path.join(dataRoot, "kallor", "big.bin"), Buffer.alloc(2 * 1024 * 1024, 0));
    const res = lintGedcom([], { indis: {}, fams: {} }, {}, { dataRoot, kallorWarnMB: 1 });
    assert.equal(res.active.length, 1);
    assert.equal(res.active[0].code, "W-KALLOR-SIZE");
    const audit = buildSourceAudit([], { indis: {}, fams: {} }, {});
    assert.match(formatAuditMarkdown(audit, res), /W-KALLOR-SIZE/);
  });

  console.log(`\nAlla ${passed} linter- och audittester passerade!`);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
