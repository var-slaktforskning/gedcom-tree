#!/usr/bin/env node
// CI leak guard for the public gedcom-tree engine repository.
// Fails if private family data directories, GEDCOM/backup files,
// family configuration files, or hardcoded Cloudflare Access domains appear.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FORBIDDEN_DIRS = ['gedcom', 'kallor', 'arkiv', 'loggar', 'rapporter', 'sidoprojekt'];
const FORBIDDEN_EXTS = new Set(['.ged', '.ho8', '.zip']);
const FORBIDDEN_NAMES = new Set(['slakt.config.json', 'bildtaggar.json']);
const CODE_DIRS = ['web', 'worker', 'scripts'];
const FORBIDDEN_CODE_PATTERNS = [/\.cloudflareaccess\.com/i];

const errors = [];

for (const dirName of FORBIDDEN_DIRS) {
  if (fs.existsSync(path.join(REPO_ROOT, dirName))) {
    errors.push(`Otillåten datakatalog i motor-repot: ${dirName}/`);
  }
}

function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === '.git' || ent.name === 'node_modules') continue;
    const full = path.join(dir, ent.name);
    const rel = path.relative(REPO_ROOT, full).split(path.sep).join('/');
    if (ent.isDirectory()) {
      walk(full);
      continue;
    }
    const ext = path.extname(ent.name).toLowerCase();
    if (FORBIDDEN_EXTS.has(ext)) {
      errors.push(`Otillåten filändelse i motor-repot: ${rel}`);
    }
    if (FORBIDDEN_NAMES.has(ent.name.toLowerCase())) {
      errors.push(`Otillåten konfig-/datafil i motor-repot: ${rel}`);
    }
    if (CODE_DIRS.some(d => rel.startsWith(`${d}/`)) && rel !== 'scripts/check_privacy.mjs') {
      const content = fs.readFileSync(full, 'utf8');
      for (const re of FORBIDDEN_CODE_PATTERNS) {
        if (re.test(content)) {
          errors.push(`Hårdkodad privat domän (${re}) hittades i: ${rel}`);
        }
      }
    }
  }
}

walk(REPO_ROOT);

if (errors.length) {
  console.error('Integritetskontroll MISSLYCKADES:');
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}

console.log('Integritetskontroll OK (0 otillåtna filer/mönster).');
