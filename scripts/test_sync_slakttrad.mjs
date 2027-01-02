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

  // Forskningsindex: varje grenlogg måste vara länkad eller registrerad i en separat sammanfattning.
  const logTestRoot = path.join(tmpDir, 'research_log_repo');
  fs.mkdirSync(path.join(logTestRoot, 'gedcom'), { recursive: true });
  fs.mkdirSync(path.join(logTestRoot, 'loggar'), { recursive: true });
  fs.mkdirSync(path.join(logTestRoot, 'forskningslogg', 'inlagg'), { recursive: true });
  fs.writeFileSync(path.join(logTestRoot, 'gedcom', 'Slakttrad_sammanfogat.ged'), [...HEAD, '0 TRLR'].join('\r\n') + '\r\n');
  fs.writeFileSync(path.join(logTestRoot, 'slakt.config.json'), JSON.stringify({ schemaVersion: 1 }));

  const runLogTest = ({ log = 'Ny.md', index = '# Forskningsindex\n', summary = null, summaryName = 'entry.md' } = {}) => {
    for (const dir of ['loggar', 'forskningslogg/inlagg']) {
      for (const f of fs.readdirSync(path.join(logTestRoot, dir))) fs.unlinkSync(path.join(logTestRoot, dir, f));
    }
    fs.writeFileSync(path.join(logTestRoot, 'loggar', log), '# Testlogg\n');
    fs.writeFileSync(path.join(logTestRoot, 'FORSKNINGSLOGG.md'), index);
    if (summary !== null) fs.writeFileSync(path.join(logTestRoot, 'forskningslogg', 'inlagg', summaryName), summary + '\nStatus: Test.\n');
    return spawnSync(process.execPath, [SYNC_SCRIPT, '--check', '--root=' + logTestRoot], { cwd: logTestRoot, encoding: 'utf8' });
  };
  const assertLogOk = r => assert.equal(r.status, 0, r.stderr + '\n' + r.stdout);
  const assertLogMissing = (r, log = 'Ny.md') => {
    const output = r.stderr + '\n' + r.stdout;
    assert.equal(r.status, 1, output);
    for (const expected of ['Grenloggen loggar/' + log + ' ', 'FORSKNINGSLOGG.md', '## loggar/<Gren>.md', 'forskningslogg/inlagg/']) {
      assert.ok(output.includes(expected), output);
    }
  };

  test('Grenlogg registrerad i forskningslogg/inlagg/ godkänns utan länk i FORSKNINGSLOGG.md', () => {
    assertLogOk(runLogTest({ summary: '## loggar/Ny.md' }));
  });
  test('Oregistrerad grenlogg ger fel med båda sätten att registrera den', () => {
    assertLogMissing(runLogTest());
    assertLogMissing(runLogTest({ summary: '## loggar/Ny.md', summaryName: 'entry.txt' }));
  });
  test('Grenlogg som bara är länkad i FORSKNINGSLOGG.md godkänns', () => {
    assertLogOk(runLogTest({ index: '# Forskningsindex\n\n[Ny](loggar/Ny.md)\n' }));
  });
  test('Registrering av grenlogg godtar länkad rubrik till samma logg', () => {
    assertLogOk(runLogTest({ summary: '## [loggar/Ny.md](../../loggar/Ny.md)' }));
    assertLogOk(runLogTest({ summary: '## [loggar/Ny.md](loggar/Ny.md)' }));
    assertLogMissing(runLogTest({ summary: '## [loggar/Ny.md](../../loggar/Annan.md)' }));
  });
  test('Registrering av grenlogg hanterar .md och .MD på samma sätt', () => {
    assertLogOk(runLogTest({ log: 'Ny.MD', summary: '## loggar/Ny.MD', summaryName: 'entry.MD' }));
    assertLogOk(runLogTest({ log: 'Ny.MD', summary: '## [loggar/Ny.MD](../../loggar/Ny.MD)', summaryName: 'entry.MD' }));
    assertLogOk(runLogTest({ log: 'Ny.MD', summary: '## loggar/Ny.md' }));
    assertLogOk(runLogTest({ log: 'Ny.MD', summary: '## [loggar/Ny.md](../../loggar/Ny.MD)' }));
    assertLogOk(runLogTest({ log: 'Ny.MD', summary: '## [loggar/Ny.MD](loggar/Ny.md)' }));
    assertLogMissing(runLogTest({ log: 'Ny.MD', summary: '## loggar/ny.md' }), 'Ny.MD');
    assertLogMissing(runLogTest({ log: 'Ny.MD' }), 'Ny.MD');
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

  test('TODO.md "Topp 10": 10 öppna punkter ger 0 varningar och [nextSteps=5] samt rensar (–) & extraherar Nästa:', () => {
    const f = writeGed('todo_top10.ged', [
      ...HEAD,
      '0 @I1@ INDI',
      '1 NAME Anna /Test/',
      '0 @I2@ INDI',
      '1 NAME Erik /Test/',
      '0 TRLR',
    ]);
    const todo = path.join(tmpDir, 'TODO_top10.md');
    fs.writeFileSync(todo, [
      '# TODO',
      '',
      '## Topp 10 – Nästa steg i forskningen',
      '- [ ] **Exempelsocken (`@I1@`–`@I2@`):** Tidigare fynd klara. Nästa: kontrollera födelseboken 1720–1725.',
      '- [ ] **Spår 2 (`@I1@`):** Sök vigsel 1750.',
      '- [ ] **Spår 3:** Sök bouppteckning.',
      '- [ ] **Spår 4:** Granska mantalslängd.',
      '- [ ] **Spår 5:** Läs husförhörslängd.',
      '- [ ] **Spår 6:** Läs flyttningslängd.',
      '- [ ] **Spår 7:** Kontrollera faddrar.',
      '- [ ] **Spår 8:** Sök i SCB-utdrag.',
      '- [ ] **Spår 9:** Läs mönsterrulla.',
      '- [ ] **Spår 10:** Sök i dombok.',
      '',
      '---',
      '',
      '## Kräver mänsklig insats / fysiskt arkiv',
      '- [ ] **[TIDSKRITISKT t.o.m. 2027-01-02 – Test]:** Spara skärmdumpar för `@I1@`.',
      '- [ ] **Stadsarkiv (`@I2@`):** Beställ fattigvårdsprotokoll 1903–1920.',
    ].join('\n'), 'utf8');
    const r = spawnSync(process.execPath, [SYNC_SCRIPT, '--check', `--gedcom=${f}`, `--todo=${todo}`], { encoding: 'utf8' });
    assert.equal(r.status, 0, `Förväntade exit 0, fick ${r.status}\nstderr: ${r.stderr}`);
    assert.match(r.stdout, /\[nextSteps=5\]/);
    assert.match(r.stdout, /\[manualNextSteps=2\]/);
    assert.doesNotMatch(r.stderr, /VARNING: TODO\.md/);
  });

  test('TODO.md "Kräver mänsklig insats": ogiltigt @I99999@-ID stoppas med exit 1', () => {
    const f = writeGed('todo_manual_bad.ged', [
      ...HEAD,
      '0 @I1@ INDI',
      '1 NAME Anna /Test/',
      '0 TRLR',
    ]);
    const todo = path.join(tmpDir, 'TODO_manual_bad.md');
    fs.writeFileSync(todo, [
      '## Topp 5 – Nästa steg i forskningen',
      '- [ ] **Spår 1 (`@I1@`):** Ok.',
      '- [ ] **Spår 2:** Ok.',
      '- [ ] **Spår 3:** Ok.',
      '- [ ] **Spår 4:** Ok.',
      '- [ ] **Spår 5:** Ok.',
      '',
      '## Kräver mänsklig insats / fysiskt arkiv',
      '- [ ] **Ogiltigt ID (`@I99999@`):** Ska stoppas.',
    ].join('\n'), 'utf8');
    const r = spawnSync(process.execPath, [SYNC_SCRIPT, '--check', `--gedcom=${f}`, `--todo=${todo}`], { encoding: 'utf8' });
    assert.equal(r.status, 1, `Förväntade exit 1, fick ${r.status}`);
    assert.match(r.stderr, /Kräver mänsklig insats.*ogiltigt person-ID @I99999@/);
  });

  // Ladda helper-logiken för sammanfattning av hemorter direkt ur web/app.js
  const appJsSrc = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
  const resiMatch = appJsSrc.match(/\/\* RESIDENCE_SUMMARY_START \*\/([\s\S]*?)\/\* RESIDENCE_SUMMARY_END \*\//);
  assert.ok(resiMatch, 'Hittade RESIDENCE_SUMMARY-markörerna i web/app.js');
  const { summarizeResidences, compactPlace } = new Function(`${resiMatch[1]}; return { summarizeResidences, compactPlace };`)();

  test('Hemort: längst bebodd ort väljs före kortare, tidigare och odaterade', () => {
    const p = {
      birtYear: 1900,
      deatYear: 1980,
      events: [
        { kind: 'RESI', plac: 'Bygatan 1, Exempelsocken, Testlän, Sverige' },
        { kind: 'RESI', date: 'FROM 1905 TO 1915', plac: 'Norra gården, Exempelsocken, Testlän, Sverige' },
        { kind: 'RESI', date: 'FROM 1920 TO 1955', plac: 'Södra torpet, Exempelsocken, Testlän, Sverige' },
        { kind: 'RESI', date: 'FROM 1955 TO 1960', plac: 'Västra vägen, Exempelsocken, Testlän, Sverige' },
      ],
    };
    const res = summarizeResidences(p, s => s.replace(/^FROM (.+) TO (.+)$/, '$1 – $2'), 2026);
    assert.equal(res.primary.plac, 'Södra torpet, Exempelsocken, Testlän, Sverige');
    assert.equal(res.primary.period, '1920 – 1955');
    assert.equal(res.uniqueCount, 4);
    assert.equal(res.otherUniqueCount, 3);
    assert.equal(res.items[0].dateLabel, '1905 – 1915');
    assert.equal(res.items[1].isPrimary, true);
    assert.equal(res.items[3].dateLabel, '');
  });

  test('Hemort: upprepade perioder på samma ort summeras', () => {
    const p = {
      events: [
        { kind: 'RESI', date: 'FROM 1910 TO 1914', plac: 'Byn, Socken A, Testlän, Sverige' },
        { kind: 'RESI', date: 'FROM 1914 TO 1920', plac: 'Grannbyn, Socken B, Testlän, Sverige' },
        { kind: 'RESI', date: 'FROM 1920 TO 1924', plac: '  byn,   Socken A, Testlän, Sverige ' },
      ],
    };
    const res = summarizeResidences(p, s => s, 2026);
    assert.equal(res.primary.key, 'byn, socken a, testlän, sverige');
    assert.ok(res.primary.totalYears >= 7.5);
    assert.equal(res.uniqueCount, 2);
    assert.equal(res.otherUniqueCount, 1);
  });

  test('Hemort: öppen FROM-period använder nextStartYear, deatYear och refYear', () => {
    const deceased = {
      birtYear: 1850,
      deatYear: 1920,
      deatDate: '10 MAR 1920',
      events: [
        { kind: 'RESI', date: 'FROM 1880', plac: 'Torp A, Socken, Testlän, Sverige' },
        { kind: 'RESI', date: 'FROM 1890', plac: 'Torp B, Socken, Testlän, Sverige' },
      ],
    };
    const r1 = summarizeResidences(deceased, s => s, 2026);
    assert.equal(r1.primary.plac, 'Torp B, Socken, Testlän, Sverige');
    assert.ok(r1.primary.totalYears > 29);

    const living = {
      birtYear: 1950,
      deatYear: null,
      events: [
        { kind: 'RESI', date: 'FROM 1970 TO 1985', plac: 'Gamla huset, Stad, Län, Sverige' },
        { kind: 'RESI', date: 'FROM 1985', plac: 'Nya huset, Stad, Län, Sverige' },
      ],
    };
    const r2 = summarizeResidences(living, s => s, 2026);
    assert.equal(r2.primary.plac, 'Nya huset, Stad, Län, Sverige');
    assert.ok(r2.primary.totalYears >= 40);
  });

  test('Hemort: alla odaterade faller tillbaka på första; odaterad dubblett filtreras bort', () => {
    const allUndated = {
      events: [
        { kind: 'RESI', plac: 'Första, Socken, Län, Sverige' },
        { kind: 'RESI', plac: 'Andra, Socken, Län, Sverige' },
      ],
    };
    const r1 = summarizeResidences(allUndated, s => s, 2026);
    assert.equal(r1.primary.plac, 'Första, Socken, Län, Sverige');
    assert.equal(r1.otherUniqueCount, 1);

    const withDup = {
      events: [
        { kind: 'RESI', plac: 'Huvudgård, Socken, Län, Sverige' },
        { kind: 'RESI', date: 'FROM 1900 TO 1920', plac: 'Huvudgård, Socken, Län, Sverige' },
        { kind: 'RESI', date: 'FROM 1920 TO 1925', plac: 'Stuga, Socken, Län, Sverige' },
      ],
    };
    const r2 = summarizeResidences(withDup, s => s, 2026);
    assert.equal(r2.items.length, 2);
    assert.equal(r2.uniqueCount, 2);
  });

  test('Hemort: en enda ort ger otherUniqueCount=0 och fallback från p.resi fungerar', () => {
    const single = { events: [{ kind: 'RESI', date: '1900', plac: 'Enda, Socken, Län, Sverige' }] };
    const r1 = summarizeResidences(single, s => s, 2026);
    assert.equal(r1.otherUniqueCount, 0);
    assert.equal(r1.uniqueCount, 1);

    const fallback = { resi: 'Ort 1, Socken, Län, Sverige; Ort 2, Socken, Län, Sverige' };
    const r2 = summarizeResidences(fallback, s => s, 2026);
    assert.equal(r2.primary.plac, 'Ort 1, Socken, Län, Sverige');
    assert.equal(r2.uniqueCount, 2);
  });

  test('compactPlace tar bort avslutande ", Sverige" vid 3+ led men behåller övriga länder', () => {
    assert.equal(compactPlace('Gatan 1, Stad, Län, Sverige'), 'Gatan 1, Stad, Län');
    assert.equal(compactPlace('Stad, Sverige'), 'Stad, Sverige');
    assert.equal(compactPlace('Main St, Milwaukee, Wisconsin, USA'), 'Main St, Milwaukee, Wisconsin, USA');
  });

  const archFmtMatch = appJsSrc.match(/\/\* ARCHIVE_NOTE_FMT_START \*\/([\s\S]*?)\/\* ARCHIVE_NOTE_FMT_END \*\//);
  assert.ok(archFmtMatch, 'Hittade ARCHIVE_NOTE_FMT-markörerna i web/app.js');
  const { formatArchiveNoteText, isHiddenProfileNote, isArchiveNote, searchableNotesOf, storyNotesOf } = new Function(`${archFmtMatch[1]}; return { formatArchiveNoteText, isHiddenProfileNote, isArchiveNote, searchableNotesOf, storyNotesOf };`)();

  test('isHiddenProfileNote döljer negativa sökningar och överspelade arbetsnotiser', () => {
    assert.equal(isHiddenProfileNote('[NEGATIV SÖKNING / AI – Riksarkivet 2026-12-26] Fel uppslag.'), true);
    assert.equal(isHiddenProfileNote('[AI-STÄDNING 2026-12-29] Holger-dubblett sammanslagen hit.'), true);
    assert.equal(isHiddenProfileNote('[LÖST 2026-12-30 – se nedan] Gammal notering.'), true);
    assert.equal(isHiddenProfileNote('[ERSATT 2026-12-30] Gammal hypotes.'), true);
    assert.equal(isHiddenProfileNote('[LÖSTÄNDER] Ska inte döljas.'), false);
    assert.equal(isHiddenProfileNote('Växte upp på gården i Roslagen.'), false);
    assert.equal(isHiddenProfileNote('[NY FORSKNING / AI – Riksarkivet 2026-12-29] Verifierad.'), false);
    assert.equal(isHiddenProfileNote('[KÄLLKONTROLL – Riksarkivet 2026-12-26] Notis.'), false);
    assert.equal(isHiddenProfileNote('[OVERIFIERAD LEDTRÅD – annan forskare] Behålls.'), false);
  });

  test('isArchiveNote sorterar källnoteringar och källurklipp till arkivrutan', () => {
    assert.equal(isArchiveNote('[KÄLLKONTROLL – Riksarkivet 2026-12-26] Notis.'), true);
    assert.equal(isArchiveNote('[AI-forskning / Riksarkivet 2026-12-26] Notis.'), true);
    assert.equal(isArchiveNote('[SOLDATREGISTERSÖKNING 2026-12-26] Negativ träff.'), true);
    assert.equal(isArchiveNote('[GMR-KONTROLL 1761–1764] Notis.'), true);
    assert.equal(isArchiveNote('[Holger-källa] Text.'), true);
    assert.equal(isArchiveNote('Källurklipp & tolkningstabell: kallor/test.md'), true);
    assert.equal(isArchiveNote('Källurklipp: kallor/test.md'), true);
    assert.equal(isArchiveNote('[NY FORSKNING / AI – Riksarkivet 2026-12-29] Verifierad.'), true);
    assert.equal(isArchiveNote('[VERIFIERAD 2026-12-30] Dopbok.'), true);
    assert.equal(isArchiveNote('[VERIFIERAD] Kort.'), true);
    assert.equal(isArchiveNote('[UPPFÖLJNING / AI] Nästa steg.'), true);
    assert.equal(isArchiveNote('[VERIFIERADE UPPGIFTER] Ska ej matcha av misstag.'), false);
    assert.equal(isArchiveNote('[UPPFÖLJNINGSBREV] Familjebrev från Amerika.'), false);
    assert.equal(isArchiveNote('Växte upp på gården i Roslagen.'), false);
    assert.equal(isArchiveNote('[DÖDSRUNA 1948] Avled fridfullt.'), false);
  });

  test('searchableNotesOf och storyNotesOf filtrerar konsekvent för sökning och tidslinje', () => {
    const person = {
      notes: [
        '[NEGATIV SÖKNING / AI – Riksarkivet 2026-12-26] Lång negativ sökning som inte ska läcka.',
        '[ERSATT 2026-12-30] Gammal hypotes.',
        '[KÄLLKONTROLL – Riksarkivet 2026-12-26] Dopbokens sida stämmer.',
        '[DÖDSRUNA 1948] Avled fridfullt i sitt hem.',
        'Växte upp på gården i Roslagen.'
      ]
    };
    assert.deepEqual(searchableNotesOf(person), [
      '[KÄLLKONTROLL – Riksarkivet 2026-12-26] Dopbokens sida stämmer.',
      '[DÖDSRUNA 1948] Avled fridfullt i sitt hem.',
      'Växte upp på gården i Roslagen.'
    ]);
    assert.deepEqual(storyNotesOf(person), [
      '[DÖDSRUNA 1948] Avled fridfullt i sitt hem.',
      'Växte upp på gården i Roslagen.'
    ]);
  });

  test('formatArchiveNoteText tar bort överflödiga AI-prefix men behåller varningsetiketter', () => {
    assert.equal(
      formatArchiveNoteText('[NY FORSKNING / AI – Riksarkivet 2026-12-29] Verifierad i dopbok.'),
      'Verifierad i dopbok.'
    );
    assert.equal(
      formatArchiveNoteText('[AI-KOMPLETTERING – Riksarkivet 2026-12-25] Kompletterad text.'),
      'Kompletterad text.'
    );
    assert.equal(
      formatArchiveNoteText('[AI-VERIFIERING / PROOF ARGUMENT – Riksarkivet 2026-12-29] Bevis.'),
      'Bevis.'
    );
    assert.equal(
      formatArchiveNoteText('[OVERIFIERAD LEDTRÅD – annan forskare] Behålls.'),
      '[OVERIFIERAD LEDTRÅD – annan forskare] Behålls.'
    );
    assert.equal(
      formatArchiveNoteText('[NY FORSKNING / AI]'),
      '[NY FORSKNING / AI]'
    );
  });

  test('_LEVEL context sätter context:true (ej minor) och exkluderar RESI från p.resi', () => {
    const root = fs.mkdtempSync(path.join(tmpDir, 'ctx-root-'));
    fs.mkdirSync(path.join(root, 'gedcom'), { recursive: true });
    fs.mkdirSync(path.join(root, 'web'), { recursive: true });
    const srcWeb = path.join(__dirname, '..', 'web');
    for (const f of ['index.html', 'app.js', 'styles.css']) {
      fs.copyFileSync(path.join(srcWeb, f), path.join(root, 'web', f));
    }
    fs.writeFileSync(path.join(root, 'slakt.config.json'), JSON.stringify({
      schemaVersion: 1,
      title: 'Testträd',
      defaultHomeId: '@I1@',
      roots: [{ id: '@I1@', displayName: 'Test Person' }],
    }), 'utf8');
    fs.writeFileSync(path.join(root, 'gedcom', 'Slakttrad_sammanfogat.ged'), [
      ...HEAD,
      '0 @I1@ INDI',
      '1 NAME Test /Soldat/',
      '1 BIRT',
      '2 DATE 1780',
      '2 PLAC Hemby, Testlän, Sverige',
      '1 RESI',
      '2 DATE FROM 1800 TO 1810',
      '2 PLAC Soldattorpet, Testlän, Sverige',
      '1 RESI',
      '2 DATE 1809',
      '2 PLAC Fältläger, Grannlän, Sverige',
      '2 _LEVEL context',
      '1 EVEN Regementets marsch',
      '2 TYPE Förbandskontext',
      '2 _LEVEL context',
      '2 DATE 17 MAR 1809',
      '2 PLAC Kustort, Österut, Land',
      '2 NOTE Sannolikt med förbandet enligt regementshistorik.',
      '0 TRLR',
    ].join('\r\n') + '\r\n', 'utf8');
    const r = spawnSync(process.execPath, [SYNC_SCRIPT, `--root=${root}`], { encoding: 'utf8' });
    assert.equal(r.status, 0, `Förväntade exit 0, fick ${r.status}\nstderr: ${r.stderr}`);
    const built = JSON.parse(fs.readFileSync(path.join(root, 'data', 'tree-data.json'), 'utf8'));
    const p = built.indis['@I1@'];
    assert.equal(p.resi, 'Soldattorpet, Testlän, Sverige');
    const ctxEv = p.events.find(e => e.label === 'Regementets marsch');
    assert.ok(ctxEv, 'Förbandshändelsen ska finnas i events');
    assert.equal(ctxEv.context, true);
    assert.equal(ctxEv.minor, undefined);
    const ctxResi = p.events.find(e => e.kind === 'RESI' && e.plac.includes('Fältläger'));
    assert.ok(ctxResi, 'Kontext-RESI ska finnas i events');
    assert.equal(ctxResi.context, true);
    assert.equal(ctxResi.minor, undefined);
  });

  test('Inställningsmeny och expanderbar chatt finns och har giltig syntax', () => {
    const webDir = path.join(__dirname, '..', 'web');
    const indexHtml = fs.readFileSync(path.join(webDir, 'index.html'), 'utf8');
    const chatJs = fs.readFileSync(path.join(webDir, 'chat.js'), 'utf8');
    const chatCss = fs.readFileSync(path.join(webDir, 'chat.css'), 'utf8');
    const stylesCss = fs.readFileSync(path.join(webDir, 'styles.css'), 'utf8');

    // Syntax check on web/chat.js
    new Function(chatJs);

    // Settings menu replaced standalone theme-toggle
    assert.match(indexHtml, /id="settings-trigger"/);
    assert.match(indexHtml, /id="settings-menu"/);
    assert.match(indexHtml, /id="theme-seg"/);
    assert.match(indexHtml, /id="font-size-seg"/);
    assert.doesNotMatch(indexHtml, /id="theme-toggle"/);

    // Font size scale tokens exist
    assert.match(stylesCss, /:root\[data-font-size="sm"\]/);
    assert.match(stylesCss, /:root\[data-font-size="xl"\]/);

    // Expandable chat controls and CSS
    assert.match(chatJs, /id="chat-expand"/);
    assert.match(chatJs, /chat-backdrop/);
    assert.match(chatCss, /\.chat-panel\.expanded\b/);

    // Escape handlers must coordinate via preventDefault / defaultPrevented
    assert.match(chatJs, /event\.defaultPrevented/);
    assert.match(chatJs, /event\.preventDefault\(\)/);
    const appJs = fs.readFileSync(path.join(webDir, 'app.js'), 'utf8');
    assert.match(appJs, /document\.addEventListener\('keydown', e => \{\s*if \(e\.key !== 'Escape' \|\| e\.defaultPrevented\) return;/);
    assert.match(appJs, /window\.addEventListener\('keydown', e => \{\s*if \(e\.key === 'Escape' && e\.defaultPrevented\) return;/);
    assert.match(appJs, /closeDrawer\(\); e\.preventDefault\(\);/);

    // Toggle button groups use aria-pressed instead of unimplemented radiogroup roving tabindex
    assert.match(indexHtml, /id="theme-seg" role="group"/);
    assert.match(indexHtml, /id="font-size-seg" role="group"/);
    assert.match(indexHtml, /aria-pressed=/);
    assert.doesNotMatch(indexHtml, /role="radiogroup"|role="radio"|aria-checked=/);
    assert.doesNotMatch(appJs, /setAttribute\('aria-checked'/);
  });

  // Ladda helper-logiken för sammanfattning av yrken direkt ur web/app.js
  const occuMatch = appJsSrc.match(/\/\* OCCUPATION_SUMMARY_START \*\/([\s\S]*?)\/\* OCCUPATION_SUMMARY_END \*\//);
  assert.ok(occuMatch, 'Hittade OCCUPATION_SUMMARY-markörerna i web/app.js');
  const { summarizeOccupations, splitTopLevelSemicolons, scoreOccupation, occuPlaceLabel, computeKvSpanLayout } = new Function(`${resiMatch[1]}\n${occuMatch[1]}; return { summarizeOccupations, splitTopLevelSemicolons, scoreOccupation, occuPlaceLabel, computeKvSpanLayout };`)();

  test('Yrke: explicit _PRIMARY vinner och ren sammanfattning dubbleras inte i detaljlistan', () => {
    const p = {
      occus: [
        { val: 'Biträde, Testbutik', date: 'FROM 1950 TO 1955' },
        { val: 'Sekreterare, Testbolag AB', date: 'FROM 1960 TO 1980' },
        { val: 'Sekreterare/Assistent', primary: true },
      ],
    };
    const res = summarizeOccupations(p, s => s.replace(/^FROM (.+) TO (.+)$/, '$1 – $2'), 2026);
    assert.equal(res.primary.val, 'Sekreterare/Assistent');
    assert.equal(res.primary.reason, 'primary');
    assert.equal(res.isSummaryOnly, true);
    assert.equal(res.moreCount, 2);
    assert.equal(res.items.length, 2);
    assert.equal(res.items[0].val, 'Biträde, Testbutik');
    assert.equal(res.items[1].val, 'Sekreterare, Testbolag AB');
  });

  test('Yrke: explicit 1 TITL används som huvudtitel när _PRIMARY saknas', () => {
    const p = {
      titl: 'Banarbetare',
      occus: [{ val: 'Vallpojke', date: '1905' }],
    };
    const res = summarizeOccupations(p, s => s, 2026);
    assert.equal(res.primary.val, 'Banarbetare');
    assert.equal(res.primary.reason, 'titl');
    assert.equal(res.isSummaryOnly, true);
    assert.equal(res.moreCount, 1);
  });

  test('Yrke: längst dokumenterad period (>= 2 år) vinner utan _PRIMARY/TITL', () => {
    const p = {
      occus: [
        { val: 'Vallpojke', date: '1905' },
        { val: 'Banarbetare', date: 'FROM 1924 TO 1959' },
        { val: 'Banvakt', date: 'FROM 1926 TO 1941' },
      ],
    };
    const res = summarizeOccupations(p, s => s, 2026);
    assert.equal(res.primary.val, 'Banarbetare');
    assert.equal(res.primary.reason, 'duration');
    assert.equal(res.moreCount, 2);
    assert.equal(res.isSummaryOnly, false);
  });

  test('Yrke: historiska/ovanliga yrken prioriteras över generiska utan datum', () => {
    const p = {
      occus: [
        { val: 'Dräng' },
        { val: 'Torpare' },
        { val: 'Klarinettblåsare (Exempelregemente)' },
      ],
    };
    const res = summarizeOccupations(p, s => s, 2026);
    assert.equal(res.primary.val, 'Klarinettblåsare (Exempelregemente)');
    assert.equal(res.primary.reason, 'score');
    assert.equal(res.moreCount, 2);
  });

  test('Yrke: deduplicering slår ihop dubbletter och bestämd form (moreCount=0)', () => {
    const p1 = { occus: [{ val: 'Tegelslagare', date: '1832' }, { val: 'Tegelslagare' }] };
    const r1 = summarizeOccupations(p1, s => s, 2026);
    assert.equal(r1.primary.val, 'Tegelslagare');
    assert.equal(r1.moreCount, 0);

    const p2 = { occus: [{ val: 'Kyrkvärd', date: 'TO 1800' }, { val: 'Kyrkvärden' }] };
    const r2 = summarizeOccupations(p2, s => s, 2026);
    assert.equal(r2.primary.val, 'Kyrkvärd');
    assert.equal(r2.moreCount, 0);
  });

  test('splitTopLevelSemicolons delar inte inne i parenteser', () => {
    assert.deepEqual(
      splitTopLevelSemicolons('Torpare (By A, Socken 1; By B, Socken 2); Jordbruksarbetare (By C)'),
      ['Torpare (By A, Socken 1; By B, Socken 2)', 'Jordbruksarbetare (By C)']
    );
  });

  test('sync_slakttrad bygger occus[] med primary:true för 2 _PRIMARY Y samt titl för 1 TITL', () => {
    const root = fs.mkdtempSync(path.join(tmpDir, 'occu-root-'));
    fs.mkdirSync(path.join(root, 'gedcom'), { recursive: true });
    fs.mkdirSync(path.join(root, 'web'), { recursive: true });
    const srcWeb = path.join(__dirname, '..', 'web');
    for (const f of ['index.html', 'app.js', 'styles.css']) {
      fs.copyFileSync(path.join(srcWeb, f), path.join(root, 'web', f));
    }
    fs.writeFileSync(path.join(root, 'slakt.config.json'), JSON.stringify({
      schemaVersion: 1,
      title: 'Testträd',
      defaultHomeId: '@I1@',
      roots: [{ id: '@I1@', displayName: 'Test Person' }],
    }), 'utf8');
    fs.writeFileSync(path.join(root, 'gedcom', 'Slakttrad_sammanfogat.ged'), [
      ...HEAD,
      '0 @I1@ INDI',
      '1 NAME Anna /Test/',
      '1 TITL Exempeltitel',
      '1 OCCU Biträde, Testbutik',
      '2 DATE FROM 1950 TO 1955',
      '1 OCCU Sekreterare',
      '2 _PRIMARY Y',
      '0 TRLR',
    ].join('\r\n') + '\r\n', 'utf8');
    const r = spawnSync(process.execPath, [SYNC_SCRIPT, `--root=${root}`], { encoding: 'utf8' });
    assert.equal(r.status, 0, `Förväntade exit 0, fick ${r.status}\nstderr: ${r.stderr}`);
    const built = JSON.parse(fs.readFileSync(path.join(root, 'data', 'tree-data.json'), 'utf8'));
    const p = built.indis['@I1@'];
    assert.equal(p.titl, 'Exempeltitel');
    assert.equal(p.occus.length, 2);
    assert.equal(p.occus[0].primary, undefined);
    assert.equal(p.occus[1].val, 'Sekreterare');
    assert.equal(p.occus[1].primary, true);
  });

  test('scoreOccupation hanterar svenska sammansättningar, böjningar och å/ä/ö', () => {
    assert.equal(scoreOccupation('Gruvarbetare'), 10);
    assert.equal(scoreOccupation('Bruksarbetare'), 10);
    assert.equal(scoreOccupation('Skogsarbetare'), 10);
    assert.equal(scoreOccupation('Sockenskräddare'), 30);
    assert.equal(scoreOccupation('Byskomakare'), 30);
    assert.equal(scoreOccupation('Hammarsmed'), 30);
    assert.equal(scoreOccupation('Sjuksköterskan'), 30);
    assert.equal(scoreOccupation('Barnmorskan'), 30);
    assert.equal(scoreOccupation('Lärarinnan'), 30);
    assert.equal(scoreOccupation('Nämndeman'), 40);
    assert.equal(scoreOccupation('Båtsman'), 40);
    assert.equal(scoreOccupation('Kyrkvärd'), 40);
    assert.equal(scoreOccupation('Kyrkvärden'), 40);
    assert.equal(scoreOccupation('Borgmästare'), 40);
    assert.equal(scoreOccupation('Rådman'), 40);
    assert.equal(scoreOccupation('Dräng'), 0);
    assert.equal(scoreOccupation('Piga'), 0);
    assert.equal(scoreOccupation('Vallpojke'), 0);
  });

  test('occuPlaceLabel visar ort utan ", Sverige" och döljer dubblerad ort', () => {
    assert.equal(occuPlaceLabel({ val: 'Soldat', plac: 'Bygatan 1, Testsocken, Testlän, Sverige' }), 'Bygatan 1, Testsocken, Testlän');
    assert.equal(occuPlaceLabel({ val: 'Biträde i Testsocken', plac: 'Testsocken, Testlän, Sverige' }), '');
    assert.equal(occuPlaceLabel({ val: 'Snickare', plac: '' }), '');
    assert.equal(occuPlaceLabel({ val: 'Snickare' }), '');
    assert.match(appJsSrc, /const titleAttr = it\.note \? ` title="\$\{esc\(it\.note\)\}"` : '';/);
  });

  test('computeKvSpanLayout är symmetrisk och hanterar 1–3 kompakta rutor', () => {
    const oneOccu = { moreCount: 0 };
    const manyOccu = { moreCount: 3 };
    const oneResi = { otherUniqueCount: 0 };
    const manyResi = { otherUniqueCount: 2 };
    // Ett yrke + flera orter + ingen milAkt -> båda fullbredd (ingen ensam halv rad)
    assert.deepEqual(computeKvSpanLayout(oneOccu, manyResi, false), { occuFull: true, milFull: false, resiFull: true });
    // Flera yrken + en ort + ingen milAkt -> båda fullbredd
    assert.deepEqual(computeKvSpanLayout(manyOccu, oneResi, false), { occuFull: true, milFull: false, resiFull: true });
    // Bara milAkt kompakt (yrke + hemort båda fullbredd) -> milAkt fullbredd
    assert.deepEqual(computeKvSpanLayout(manyOccu, manyResi, true), { occuFull: true, milFull: true, resiFull: true });
    // Alla tre kompakta -> Yrke + milAkt delar rad, Hemort fullbredd
    assert.deepEqual(computeKvSpanLayout(oneOccu, oneResi, true), { occuFull: false, milFull: false, resiFull: true });
    // Ett yrke + en ort + ingen milAkt -> sida vid sida
    assert.deepEqual(computeKvSpanLayout(oneOccu, oneResi, false), { occuFull: false, milFull: false, resiFull: false });
    // Ett yrke + milAkt + flera orter -> Yrke & milAkt delar rad, Hemort fullbredd
    assert.deepEqual(computeKvSpanLayout(oneOccu, manyResi, true), { occuFull: false, milFull: false, resiFull: true });
  });

  test('CONC och CONT på exakt föräldernivå + 1 godkänns, även flera i följd', () => {
    const f = writeGed('valid_continuations.ged', [
      ...HEAD,
      '0 @I1@ INDI',
      '1 NAME Test /Person/',
      '1 NOTE Första',
      '2 CONC del',
      '2 CONT',
      '2 CONT Andra',
      '1 BIRT',
      '2 NOTE Födelse',
      '3 CONC ort',
      '3 CONT Mer',
      '0 @N1@ NOTE Delad anteckning',
      '1 CONC fortsättning',
      '1 CONT Nästa stycke',
      '0 TRLR',
    ]);
    const original = fs.readFileSync(f);
    const r = runCheck(f);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(fs.readFileSync(f), original);
  });

  test('CONC och CONT på fel nivå ger fil, rad, post och faktisk/förväntad nivå', () => {
    const body = [
      '0 @I1@ INDI',
      '1 NAME Test /Person/',
      '1 NOTE Första',
      '3 CONC del',
      '3 CONT Andra',
      '2 CONT Tredje',
      '1 BIRT',
      '2 NOTE Födelse',
      '2 CONT För låg',
    ];
    const f = writeGed('bad_continuations.ged', [...HEAD, ...body, '0 TRLR']);
    const r = runCheck(f);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    const first = HEAD.length + 4;
    assert.ok(r.stderr.includes('bad_continuations.ged:' + first + ' @I1@: CONC har nivå 3, förväntad nivå 2'), r.stderr);
    assert.ok(r.stderr.includes('bad_continuations.ged:' + (first + 1) + ' @I1@: CONT har nivå 3, förväntad nivå 2'), r.stderr);
    assert.ok(!r.stderr.includes('bad_continuations.ged:' + (first + 2) + ' '), r.stderr);
    assert.ok(r.stderr.includes('bad_continuations.ged:' + (first + 5) + ' @I1@: CONT har nivå 2, förväntad nivå 3'), r.stderr);
  });

  test('Felaktig fortsättningsnivå i post utan ID och utan föregående rad stoppas', () => {
    const f = writeGed('bad_header_continuation.ged', [
      '1 CONT Innan något',
      '0 HEAD',
      '2 CONC fel',
      '0 @I1@ INDI',
      '1 NAME Test /Person/',
      '0 TRLR',
    ]);
    const r = runCheck(f);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.ok(r.stderr.includes('bad_header_continuation.ged:1: CONT har nivå 1, men saknar föregående rad'), r.stderr);
    assert.ok(r.stderr.includes('bad_header_continuation.ged:3: CONC har nivå 2, förväntad nivå 1'), r.stderr);
  });

  test('Dubblett-ID ger fel med båda radnumren', () => {
    const f = writeGed('dup_ids.ged', [
      ...HEAD,
      '0 @I1@ INDI',
      '1 NAME Anna /Test/',
      '0 @I2@ INDI',
      '1 NAME Bo /Test/',
      '0 @I1@ INDI',
      '1 NAME Cilla /Test/',
      '0 TRLR',
    ]);
    const r = runCheck(f);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    const first = HEAD.length + 1;
    assert.ok(r.stderr.includes('dup_ids.ged:' + (first + 4) + ': ID @I1@ är redan definierat på rad ' + first), r.stderr);
  });

  test('Unika ID:n ger inget dubblettfel', () => {
    const f = writeGed('uniq_ids.ged', [...HEAD, '0 @I1@ INDI', '1 NAME Anna /Test/', '0 @I2@ INDI', '1 NAME Bo /Test/', '0 TRLR']);
    const r = runCheck(f);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(!r.stderr.includes('är redan definierat'), r.stderr);
  });

  // README som genereras efter merge: källistan och databasräknaren kontrolleras inte mot README.md.
  const readmeRoot = path.join(tmpDir, 'generated_readme_repo');
  fs.mkdirSync(path.join(readmeRoot, 'gedcom'), { recursive: true });
  fs.mkdirSync(path.join(readmeRoot, 'kallor'), { recursive: true });
  fs.writeFileSync(path.join(readmeRoot, 'gedcom', 'Slakttrad_sammanfogat.ged'), [...HEAD, '0 @I1@ INDI', '1 NAME Anna /Test/', '0 TRLR'].join('\r\n') + '\r\n');
  fs.writeFileSync(path.join(readmeRoot, 'slakt.config.json'), JSON.stringify({ schemaVersion: 1 }));
  fs.writeFileSync(path.join(readmeRoot, 'kallor', 'Ny_kalla.md'), '# Ny källa\n');
  const runReadmeTest = (readme) => {
    fs.writeFileSync(path.join(readmeRoot, 'README.md'), readme);
    return spawnSync(process.execPath, [SYNC_SCRIPT, '--check', '--root=' + readmeRoot], { cwd: readmeRoot, encoding: 'utf8' });
  };
  const counterLine = '* ' + String.fromCharCode(96) + 'gedcom/Slakttrad_sammanfogat.ged' + String.fromCharCode(96) + ' – huvuddatabasen (99 personer, 9 familjer, 9 källposter och 9 unika bilder)\n';

  test('Utan markör kräver README.md länk till varje källdokument och rätt databasräknare', () => {
    const r = runReadmeTest('# Arkiv\n\n' + counterLine);
    const out = r.stdout + r.stderr;
    assert.equal(r.status, 1, out);
    assert.ok(out.includes('kallor/Ny_kalla.md saknas som länk i README.md'), out);
    assert.ok(out.includes('Databasräknaren i README.md är i osynk'), out);
  });

  test('Med <!-- readme:genererad --> krävs varken källänk eller aktuell räknare i README.md', () => {
    const r = runReadmeTest('# Arkiv\n\n<!-- readme:genererad -->\n[Källförteckning](KALLFORTECKNING.md)\n\n' + counterLine);
    const out = r.stdout + r.stderr;
    assert.equal(r.status, 0, out);
    assert.ok(!out.includes('saknas som länk i README.md'), out);
    assert.ok(!out.includes('Databasräknaren i README.md är i osynk'), out);
  });

  test('Publiceringsbygget ignorerar länkar i HTML-kommentarer men stoppar synliga brutna länkar', () => {
    const dir = path.join(tmpDir, 'publish_comments');
    fs.cpSync(path.join(tmpDir, 'synthetic_data_repo'), dir, { recursive: true });
    fs.mkdirSync(path.join(dir, 'kallor', 'under'), { recursive: true });
    const write = (name, lines) => fs.writeFileSync(path.join(dir, name), lines.join('\n') + '\n', 'utf8');
    const publish = () => spawnSync(process.execPath, [path.join(__dirname, 'build_publish.mjs'), '--root=' + dir], {
      cwd: dir, encoding: 'utf8',
    });

    write('kallor/Kalla.md', ['# Källa', '<!-- readme: * [**Källa**](kallor/Kalla.md) – beskrivning -->', '', '[Underdokument](under/Start.md)']);
    write('kallor/under/Start.md', ['# Start', '<!-- readme: * [**Start**](kallor/under/Start.md) -->', '[Annan](Annan.md)', '<!--', '[Dold](saknas.md)', '-->']);
    write('kallor/under/Annan.md', ['# Annan']);
    let r = publish();
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(fs.existsSync(path.join(dir, '_publish', 'kallor', 'under', 'Annan.md')));

    write('kallor/Kalla.md', ['# Källa', '<!-- readme: * [**Källa**](kallor/Kalla.md) -->', '', '[Underdokument](under/Start.md) <!-- dold --> [Bruten](saknas-synlig.md)']);
    r = publish();
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.ok((r.stdout + r.stderr).includes('kallor/saknas-synlig.md'), r.stdout + r.stderr);

    write('kallor/Kalla.md', ['# Källa', '', '[Underdokument](under/Start.md)']);
    write('kallor/under/Start.md', ['# Start', '<!-- readme: * [**Start**](kallor/under/Start.md) -->', '[Bruten](saknas-under.md)']);
    r = publish();
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.ok((r.stdout + r.stderr).includes('kallor/under/saknas-under.md'), r.stdout + r.stderr);
  });

  test('openTodos: samlar öppna punkter, expanderar intervall och respekterar undantag/negativa fall', () => {
    const dir = path.join(tmpDir, 'open_todos_repo');
    fs.mkdirSync(path.join(dir, 'gedcom'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'slakt.config.json'), JSON.stringify({ schemaVersion: 1, title: 'Test' }));
    fs.writeFileSync(path.join(dir, 'README.md'), '<!-- readme:genererad -->\n');
    fs.writeFileSync(path.join(dir, 'gedcom', 'Slakttrad_sammanfogat.ged'), [
      ...HEAD,
      '0 @I1@ INDI', '1 NAME Anna /Test/',
      '0 @I2@ INDI', '1 NAME Erik /Test/',
      '0 @I3@ INDI', '1 NAME Lars /Test/',
      '0 @I4@ INDI', '1 NAME Maja /Test/',
      '0 @I5@ INDI', '1 NAME Nils /Test/',
      '0 TRLR',
    ].join('\r\n') + '\r\n');
    fs.writeFileSync(path.join(dir, 'TODO.md'), [
      '# TODO',
      '',
      '## Topp 5 – Nästa steg i forskningen',
      '- [ ] **Intervall (`@I1@`–`@I3@`):** Sök i födelsebok (löst för @I4@).',
      '- [ ] **Sidonämning (@I1@):** Jämför med @I5@ som bara nämns i texten.',
      '- [ ] **Intervall (`@I1@`–`@I3@`):** Sök i födelsebok.',
      '- [ ] **Spår 4:** Ok.',
      '- [ ] **Spår 5:** Ok.',
      '',
      '## 1. Verifiera ledtrådar',
      '- [ ] **Fallback utan ID i rubrik:** Kontrollera @I4@ och ogiltiga @I99999@.',
      '- [ ] **Avklarad del (löst för @I5@):** Kontrollera @I2@.',
      '- [x] **Redan löst (@I5@):** Ska inte komma med.',
      '',
      '<details>',
      '<summary>Arkiv</summary>',
      '- [ ] **Inuti details (@I5@):** Ska inte komma med.',
      '</details>',
      '',
      '## 5. UI- och funktionsidéer för trädet',
      '- [ ] **UI-idé (@I5@):** Ska inte komma med.',
      '',
      '## 6. Tekniska databas- & metodikförslag',
      '- [ ] **Teknisk idé (@I5@):** Ska inte komma med.',
    ].join('\n'), 'utf8');

    const r = spawnSync(process.execPath, [SYNC_SCRIPT, '--root=' + dir], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const data = JSON.parse(fs.readFileSync(path.join(dir, 'data', 'tree-data.json'), 'utf8'));
    const ot = data.openTodos;
    assert.ok(ot && typeof ot === 'object', 'openTodos ska finnas i tree-data.json');
    assert.ok(ot['@I1@']?.length === 2, `@I1@ ska ha 2 dedupade poster, fick ${JSON.stringify(ot['@I1@'])}`);
    assert.ok(ot['@I2@']?.length === 2, `@I2@ ska ha 2 poster (intervall + fallback), fick ${JSON.stringify(ot['@I2@'])}`);
    assert.ok(ot['@I3@']?.length === 1, `@I3@ ska komma med via intervall @I1@–@I3@, fick ${JSON.stringify(ot['@I3@'])}`);
    assert.ok(ot['@I4@']?.length === 1, `@I4@ ska bara ha fallback-posten (ej löst-parentes), fick ${JSON.stringify(ot['@I4@'])}`);
    assert.equal(ot['@I5@'], undefined, `@I5@ ska exkluderas helt (sidonämning, [x], details, UI, teknik), fick ${JSON.stringify(ot['@I5@'])}`);
    assert.equal(ot['@I99999@'], undefined, 'Ogiltigt ID ska ignoreras i openTodos');
  });

  console.log(`\nAlla ${passed} regressionstester passerade!`);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
