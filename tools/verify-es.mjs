#!/usr/bin/env node
// Verify translated Spanish story files against their English source.
//
//   node tools/verify-es.mjs --scope=main_04
//   node tools/verify-es.mjs --keys=activities/act10d5/level_act10d5_st01,...
//
// Run this after every `translate.mjs --apply`. It checks the four things that
// have actually gone wrong in this project:
//
//   1. Tag drift   -- every [Command(...)] prefix, id and `values=` must be
//                     byte-identical to the source; only free text and the
//                     whitelisted name=/text=/options= values may differ.
//   2. Placeholders -- no stray {TOKn} (un-converted) and no leftover NUL bytes.
//   3. Decision arity -- preserve the English option count and provide a value
//                     for every option. Surplus source values are unused.
//   4. Terms       -- no untranslated lore words left in the Spanish.
//
// Note on (1): some lines carry free text AFTER the closing ']' -- stage titles
// on [HEADER(...)] do this. That text is translatable, so the comparison marks
// it <TITLE> rather than treating the difference as drift. Without this the
// check reports false drift on essentially every file.

import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { createStorySources, projectRoot } from './lib/story-source.mjs';
import { isResourceName } from '../vn/script.mjs';
const { values: args } = parseArgs({ options: {
  keys: { type: 'string' }, scope: { type: 'string' }, root: { type: 'string' },
} });
const sources = createStorySources({ root: resolve(args.root || projectRoot) });
const NUL = String.fromCharCode(0);
const FORBIDDEN = /\bInfected\b|Oripathy|\bArts\b|\bCaster\b|Lanzador/;

// Reduce a file to its structural skeleton: tag text with whitelisted attribute
// values blanked, free dialogue collapsed to <FREE>, trailing post-']' text to
// <TITLE>. Two files with the same skeleton differ only where they are allowed to.
const skeleton = (s) =>
  s
    .split(/\r?\n/)
    .map((line) => {
      const t = line.trim();
      if (!t.startsWith("[")) return t === "" ? "" : "<FREE>";
      const close = line.lastIndexOf("]");
      const command = /^\[\s*(\w+)/.exec(t)?.[1].toLowerCase();
      const speaker = command === "name" || command === "name2";
      const tag = line
        .slice(0, close + 1)
        .replace(/\b(name2?\s*=\s*)"((?:[^"\\]|\\.)*)"/gi, (match, prefix, value) => {
          if (!speaker && command !== "character") return match;
          return isResourceName(value, speaker) ? match : prefix + '""';
        })
        .replace(/\b(text\s*=\s*)"(?:[^"\\]|\\.)*"/gi, (match, prefix) =>
          command === "subtitle" || command === "sticker" ? prefix + '""' : match)
        .replace(/\b(options\s*=\s*)"(?:[^"\\]|\\.)*"/gi, (match, prefix) =>
          command === "decision" ? prefix + '""' : match);
      return tag + (line.slice(close + 1).trim() ? " <TITLE>" : "");
    })
    .join("\n");

const keys = await sources.selectKeys({ keys: args.keys, scope: args.scope });
let drift = 0, strayTok = 0, strayNul = 0, decisions = 0, decisionBad = 0, terms = 0;

for (const key of keys) {
  let en, es;
  try {
    en = (await sources.english(key)).text;
    es = (await sources.spanish(key)).text;
  } catch (error) {
    console.log(`SOURCE BLOCKED ${key}: ${error.message}`);
    drift++;
    continue;
  }

  const a = skeleton(en).split("\n");
  const b = skeleton(es).split("\n");
  if (a.join("\n") !== b.join("\n")) {
    drift++;
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (a[i] !== b[i]) {
        console.log(`DRIFT ${key} line ${i}`);
        console.log(`   EN ${JSON.stringify(a[i])}`);
        console.log(`   ES ${JSON.stringify(b[i])}`);
        break;
      }
    }
  }
  if (/\{TOK\d+\}/.test(es)) { strayTok++; console.log(`STRAY {TOKn} in ${key}`); }
  if (es.includes(NUL))      { strayNul++; console.log(`NUL bytes in ${key}`); }

  const sourceLines = en.split(/\r?\n/);
  for (const [index, line] of es.split(/\r?\n/).entries()) {
    if (!/^\s*\[\s*decision\s*\(/i.test(line)) continue;
    decisions++;
    const options = /\boptions\s*=\s*"([^"]*)"/i;
    const translated = line.match(options)?.[1];
    const original = sourceLines[index]?.match(options)?.[1];
    const values = line.match(/\bvalues\s*=\s*"([^"]*)"/i)?.[1];
    if (!translated || !original || !values || translated.split(";").length > values.split(";").length
      || translated.split(";").length !== original.split(";").length) {
      decisionBad++;
      console.log(`DECISION ARITY ${key}: ${line.slice(0, 100)}`);
    }
  }
  if (FORBIDDEN.test(es)) {
    terms++;
    const hit = es.split(/\r?\n/).find((l) => FORBIDDEN.test(l));
    console.log(`UNTRANSLATED TERM ${key}: ${hit.slice(0, 100)}`);
  }
}

const ok = !drift && !strayTok && !strayNul && !decisionBad && !terms;
console.log(
  `\nfiles: ${keys.length} | tag drift: ${drift} | stray {TOKn}: ${strayTok} | ` +
    `NUL: ${strayNul} | untranslated terms: ${terms}`,
);
console.log(`Decision lines: ${decisions} | invalid option counts: ${decisionBad}`);
console.log(ok ? "PASS" : "FAIL");
process.exit(ok ? 0 : 1);
