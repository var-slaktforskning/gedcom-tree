#!/usr/bin/env node
// Kontrollerar filstorleken på foton i kallor/foton/ (issue #4).
//   > 1 MB   -> varning (bilden bör komprimeras)
//   > 1,5 MB -> fel (kontrollen stoppas, PR:en blir röd)
// 1 MB räknas som 1 048 576 byte och 1,5 MB som 1 572 864 byte.
// Körs av .github/workflows/foto-storlek.yml på pull requests, och kan köras lokalt:
//   node scripts/check_foto_storlek.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootArg = process.argv.find(a => a.startsWith('--root='));
const REPO_ROOT = rootArg ? path.resolve(rootArg.slice('--root='.length)) : process.cwd();
const PHOTO_DIR = path.join(REPO_ROOT, 'kallor', 'foton');
const MB = 1024 * 1024;
export const WARN_BYTES = 1 * MB;
export const FAIL_BYTES = 1.5 * MB;

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.tif', '.tiff', '.heic', '.heif', '.bmp', '.avif']);
const IN_ACTIONS = process.env.GITHUB_ACTIONS === 'true';

function fmtMB(bytes) {
  return (bytes / MB).toFixed(2).replace('.', ',') + ' MB';
}

function listImages(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...listImages(full));
    else if (ent.isFile() && IMAGE_EXT.has(path.extname(ent.name).toLowerCase())) out.push(full);
  }
  return out.sort();
}

function annotate(level, rel, message) {
  if (!IN_ACTIONS) return;
  const safe = message.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  console.log(`::${level} file=${rel},title=Bildstorlek i kallor/foton::${safe}`);
}

const TIP =
  'Tips: skala ned bilden till högst ca 1600–2000 px på längsta sidan och spara som JPEG (kvalitet ca 0,82–0,85) eller WebP. ' +
  'Då blir ett mobilfoto oftast 150–350 KB. Spara det högupplösta originalet i en separat molnbackup i stället för i Git.';

const files = listImages(PHOTO_DIR);
const warnings = [];
const errors = [];

for (const full of files) {
  const rel = path.relative(REPO_ROOT, full).split(path.sep).join('/');
  const size = fs.statSync(full).size;
  if (size > FAIL_BYTES) {
    errors.push({ rel, size });
  } else if (size > WARN_BYTES) {
    warnings.push({ rel, size });
  }
}

console.log(`Storlekskontroll av kallor/foton/: ${files.length} bildfil(er) kontrollerade (varning > 1 MB, stopp > 1,5 MB).`);

for (const { rel, size } of warnings) {
  const msg = `VARNING: ${rel} är ${fmtMB(size)}, vilket är över 1 MB men under gränsen 1,5 MB. ${TIP}`;
  console.warn(msg);
  annotate('warning', rel, msg);
}

for (const { rel, size } of errors) {
  const msg = `FEL: ${rel} är ${fmtMB(size)}, vilket är över maxgränsen 1,5 MB per foto i kallor/foton/. ${TIP}`;
  console.error(msg);
  annotate('error', rel, msg);
}

const summary = process.env.GITHUB_STEP_SUMMARY;
if (summary) {
  const lines = [
    '## Storlekskontroll av foton i `kallor/foton/`',
    '',
    `Kontrollerade bildfiler: **${files.length}**. Varning över 1 MB, stopp över 1,5 MB.`,
    '',
  ];
  if (errors.length) {
    lines.push('### ❌ För stora (över 1,5 MB)', '');
    for (const { rel, size } of errors) lines.push(`- \`${rel}\` – ${fmtMB(size)}`);
    lines.push('');
  }
  if (warnings.length) {
    lines.push('### ⚠️ Stora (över 1 MB)', '');
    for (const { rel, size } of warnings) lines.push(`- \`${rel}\` – ${fmtMB(size)}`);
    lines.push('');
  }
  if (!errors.length && !warnings.length) lines.push('✅ Alla foton är högst 1 MB.', '');
  if (errors.length || warnings.length) lines.push(TIP, '');
  fs.appendFileSync(summary, lines.join('\n') + '\n');
}

if (errors.length) {
  console.error(`\nStorlekskontrollen stoppades: ${errors.length} foto(n) är större än 1,5 MB. Komprimera dem och ladda upp igen.`);
  process.exit(1);
}
console.log(`Klart: ${warnings.length} varning(ar), 0 fel.`);
