import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseScript, buildTimeline, validateProgress, speakerCharacter, choiceReviewRanges } from '../script.mjs';
import { characterId, imageURLs } from '../assets.mjs';

const es = parseScript(await readFile(new URL('../../gamedata/es_ES/story/obt/guide/beg/0_welcome_to_guide.txt', import.meta.url), 'utf8'));
const en = parseScript(await readFile(new URL('../sources/en/obt/guide/beg/0_welcome_to_guide.txt', import.meta.url), 'utf8'));
const decisions = es.filter((item) => item.command === 'decision');
const answersFor = (value) => Object.fromEntries(decisions.map((item) => [item.line, item.args.values.includes(';') ? value : '1']));

test('bare directives accept trailing whitespace while retaining physical lines and quoted values', () => {
  const commands = parseScript('\n[Dialog ]\n[ dIaLoG\t]\n[name=" Speaker "] Hello');
  assert.deepEqual(commands, [
    { command: 'dialog', args: {}, text: '', line: 2 },
    { command: 'dialog', args: {}, text: '', line: 3 },
    { command: 'line', args: { name: ' Speaker ' }, text: 'Hello', line: 4 },
  ]);
  const timeline = buildTimeline(commands);
  assert.equal(timeline[0].line, 4);
  assert.deepEqual(timeline[0].events.map(event => event.line), [2, 3]);
  assert.equal(timeline.at(-1).kind, 'end');
  assert.throws(() => parseScript('[Unknown ]'), /Unsupported directive/);
});

test('6-8 source spelling daley retains delay timing and bilingual alignment', async () => {
  const parsed = [];
  for (const path of ['../../gamedata/es_ES/story/obt/main/level_main_06-07_beg.txt',
    '../sources/en/obt/main/level_main_06-07_beg.txt']) {
    const source = await readFile(new URL(path, import.meta.url), 'utf8');
    assert.equal(source.split('\n')[20], '[daley(time=1)]');
    const commands = parseScript(source);
    assert.deepEqual(commands.find(item => item.line === 21),
      { command: 'delay', args: { time: '1' }, text: '', line: 21 });
    const timeline = buildTimeline(commands);
    assert.ok(timeline.flatMap(step => step.events).some(event => event.line === 21 && event.command === 'delay'));
    parsed.push(commands.map(({ command, line, args }) => ({ command, line, values: args.values, references: args.references })));
  }
  assert.deepEqual(parsed[0], parsed[1]);
});

test('the complete bilingual prologue is aligned and every directive is recognized', () => {
  for (const script of [es, en]) {
    assert.equal(script.filter((item) => item.command === 'line').length, 124);
    assert.equal(script.filter((item) => item.command === 'decision').length, 6);
    assert.equal(script.at(-1).command, 'tutorial');
  }
  const structure = (script) => script.map(({ command, line, args }) => ({ command, line, values: args.values, references: args.references }));
  assert.deepEqual(structure(es), structure(en));
  assert.equal(es.filter((item) => item.command === 'delay').length, 20);
});

test('each branching answer selects only its own dialogue and reaches the shared ending', () => {
  const branchLines = [
    es.find((item) => item.text.startsWith('Entiendo. Sé que')).line,
    es.find((item) => item.text.includes('¿de verdad no me recuerdas')).line,
    es.find((item) => item.text === 'Ah, em, hola.').line,
  ];
  for (const value of ['1', '2', '3']) {
    const timeline = buildTimeline(es, answersFor(value));
    branchLines.forEach((line, i) => assert.equal(timeline.some((item) => item.line === line), i + 1 === Number(value)));
    assert.equal(timeline.at(-1).kind, 'end');
    assert.equal(timeline.at(-2).text, '¡Por favor, toma el mando... de Rhodes Island!');
    assert.equal(timeline.at(-2).state.image.name, 'avg_0_3');
    assert.deepEqual(timeline.at(-2).state.characters, []);
  }
});

test('unanswered and invalid decisions stop playback instead of leaking a branch', () => {
  assert.equal(buildTimeline(es).at(-1).kind, 'choice');
  const answers = answersFor('1');
  answers[decisions[2].line] = 'invalid';
  const timeline = buildTimeline(es, answers);
  assert.equal(timeline.at(-1).line, decisions[2].line);
  assert.equal(timeline.filter((item) => item.kind === 'choice').length, 3);
});

test('6-2 keeps its single Doctor option, preserves source values and restores the same bilingual path', async () => {
  const scripts = await Promise.all([
    '../../gamedata/es_ES/story/obt/main/level_main_06-02_beg.txt',
    '../sources/en/obt/main/level_main_06-02_beg.txt',
  ].map(async (path) => parseScript(await readFile(new URL(path, import.meta.url), 'utf8'))));
  for (const commands of scripts) {
    const answers = Object.fromEntries(commands.filter((item) => item.command === 'decision').map((item) => [item.line, '1']));
    const decision = commands.find((item) => item.line === 198);
    assert.equal(decision.args.values, '1;2;3');
    assert.equal(choiceReviewRanges(commands).has(198), false, 'one visible option has no branch review range');
    const timeline = buildTimeline(commands, answers);
    assert.deepEqual(timeline.find((step) => step.line === 198).options, [{ text: decision.args.options, value: '1' }]);
    assert.equal(timeline.at(-1).kind, 'end');
    assert.equal(timeline.find((step) => step.line === 201).speaker, 'Blaze');
    for (const other of scripts) {
      const restored = validateProgress(other, { line: 201, answers });
      assert.equal(restored.timeline[restored.index].line, 201);
      assert.deepEqual(restored.answers, answers);
    }
    for (const unused of ['2', '3']) {
      const invalid = { ...answers, 198: unused };
      assert.equal(buildTimeline(commands, invalid).at(-1).line, 198);
      const restored = validateProgress(commands, { line: 201, answers: invalid });
      assert.equal(restored.timeline.at(-1).line, 198);
      assert.equal(Object.hasOwn(restored.answers, 198), false);
    }
  }
});

test('surplus values neither create branch markers nor become playable alternatives', () => {
  const commands = parseScript(`[Decision(options="A;B",values="a;b;unused")]
[Predicate(references="a;b")]
Shared`);
  assert.deepEqual([...choiceReviewRanges(commands)], [[1, { divergent: false, joinLine: 2 }]]);
  for (const answer of ['a', 'b']) assert.equal(buildTimeline(commands, { 1: answer }).at(-2).text, 'Shared');
  assert.equal(buildTimeline(commands, { 1: 'unused' }).at(-1).kind, 'choice');
});

test('skipped branch visuals never change the selected branch; snapshots are independent', () => {
  const script = parseScript('[Decision(options="A;B",values="a;b")]\n[Predicate(references="a")]\n[Character(name="one")]\n[name="A"] A\n[Predicate(references="b")]\n[Character(name="two")]\n[name="B"] B\n[Predicate(references="a;b")]\n[name="C"] Shared');
  const timeline = buildTimeline(script, { 1: 'a' });
  assert.deepEqual(timeline.find((item) => item.text === 'Shared').state.characters, ['one']);
  timeline[1].state.characters.push('changed');
  assert.deepEqual(timeline[2].state.characters, ['one']);
});

test('restore and language switching preserve physical line, choices, and stage state', () => {
  const answers = answersFor('3');
  const timeline = buildTimeline(es, answers);
  const flashback = timeline.find((item) => item.text === 'Sé que nos llevarás a la victoria.');
  assert.equal(flashback.state.background.name, 'bg_wild_a');
  assert.equal(flashback.state.grayscale, 0.8);
  const restored = validateProgress(en, { line: flashback.line, answers });
  assert.equal(restored.timeline[restored.index].line, flashback.line);
  assert.deepEqual(restored.timeline[restored.index].state, flashback.state);
  assert.deepEqual(restored.answers, answers);
  const corrupt = validateProgress(es, { line: -20, answers: { 999: '<script>', [decisions[1].line]: '1' } });
  assert.equal(corrupt.index, 0);
  assert.deepEqual(corrupt.answers, {});
});

test('asset URLs encode sprite expressions and unknown commands fail explicitly', () => {
  assert.equal(characterId('char_002_amiya_1#4'), 'char_002_amiya_1#4$1');
  assert.equal(characterId('char_016_medic'), 'char_016_medic#1$1');
  assert.ok(imageURLs('character', 'char_002_amiya_1#4')[0].includes('%234%241.png'));
  assert.deepEqual(imageURLs('portrait', 'char_002_Amiya_1#4$2'), [
    'https://cdn.jsdelivr.net/gh/akgcc/arkdata@main/thumbs/char_002_amiya_1%234%242.webp',
    'https://raw.githubusercontent.com/akgcc/arkdata/main/thumbs/char_002_amiya_1%234%242.webp',
  ]);
  assert.throws(() => parseScript('[Unsupported(key="x")]'), /Unsupported directive/);
  assert.throws(() => parseScript('[Decision(options="A;B",values="1")]'), /Invalid decision/);
});

test('history portraits follow the focused character and expression in each snapshot', () => {
  const steps = buildTimeline(parseScript(`[Character(name="first#2",name2="second#4",focus=2)]
[name="Second"] Hello
[Character(name="first#3",name2="second#4",focus=1)]
[name="First"] Reply
Narration with characters still visible
[Character(name="first",name2="second",focus=0)]
[name="Both"] Together
[Character(name="first",focus=-1)]
[name="Offscreen"] Elsewhere
[Character(name="char_empty")]
[name="Hidden"] No portrait
[Character]
[name="Unseen"] No sprite
[Character(name="first")]
[name="First"] Default focus
[Decision(options="Yes;No",values="1;2")]`));
  assert.deepEqual(steps.map(speakerCharacter), ['second#4', 'first#3', null, null, null, null, null, 'first', null]);
  assert.equal(speakerCharacter({ ...steps[0], speaker: '  ' }), null);
  assert.equal(speakerCharacter({ ...steps[0], state: { characters: ['first'], focus: 2 } }), null);
  const spanish = buildTimeline(es, answersFor('1'));
  const english = buildTimeline(en, answersFor('1'));
  assert.deepEqual(spanish.map(speakerCharacter), english.map(speakerCharacter), 'portraits are independent of translated speaker names');
});

test('read flags from older saves open the ending even with intermediate or incomplete positions', () => {
  const answers = answersFor('2');
  const timeline = buildTimeline(es, answers), middle = timeline[Math.floor(timeline.length / 2)];
  const completed = validateProgress(es, { line: middle.line, answers, read: true });
  assert.equal(completed.timeline[completed.index].kind, 'end');
  assert.deepEqual(completed.answers, answers);
  assert.ok(completed.index > 0, 'a complete branch retains its reading history');
  for (const line of [undefined, 3, middle.line, 999999]) {
    const partial = validateProgress(es, { line, answers: {}, read: true });
    assert.equal(partial.timeline[partial.index].kind, 'end');
    assert.deepEqual(partial.answers, {});
  }
  const reading = validateProgress(es, { line: middle.line, answers, read: false });
  assert.equal(reading.timeline[reading.index].line, middle.line);
});
