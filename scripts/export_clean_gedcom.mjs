#!/usr/bin/env node
// Produces a clean, standard GEDCOM 5.5.1 export without custom _-tags
// (for Gramps, Disgen, MyHeritage, Ancestry, etc.).
// Never modifies the input file — always writes to --out=<dst.ged>.
//
// Usage:
//   node scripts/export_clean_gedcom.mjs --in=<src.ged> --out=<dst.ged> [--add-chan]

import fs from "node:fs";
import path from "node:path";

const CUSTOM_DROP_TAGS = new Set([
  "_ORIG",
  "_TAG",
  "_MIL_AKT",
  "_REPORT",
  "_LEVEL",
  "_PRIMARY",
  "_ORIG_TXT",
  "_MOD_TXT",
  "_SV_TXT",
]);

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

function formatGedcomToday(date = new Date()) {
  const d = date.getUTCDate();
  const m = MONTHS[date.getUTCMonth()];
  const y = date.getUTCFullYear();
  return `${d} ${m} ${y}`;
}

export function cleanGedcomContent(rawText, options = {}) {
  const addChan = Boolean(options.addChan);
  const today = options.today || formatGedcomToday();
  const lines = String(rawText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  if (lines.length && lines[lines.length - 1] === "") lines.pop();

  // Parse into a lightweight tree so sibling WWW checks and CHAN insertion are exact.
  const roots = [];
  const stack = [];
  let skippedMalformed = 0;
  let skippedOrphan = 0;
  const sampleSkippedLines = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === "") continue;
    const m = line.match(/^(\d+)\s+(?:(@[^@]+@)\s+)?([A-Za-z0-9_]+)(?:\s(.*))?$/);
    if (!m) {
      skippedMalformed++;
      if (sampleSkippedLines.length < 5) sampleSkippedLines.push(i + 1);
      continue;
    }
    const node = {
      level: Number(m[1]),
      xref: m[2] || "",
      tag: m[3],
      val: m[4] !== undefined ? m[4] : "",
      children: [],
    };
    if (node.level === 0) {
      roots.push(node);
      stack.length = 0;
      stack[0] = node;
    } else {
      const parent = stack[node.level - 1];
      if (!parent) {
        skippedOrphan++;
        if (sampleSkippedLines.length < 5) sampleSkippedLines.push(i + 1);
        continue;
      }
      parent.children.push(node);
      stack[node.level] = node;
      stack.length = node.level + 1;
    }
  }
  const skippedTotal = skippedMalformed + skippedOrphan;
  if (skippedTotal > 0 && !options.quiet) {
    console.warn(
      `[export_clean_gedcom] Varning: hoppade över ${skippedTotal} rad(er) ` +
        `(${skippedMalformed} ogiltigt format, ${skippedOrphan} saknade föräldranivå), ` +
        `t.ex. rad ${sampleSkippedLines.join(", ")}.`
    );
  }

  function cleanNode(node) {
    const hasWww = node.children.some((c) => c.tag === "WWW");
    const nextChildren = [];
    for (const ch of node.children) {
      if (CUSTOM_DROP_TAGS.has(ch.tag)) continue;
      if (ch.tag === "_URL") {
        if (!hasWww) {
          ch.tag = "WWW";
          nextChildren.push(cleanNode(ch));
        }
        continue;
      }
      nextChildren.push(cleanNode(ch));
    }
    node.children = nextChildren;
    return node;
  }

  for (const rec of roots) {
    cleanNode(rec);
    if (addChan) {
      if (rec.tag === "HEAD") {
        const dNode = rec.children.find((c) => c.tag === "DATE");
        if (dNode) dNode.val = today;
        else rec.children.push({ level: 1, xref: "", tag: "DATE", val: today, children: [] });
      } else if ((rec.tag === "INDI" || rec.tag === "FAM") && !rec.children.some((c) => c.tag === "CHAN")) {
        rec.children.push({
          level: 1,
          xref: "",
          tag: "CHAN",
          val: "",
          children: [{ level: 2, xref: "", tag: "DATE", val: today, children: [] }],
        });
      }
    }
  }

  const outLines = [];
  const emit = (node) => {
    const parts = [String(node.level)];
    if (node.xref) parts.push(node.xref);
    parts.push(node.tag);
    if (node.val !== "") parts.push(node.val);
    outLines.push(parts.join(" "));
    for (const ch of node.children) emit(ch);
  };
  for (const rec of roots) emit(rec);
  return outLines.join("\r\n") + "\r\n";
}

function isMain() {
  return process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
}

if (isMain()) {
  const inArg = process.argv.find((a) => a.startsWith("--in="));
  const outArg = process.argv.find((a) => a.startsWith("--out="));
  const addChan = process.argv.includes("--add-chan");
  if (!inArg || !outArg) {
    console.error("Användning: node scripts/export_clean_gedcom.mjs --in=<src.ged> --out=<dst.ged> [--add-chan]");
    process.exit(1);
  }
  const inPath = path.resolve(inArg.slice("--in=".length));
  const outPath = path.resolve(outArg.slice("--out=".length));
  if (!fs.existsSync(inPath)) {
    console.error(`Källfil saknas: ${inPath}`);
    process.exit(1);
  }
  const raw = fs.readFileSync(inPath, "utf8").replace(/^\uFEFF/, "");
  const cleaned = cleanGedcomContent(raw, { addChan });
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, cleaned, "utf8");
  console.log(`Skrev ren GEDCOM 5.5.1-export: ${outPath}${addChan ? " (inkl. CHAN & uppdaterat HEAD/DATE)" : ""}`);
}
