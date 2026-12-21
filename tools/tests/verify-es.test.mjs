import test from 'node:test';
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { workspace, put, revisionA } from './source-fixtures.mjs';
import { sourceRepository } from '../lib/story-source.mjs';
import { sha256 } from '../catalog/tables.mjs';

const run = promisify(execFile);
const cli = fileURLToPath(new URL('../verify-es.mjs', import.meta.url));

test('verification protects source identifiers and choices while accepting translated speaker titles and unused values', async (t) => {
  const cwd = await workspace();
  try {
    // Exercise the actual CLI with pinned files; any network call is a failure.
    const preload = join(cwd, 'no-network.mjs');
    const decision = (options, values) => `[Decision(options="${options}", values="${values}")]\n[Predicate(references="1")]\nBlaze`;
    const cases = [
      ['numbered speaker label', '[name="Mr. Yeti #1"] Hello.', '[name="Señor Yeti #1"] Hola.', true],
      ['numbered character resource', '[Character(name="Mr. Yeti #1")]', '[Character(name="Señor Yeti #1")]', false],
      ['bare resource', '[name="npc_foo#1"] Hello.', '[name="npc_foo#2"] Hola.', false],
      ['dollar reference', '[name="$voice #1"] Hello.', '[name="$other #1"] Hola.', false],
      ['single option with surplus values', decision('The usual, or...?', '1;2;3'), decision('¿La de siempre, o...?', '1;2;3'), true],
      ['ordinary multiple options', decision('Yes;No', '1;2'), decision('Sí;No', '1;2'), true],
      ['spaced attributes still enforce arity', '[Decision(Options = "Yes;No", Values = "1;2")]', '[Decision(Options = "Sí", Values = "1;2")]', false],
      ['removed English option', decision('Yes;No', '1;2;3'), decision('Sí', '1;2;3'), false],
      ['added option using a surplus value', decision('Yes', '1;2;3'), decision('Sí;No', '1;2;3'), false],
      ['not enough branch values', decision('Yes;No', '1'), decision('Sí;No', '1'), false],
      ['changed source values', decision('Yes', '1;2;3'), decision('Sí', '1'), false],
    ];
    for (const [name, en, es, valid] of cases) await t.test(name, async () => {
      await put(cwd, 'vn/sources/en/scene.txt', en);
      await put(cwd, 'vn/sources/provenance.json', { repository: sourceRepository, revision: revisionA, files: { scene: sha256(en) } });
      await put(cwd, 'gamedata/es_ES/story/scene.txt', es);
      let output, code = 0;
      try { output = (await run(process.execPath, ['--import', preload, cli, '--root=' + cwd, '--keys=scene'], { cwd })).stdout; }
      catch (error) { code = error.code; output = error.stdout; }
      assert.equal(code, valid ? 0 : 1, output);
      assert.match(output, valid ? /\nPASS\n/ : /\nFAIL\n/);
    });
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test('missing, unpinned, changed and empty English selections cannot pass verification', async () => {
  const root = await workspace();
  try {
    const command = ['--import', join(root, 'no-network.mjs'), cli, '--root=' + root];
    for (const selection of ['--keys=unknown', '--keys=', '--scope=not_present']) {
      await assert.rejects(run(process.execPath, [...command, selection]), (error) => error.code === 1 && !/\nPASS\n/.test(error.stdout));
    }
    await put(root, 'vn/sources/en/scene.txt', 'unreviewed drift');
    await assert.rejects(run(process.execPath, [...command, '--keys=scene']), (error) => /SOURCE BLOCKED/.test(error.stdout) && /FAIL/.test(error.stdout));
    await rm(join(root, 'vn/sources/en/scene.txt'));
    await assert.rejects(run(process.execPath, [...command, '--keys=scene']), (error) => /SOURCE BLOCKED/.test(error.stdout) && /FAIL/.test(error.stdout));
  } finally { await rm(root, { recursive: true, force: true }); }
});
