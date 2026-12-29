#!/usr/bin/env node
// Synthetic unit tests for scripts/export_clean_gedcom.mjs.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanGedcomContent } from "./export_clean_gedcom.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SYNC_SCRIPT = path.join(__dirname, "sync_slakttrad.mjs");
const EXPORT_SCRIPT = path.join(__dirname, "export_clean_gedcom.mjs");
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "gedcom-clean-export-"));

try {
  const sample = [
    "0 HEAD",
    "1 SOUR TEST",
    "1 DATE 1 JAN 2020",
    "1 GEDC",
    "2 VERS 5.5.1",
    "2 FORM LINEAGE-LINKED",
    "1 CHAR UTF-8",
    "1 LANG Swedish",
    "0 @I1@ INDI",
    "1 NAME Anna /Test/",
    "1 _ORIG AI_NEW",
    "1 _TAG Soldat",
    "1 _MIL_AKT XX-01-0001-1800",
    "1 _REPORT rapporter/test.md",
    "2 TITL Testrapport",
    "1 BIRT",
    "2 DATE 1800",
    "2 _LEVEL detail",
    "1 OBJE @M1@",
    "1 OBJE @M2@",
    "1 FAMS @F1@",
    "0 @M1@ OBJE",
    "1 FILE https://example.com/a.jpg",
    "2 FORM jpg",
    "1 _URL https://example.com/source1",
    "1 _ORIG_TXT Originalrad",
    "2 CONC  fortsatt",
    "1 _MOD_TXT Modern tolkning",
    "1 _SV_TXT Svensk oversattning",
    "0 @M2@ OBJE",
    "1 FILE https://example.com/b.jpg",
    "2 FORM jpg",
    "1 WWW https://example.com/existing",
    "1 _URL https://example.com/duplicate",
    "0 @F1@ FAM",
    "1 HUSB @I1@",
    "0 TRLR",
  ].join("\r\n") + "\r\n";

  const outNoChan = cleanGedcomContent(sample, { addChan: false });
  assert.doesNotMatch(outNoChan, /_(?:ORIG|TAG|MIL_AKT|REPORT|LEVEL|URL|ORIG_TXT|MOD_TXT|SV_TXT)\b/);
  assert.doesNotMatch(outNoChan, /fortsatt/);
  assert.doesNotMatch(outNoChan, /Testrapport/);
  assert.match(outNoChan, /1 WWW https:\/\/example\.com\/source1/);
  assert.match(outNoChan, /1 WWW https:\/\/example\.com\/existing/);
  assert.doesNotMatch(outNoChan, /duplicate/);
  assert.doesNotMatch(outNoChan, /1 CHAN/);
  assert.equal(outNoChan.replace(/\r\n/g, "").includes("\n"), false, "Output must use CRLF");

  const outChan = cleanGedcomContent(sample, { addChan: true, today: "29 DEC 2026" });
  assert.match(outChan, /1 DATE 29 DEC 2026/);
  assert.match(outChan, /1 CHAN\r\n2 DATE 29 DEC 2026/);

  const inPath = path.join(tmpDir, "in.ged");
  const outPath = path.join(tmpDir, "out.ged");
  fs.writeFileSync(inPath, sample, "utf8");
  const expRes = spawnSync(process.execPath, [EXPORT_SCRIPT, `--in=${inPath}`, `--out=${outPath}`, "--add-chan"], {
    encoding: "utf8",
  });
  assert.equal(expRes.status, 0, expRes.stderr);

  const chkRes = spawnSync(process.execPath, [SYNC_SCRIPT, "--check", `--gedcom=${outPath}`], {
    encoding: "utf8",
  });
  assert.equal(chkRes.status, 0, `Clean export failed sync_slakttrad --check:\n${chkRes.stderr}\n${chkRes.stdout}`);

  console.log("Alla export_clean_gedcom-tester passerade!");
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
