import test from 'node:test';
import assert from 'node:assert/strict';
import { extractSegments, applyEdits } from '../lib/avg-parse.mjs';

test('numbered speaker terms translate without changing asset references or stage positions', () => {
  const source = '[Character(name="char_017_homura_3#5", name2="Mr. Yeti #1")]\n'
    + '[name="Mr. Yeti #1"]  Hello.\n'
    + '[name2="Mr. Yeti #1"]\n'
    + '[name="Yeti #1"]\n'
    + '[name="Unknown #2"]\n'
    + '[name="char_017_homura_3#5"]\n'
    + '[name="$voice#1"]\n'
    + '[characteraction(name="Mr. Yeti #1")]\n';
  const glossary = {
    doNotTranslate: ['Yeti #1'],
    terms: { 'Mr. Yeti #1': 'Señor Yeti #1', 'Yeti #1': 'Do not use',
      'char_017_homura_3#5': 'Do not use', '$voice#1': 'Do not use' },
  };
  const { segments, warnings } = extractSegments(source, glossary);
  assert.deepEqual(warnings, []);
  assert.deepEqual(segments.map(({ value, kind, line }) => ({ value, kind, line })), [
    { value: 'Mr. Yeti #1', kind: 'name', line: 2 },
    { value: 'Hello.', kind: 'free', line: 2 },
    { value: 'Mr. Yeti #1', kind: 'name', line: 3 },
  ]);
  assert.equal(applyEdits(source, segments.map(s => ({ ...s, replacement: s.kind === 'name' ? 'Señor Yeti #1' : 'Hola.' }))),
    source.replace('[name="Mr. Yeti #1"]  Hello.', '[name="Señor Yeti #1"]  Hola.')
      .replace('[name2="Mr. Yeti #1"]', '[name2="Señor Yeti #1"]'));
});
