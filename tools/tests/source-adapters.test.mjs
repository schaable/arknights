import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { createStorySources, projectRoot } from '../lib/story-source.mjs';
import { moduleProse, alignProseTranslation } from '../lib/source-adapters.mjs';
import { sha256 } from '../catalog/tables.mjs';
import { inspectScript } from '../../vn/compatibility.mjs';

test('module prose preserves raw fields, literal text, markup, artwork and stable review locations', () => {
  const text = '[literal] "Hello" <b>Doctor</b> {@nickname}\r\n<i>Next</i>\\n<color=#fff>Light</color>\n<img src=x> & end.';
  const lock = { repository: 'example/data', files: { uniequip_table: { revision: null, upstreamPath: 'en/gamedata/excel/uniequip_table.json', sha256: 'a'.repeat(64) } } };
  const source = moduleProse('uniequip_test', { uniequip_table: { equipDict: { uniequip_test: { uniEquipDesc: text, uniEquipIcon: 'UNIEQUIP_Test' } } } }, lock);
  assert.equal(source.source.revision, null);
  assert.equal(source.source.sha256, sha256(text));
  assert.equal(source.units[0].tokens.map((t) => t.value).join(''), text);
  assert.equal(source.units[0].id, 'uniequip_test#/equipDict/uniequip_test/uniEquipDesc');
  assert.equal(source.units[0].location.kind, 'json-field');
  assert.equal(source.units[0].location.line, undefined);
  assert.equal(source.units[0].tokens[0].type, 'text');
  assert.equal(source.units[0].tokens.at(-1).type, 'text');
  assert.equal(source.presentation.item.path, 'torappu/dynamicassets/arts/ui/uniequipimg/uniequip_test.png');
  assert.equal(source.publication.eligible, false);
  const translation = { adapter: source.adapter, sourceSha256: source.source.sha256,
    units: [{ id: source.units[0].id, sourceSha256: source.units[0].sourceSha256, text: text.replace('Hello', 'Hola').replace('Next', 'Siguiente') }] };
  const aligned = alignProseTranslation(source, translation);
  assert.equal(aligned[0].english, text);
  assert.equal(aligned[0].spanish, translation.units[0].text);
  assert.deepEqual(aligned[0].location, source.units[0].location);
  for (const change of [
    (t) => { t.adapter = 'module-prose@2'; },
    (t) => { t.sourceSha256 = 'b'.repeat(64); },
    (t) => { t.units[0].id = 'another field'; },
    (t) => { t.units[0].text = t.units[0].text.replace('\r\n', '\n'); },
    (t) => { t.units[0].text = t.units[0].text.replace('{@nickname}', 'Doctor'); },
    (t) => { t.units[0].text = t.units[0].text.replace('<b>', ''); },
    (t) => { t.units[0].text = t.units[0].text.replace('<color=#fff>', '<color=#000>'); },
  ]) {
    const invalid = structuredClone(translation); change(invalid);
    assert.throws(() => alignProseTranslation(source, invalid), /prose/);
  }
  for (const flag of ['true', '1', 'TRUE']) assert.ok(inspectScript(`[ShowItem(image="x",is_module=${flag})]`).issues.some((i) => i.code === 'unsupported'));
  for (const flag of ['false', '0']) assert.equal(inspectScript(`[ShowItem(image="x",is_module=${flag})]\nHello`).issues.length, 0);
});

test('locked modules and IS format inventory retain field identities, backgrounds and concrete sample findings', async () => {
  const sources = createStorySources(), inventory = await sources.inventory(), tables = await sources.tables();
  const report = JSON.parse(await readFile(resolve(projectRoot, 'tools/source-archive/formats.json')));
  assert.equal(report.inventorySha256, sha256(await readFile(resolve(projectRoot, 'tools/catalog/inventory.json'))));
  const modules = inventory.groups.filter((g) => g.category === 'operator-modules').flatMap((g) => g.stories);
  assert.equal(modules.length, 491);
  for (const story of modules) {
    const source = await sources.module(story.id), row = tables.uniequip_table.equipDict[story.id];
    assert.equal(source.units[0].text, row.uniEquipDesc);
    assert.equal(source.source.sha256, sha256(row.uniEquipDesc));
    assert.equal(source.presentation.item.id, row.uniEquipIcon);
    assert.equal(source.publication.eligible, false);
  }
  assert.equal(Object.keys(report.integratedStrategies.contracts).length, 219);
  for (const [key, contract] of Object.entries(report.integratedStrategies.contracts)) assert.deepEqual(await sources.integratedStrategies(key), contract);
  const ending = await sources.integratedStrategies('obt/rogue/rogue_2/endbook/endbook_rogue_2_1_1');
  assert.equal(ending.presentation.background.id, 'pic_rogue_2_48');
  const chat = await sources.integratedStrategies('obt/rogue/rogue_3/monthrecord/month_record_rogue_3_1_1');
  assert.equal(chat.presentation.background.id, 'pic_rogue_3_1');
  const observations = Object.values(report.integratedStrategies.observations);
  assert.equal(observations.filter((o) => o.format === 'raw-prose').length, 3);
  assert.equal(observations.filter((o) => o.format === 'is-portrait-dialogue').length, 1);
  for (const observation of observations) assert.equal(sha256(await readFile(resolve(projectRoot, 'tools/source-archive', observation.sample))), observation.sha256);
});

test('all 99 legacy sources and divergent upstream counterparts remain byte-verifiable', async () => {
  const archive = resolve(projectRoot, 'tools/source-archive');
  const audit = JSON.parse(await readFile(resolve(archive, 'legacy.json')));
  assert.equal(audit.files.length, 99);
  for (const file of audit.files) {
    assert.equal(sha256(await readFile(resolve(projectRoot, file.path))), file.sha256);
    assert.equal(file.originalRevision, null);
    if (file.comparison.status === 'different') assert.equal(sha256(await readFile(resolve(archive, file.comparison.archive))), file.comparison.sha256);
  }
});

test('command audit keeps unpublished commands and portrait chat variants visible after unknown tags', async () => {
  const { stdout } = await promisify(execFile)(process.execPath, [resolve(projectRoot, 'vn/tools/audit-commands.mjs')]);
  const blocked = stdout.split('\n').filter((line) => line.includes('| Needs scene validation |'));
  for (const name of ['bgeffect', 'characteraction', 'charslot', 'effect', 'imagerotate', 'multiline', 'musicvolume',
    'popupdialog', 'soundvolume', 'sticker', 'stickerclear', 'subtitle', 'title', 'div']) {
    assert.ok(blocked.some((line) => line.startsWith('| `' + name + '` | Needs scene validation | 0 | 0 |')), name);
  }
  assert.ok(stdout.includes('| dialog — Portrait chat dialogue | 0 | 0 | 0 | 14 | 14 |'));
  assert.equal(stdout, await readFile(resolve(projectRoot, 'vn/COMMANDS.md'), 'utf8'),
    'Regenerate the audit with node vn/tools/audit-commands.mjs > vn/COMMANDS.md');
});
