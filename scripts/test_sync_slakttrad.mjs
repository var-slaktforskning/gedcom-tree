#!/usr/bin/env node
/**
 * test_sync_slakttrad.mjs
 *
 * Regressionstester för scripts/sync_slakttrad.mjs (--check --gedcom=<tmp>).
 * Kontrollerar bl.a. bruten ASSO, bruten @M...@ OBJE-referens, ogiltig QUAY
 * samt att en komplett GEDCOM 5.5.1-fixture med REPO/SOUR/OBJE/FAM/@#DJULIAN@ passerar.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SYNC_SCRIPT = path.join(__dirname, 'sync_slakttrad.mjs');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slakttrad-test-'));

function writeGed(name, lines) {
  const file = path.join(tmpDir, name);
  fs.writeFileSync(file, lines.join('\r\n') + '\r\n', 'utf8');
  return file;
}

function runCheck(gedPath, configPath, bilderDir) {
  const args = [SYNC_SCRIPT, '--check', `--gedcom=${gedPath}`];
  if (configPath) args.push(`--config=${configPath}`);
  if (bilderDir) args.push(`--bilder-dir=${bilderDir}`);
  return spawnSync(process.execPath, args, {
    encoding: 'utf8',
  });
}

const HEAD = [
  '0 HEAD',
  '1 SOUR TEST',
  '1 GEDC',
  '2 VERS 5.5.1',
  '2 FORM LINEAGE-LINKED',
  '1 CHAR UTF-8',
  '1 LANG Swedish',
];

let passed = 0;

function test(name, fn) {
  fn();
  passed++;
  console.log(`✓ ${name}`);
}

try {
  test('Bruten ASSO-referens ger exit 1, dangling=1 och tydligt fel (ingen ReferenceError)', () => {
    const f = writeGed('broken_asso.ged', [
      ...HEAD,
      '0 @I1@ INDI',
      '1 NAME Test /Person/',
      '1 ASSO @I99999@',
      '2 RELA Fadder',
      '0 TRLR',
    ]);
    const r = runCheck(f);
    assert.equal(r.status, 1, `Förväntade exit 1, fick ${r.status}`);
    assert.match(r.stdout, /dangling=1/);
    assert.match(r.stderr, /Bruten ASSO-referens: @I1@ -> @I99999@/);
    assert.doesNotMatch(r.stderr, /ReferenceError/);
  });

  test('Bruten toppnivå-OBJE-referens (@M99999@) stoppas', () => {
    const f = writeGed('broken_obje.ged', [
      ...HEAD,
      '0 @I1@ INDI',
      '1 NAME Test /Person/',
      '1 OBJE @M99999@',
      '0 TRLR',
    ]);
    const r = runCheck(f);
    assert.equal(r.status, 1, `Förväntade exit 1, fick ${r.status}`);
    assert.match(r.stderr, /saknat OBJE-objekt @M99999@/);
  });

  test('Ogiltigt QUAY-värde (9) stoppas', () => {
    const f = writeGed('bad_quay.ged', [
      ...HEAD,
      '0 @I1@ INDI',
      '1 NAME Test /Person/',
      '1 BIRT',
      '2 DATE 1800',
      '2 SOUR @S1@',
      '3 QUAY 9',
      '0 @S1@ SOUR',
      '1 TITL Testvolym C:1',
      '0 TRLR',
    ]);
    const r = runCheck(f);
    assert.equal(r.status, 1, `Förväntade exit 1, fick ${r.status}`);
    assert.match(r.stderr, /ogiltigt QUAY-värde "9"/);
  });

  test('Orefererad toppnivå-OBJE (@M1@) stoppas', () => {
    const f = writeGed('orphan_obje.ged', [
      ...HEAD,
      '0 @I1@ INDI',
      '1 NAME Test /Person/',
      '0 @M1@ OBJE',
      '1 FILE https://example.com/orphan.jpg',
      '2 FORM jpg',
      '0 TRLR',
    ]);
    const r = runCheck(f);
    assert.equal(r.status, 1, `Förväntade exit 1, fick ${r.status}`);
    assert.match(r.stderr, /Orefererad toppnivå-OBJE: @M1@/);
  });

  test('Komplett giltig GEDCOM 5.5.1-fixture (REPO, SOUR, OBJE, FAM, ASSO, @#DJULIAN@) passerar', () => {
    const f = writeGed('valid_full.ged', [
      ...HEAD,
      '0 @I1@ INDI',
      '1 NAME Anna /Ersdotter/',
      '1 SEX F',
      '1 BIRT',
      '2 DATE @#DJULIAN@ 12 MAY 1695',
      '2 SOUR @S1@',
      '3 PAGE s. 12, bild 8',
      '3 QUAY 3',
      '3 DATA',
      '4 TEXT Föddes Anna',
      '2 OBJE @M1@',
      '1 ASSO @I2@',
      '2 RELA Fadder',
      '1 FAMS @F1@',
      '0 @I2@ INDI',
      '1 NAME Per /Andersson/',
      '1 SEX M',
      '1 FAMS @F1@',
      '0 @F1@ FAM',
      '1 HUSB @I2@',
      '1 WIFE @I1@',
      '1 ENGA',
      '2 DATE 1 MAY 1715',
      '1 MARB',
      '2 DATE 10 MAY 1715',
      '2 _LEVEL detail',
      '1 MARR',
      '2 DATE 24 JUN 1715',
      '2 SOUR @S1@',
      '3 PAGE s. 90',
      '3 QUAY 3',
      '1 DIV',
      '2 DATE 1720',
      '0 @M1@ OBJE',
      '1 FILE https://example.com/test.jpg',
      '2 FORM jpg',
      '1 TITL Testurklipp',
      '1 WWW https://example.com/source',
      '0 @S1@ SOUR',
      '1 TITL Testkyrkbok C:1 (1688–1730)',
      '1 REPO @R1@',
      '0 @R1@ REPO',
      '1 NAME Riksarkivet',
      '1 WWW https://sok.riksarkivet.se',
      '0 TRLR',
    ]);
    const r = runCheck(f);
    assert.equal(r.status, 0, `Förväntade exit 0, fick ${r.status}\nstdout: ${r.stdout}\nstderr: ${r.stderr}`);
    assert.match(r.stdout, /repos=1/);
    assert.match(r.stdout, /objeRecs=1/);
    assert.match(r.stdout, /eventSours=2/);
    assert.match(r.stdout, /dangling=0/);
  });

  test('Giltig slakt.config.json passerar med --config=<tmp>', () => {
    const f = writeGed('cfg_valid.ged', [
      ...HEAD,
      '0 @I1@ INDI',
      '1 NAME Test /Person/',
      '0 TRLR',
    ]);
    const cfgPath = path.join(tmpDir, 'valid.config.json');
    fs.writeFileSync(cfgPath, JSON.stringify({
      schemaVersion: 1,
      title: 'Testträd',
      defaultHomeId: '@I1@',
      roots: [{ id: '@I1@', displayName: 'Test Person', labelTemplate: 'Test Person (+{ai})' }],
      placeCoordsSupplements: [{ n: 'Testby', s: 'Testsocken', o: 'Testlän', lat: 59.0, lng: 18.0, p: 'exakt' }],
      mapParishes: [{ key: 'Testsocken', region: 'Testlän', lat: 59.0, lon: 18.0, matchPattern: 'testsocken|testby' }],
      regionLabels: [{ t: 'TESTLÄN', lat: 59.0, lon: 18.0 }],
    }), 'utf8');
    const r = runCheck(f, cfgPath);
    assert.equal(r.status, 0, `Förväntade exit 0, fick ${r.status}\nstdout: ${r.stdout}\nstderr: ${r.stderr}`);
  });

  test('Ogiltig regex i mapParishes i slakt.config.json stoppas', () => {
    const f = writeGed('cfg_bad_regex.ged', [
      ...HEAD,
      '0 @I1@ INDI',
      '1 NAME Test /Person/',
      '0 TRLR',
    ]);
    const cfgPath = path.join(tmpDir, 'bad_regex.config.json');
    fs.writeFileSync(cfgPath, JSON.stringify({
      mapParishes: [{ key: 'Trasig', region: 'Test', lat: 59.0, lon: 18.0, matchPattern: '[unclosed(' }],
    }), 'utf8');
    const r = runCheck(f, cfgPath);
    assert.equal(r.status, 1, `Förväntade exit 1, fick ${r.status}`);
    assert.match(r.stderr, /ogiltig regex i matchPattern/);
  });

  test('Ogiltig regionLabels-post i slakt.config.json stoppas', () => {
    const f = writeGed('cfg_bad_region.ged', [
      ...HEAD,
      '0 @I1@ INDI',
      '1 NAME Test /Person/',
      '0 TRLR',
    ]);
    const cfgPath = path.join(tmpDir, 'bad_region.config.json');
    fs.writeFileSync(cfgPath, JSON.stringify({
      regionLabels: [{ t: '', lat: '59.0', lon: 18.0 }],
    }), 'utf8');
    const r = runCheck(f, cfgPath);
    assert.equal(r.status, 1, `Förväntade exit 1, fick ${r.status}`);
    assert.match(r.stderr, /regionLabels\[0\]/);
  });

  test('Okänd schemaVersion i slakt.config.json stoppas', () => {
    const f = writeGed('cfg_bad_version.ged', [
      ...HEAD,
      '0 @I1@ INDI',
      '1 NAME Test /Person/',
      '0 TRLR',
    ]);
    const cfgPath = path.join(tmpDir, 'bad_version.config.json');
    fs.writeFileSync(cfgPath, JSON.stringify({
      schemaVersion: 99,
    }), 'utf8');
    const r = runCheck(f, cfgPath);
    assert.equal(r.status, 1, `Förväntade exit 1, fick ${r.status}`);
    assert.match(r.stderr, /okänd schemaVersion/);
  });

  test('Saknad konfigfil via --config= stoppas', () => {
    const f = writeGed('cfg_missing.ged', [
      ...HEAD,
      '0 @I1@ INDI',
      '1 NAME Test /Person/',
      '0 TRLR',
    ]);
    const missingCfg = path.join(tmpDir, 'does_not_exist.config.json');
    const r = runCheck(f, missingCfg);
    assert.equal(r.status, 1, `Förväntade exit 1, fick ${r.status}`);
    assert.match(r.stderr, /Konfigfilen saknas/);
  });

  test('Bygge i syntetisk datakatalog (--root=) ger schemaVersion, stabila slug/urlHash-fält och fungerande _publish/ + worker', () => {
    const tmpDataDir = path.join(tmpDir, 'synthetic_data_repo');
    fs.mkdirSync(path.join(tmpDataDir, 'gedcom'), { recursive: true });
    fs.writeFileSync(path.join(tmpDataDir, 'gedcom', 'Slakttrad_sammanfogat.ged'), [
      ...HEAD,
      '0 @I1@ INDI',
      '1 NAME Anna /Andersdotter/',
      '1 SEX F',
      '1 BIRT',
      '2 DATE 1880',
      '1 ASSO @I2@',
      '2 RELA Fadder',
      '1 FAMS @F1@',
      '0 @I2@ INDI',
      '1 NAME Erik /Olsson/',
      '1 SEX M',
      '1 BIRT',
      '2 DATE 1878',
      '1 FAMS @F1@',
      '0 @F1@ FAM',
      '1 HUSB @I2@',
      '1 WIFE @I1@',
      '0 TRLR',
    ].join('\r\n') + '\r\n', 'utf8');
    fs.writeFileSync(path.join(tmpDataDir, 'slakt.config.json'), JSON.stringify({
      schemaVersion: 1,
      engine: { repo: 'example/gedcom-tree', version: 'v1.0.0' },
      title: 'Syntetiskt Testträd',
      defaultHomeId: '@I1@',
      roots: [{ id: '@I1@', displayName: 'Anna Andersdotter', labelTemplate: 'Anna (+{ai})' }],
      protectedFiles: [],
      placeCoordsFiles: [],
      placeCoordsSupplements: [],
      mapParishes: [],
      regionLabels: [],
    }), 'utf8');

    const buildRes = spawnSync(process.execPath, [SYNC_SCRIPT, `--root=${tmpDataDir}`], {
      cwd: tmpDataDir,
      encoding: 'utf8',
    });
    assert.equal(buildRes.status, 0, `sync_slakttrad.mjs misslyckades:\n${buildRes.stderr}\n${buildRes.stdout}`);
    const dataPath = path.join(tmpDataDir, 'data', 'tree-data.json');
    assert.ok(fs.existsSync(dataPath), 'data/tree-data.json saknas efter bygge');
    assert.ok(fs.existsSync(path.join(tmpDataDir, 'web', 'app.js')), 'web/app.js saknas efter extern synk');
    assert.ok(fs.existsSync(path.join(tmpDataDir, 'slakttrad.html')), 'slakttrad.html saknas efter bygge');

    const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
    assert.equal(data.schemaVersion, 1, 'Förväntade data.schemaVersion === 1');
    const ids = Object.keys(data.indis || {});
    assert.equal(ids.length, 2, 'Förväntade 2 syntetiska personer');
    const seenSlugs = new Set();
    for (const id of ids) {
      const person = data.indis[id];
      const expectedSlug = id.replace(/@/g, '');
      assert.equal(person.slug, expectedSlug, `Fel slug för ${id}`);
      assert.equal(person.urlHash, `#person-${expectedSlug}`, `Fel urlHash för ${id}`);
      assert.ok(!seenSlugs.has(person.slug), `Dubblett av slug: ${person.slug}`);
      seenSlugs.add(person.slug);
    }
    assert.deepEqual(data.indis['@I1@'].assos, [{ id: '@I2@', rela: 'Fadder' }], 'Förväntade ASSO-koppling i tree-data.json');

    const publishScript = path.join(__dirname, 'build_publish.mjs');
    const pubRes = spawnSync(process.execPath, [publishScript, `--root=${tmpDataDir}`], {
      cwd: tmpDataDir,
      encoding: 'utf8',
    });
    assert.equal(pubRes.status, 0, `build_publish.mjs misslyckades:\n${pubRes.stderr}\n${pubRes.stdout}`);
    assert.ok(fs.existsSync(path.join(tmpDataDir, '_publish', 'web', 'app.js')), '_publish/web/app.js saknas');
    assert.ok(fs.existsSync(path.join(tmpDataDir, '_publish', 'data', 'tree-data.json')), '_publish/data/tree-data.json saknas');
    assert.ok(fs.existsSync(path.join(tmpDataDir, '.engine', 'current', 'worker', 'index.js')), '.engine/current/worker/index.js saknas');
  });

  test('Mjuk PNG-varning i kallor/bilder/ varnar för PNG > 1 MB utan att faila (och ignorerar små PNG / stora JPG)', () => {
    const f = writeGed('png_warn.ged', [
      ...HEAD,
      '0 @I1@ INDI',
      '1 NAME Test /Person/',
      '0 TRLR',
    ]);
    const bilderDir = path.join(tmpDir, 'bilder_test');
    fs.mkdirSync(bilderDir, { recursive: true });
    fs.writeFileSync(path.join(bilderDir, 'stor_skarmdump.png'), Buffer.alloc(1024 * 1024 + 1024, 0));
    fs.writeFileSync(path.join(bilderDir, 'liten_skarmdump.png'), Buffer.alloc(100 * 1024, 0));
    fs.writeFileSync(path.join(bilderDir, 'stor_bild.jpg'), Buffer.alloc(1024 * 1024 + 1024, 0));

    const r = runCheck(f, null, bilderDir);
    assert.equal(r.status, 0, `Förväntade exit 0 (mjuk varning), fick ${r.status}\nstderr: ${r.stderr}`);
    assert.match(r.stderr, /VARNING: 1 PNG-skärmdump/);
    assert.match(r.stderr, /stor_skarmdump\.png/);
    assert.doesNotMatch(r.stderr, /liten_skarmdump\.png/);
    assert.doesNotMatch(r.stderr, /stor_bild\.jpg/);
  });

  test('TODO.md "Nästa steg": giltig 5-punktslista passerar utan varning', () => {
    const f = writeGed('todo_ok.ged', [
      ...HEAD,
      '0 @I1@ INDI',
      '1 NAME Anna /Test/',
      '0 @I2@ INDI',
      '1 NAME Erik /Test/',
      '0 TRLR',
    ]);
    const todo = path.join(tmpDir, 'TODO_ok.md');
    fs.writeFileSync(todo, [
      '# TODO',
      '',
      '## Topp 5 – Nästa steg i forskningen',
      '> Kommentar',
      '',
      '- [ ] **Spår 1 (`@I1@`):** Kontrollera födelsebok.',
      '- [ ] **Spår 2 (`@I2@`):** Kontrollera vigselbok.',
      '- [ ] **Spår 3:** Sök i mantalslängd.',
      '- [ ] **Spår 4:** Granska bouppteckning.',
      '- [ ] **Spår 5:** Läs generalmönsterrulla.',
      '',
      '---',
      '',
      '## Övrigt',
      '- [ ] Teknisk sak som inte ska med.',
    ].join('\n'), 'utf8');
    const r = spawnSync(process.execPath, [SYNC_SCRIPT, '--check', `--gedcom=${f}`, `--todo=${todo}`], { encoding: 'utf8' });
    assert.equal(r.status, 0, `Förväntade exit 0, fick ${r.status}\nstderr: ${r.stderr}`);
    assert.match(r.stdout, /\[nextSteps=5\]/);
    assert.doesNotMatch(r.stderr, /VARNING: TODO\.md/);
  });

  test('TODO.md "Nästa steg": ogiltigt @I99999@-ID stoppas med exit 1', () => {
    const f = writeGed('todo_bad_id.ged', [
      ...HEAD,
      '0 @I1@ INDI',
      '1 NAME Anna /Test/',
      '0 TRLR',
    ]);
    const todo = path.join(tmpDir, 'TODO_bad.md');
    fs.writeFileSync(todo, [
      '## Topp 5 – Nästa steg i forskningen',
      '- [ ] **Fel ID (`@I99999@`):** Ska stoppas.',
      '- [ ] **Spår 2:** Ok.',
      '- [ ] **Spår 3:** Ok.',
      '- [ ] **Spår 4:** Ok.',
      '- [ ] **Spår 5:** Ok.',
    ].join('\n'), 'utf8');
    const r = spawnSync(process.execPath, [SYNC_SCRIPT, '--check', `--gedcom=${f}`, `--todo=${todo}`], { encoding: 'utf8' });
    assert.equal(r.status, 1, `Förväntade exit 1, fick ${r.status}`);
    assert.match(r.stderr, /ogiltigt person-ID @I99999@/);
  });

  test('TODO.md "Nästa steg": 3 öppna punkter ger mjuk varning men exit 0', () => {
    const f = writeGed('todo_warn_count.ged', [
      ...HEAD,
      '0 @I1@ INDI',
      '1 NAME Anna /Test/',
      '0 TRLR',
    ]);
    const todo = path.join(tmpDir, 'TODO_warn.md');
    fs.writeFileSync(todo, [
      '## Topp 5 – Nästa steg i forskningen',
      '- [x] **Klar punkt:** Räknas inte.',
      '- [ ] **Spår 1 (`@I1@`):** Öppen.',
      '- [ ] **Spår 2:** Öppen.',
      '- [ ] **Spår 3:** Öppen.',
    ].join('\n'), 'utf8');
    const r = spawnSync(process.execPath, [SYNC_SCRIPT, '--check', `--gedcom=${f}`, `--todo=${todo}`], { encoding: 'utf8' });
    assert.equal(r.status, 0, `Förväntade exit 0, fick ${r.status}\nstderr: ${r.stderr}`);
    assert.match(r.stdout, /\[nextSteps=3\]/);
    assert.match(r.stderr, /har 3 öppna punkt\(er\)/);
  });

  console.log(`\nAlla ${passed} regressionstester passerade!`);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
