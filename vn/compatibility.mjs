import { parseScript, buildTimeline, decisionOptions, isResourceName } from './script.mjs';

// Keep source line numbers: saves and language switching use physical AVG lines.
export function scriptSignature(commands) {
  return JSON.stringify(commands.map(({ text, args, ...item }) => ({ ...item,
    // Counts were implicit when every value had an option. Record surplus-value
    // decisions explicitly without invalidating fingerprints of existing saves.
    ...(item.command === 'decision' && args.options.split(';').length < args.values.split(';').length
      ? { optionCount: decisionOptions(args).length } : {}),
    args: Object.fromEntries(Object.entries(args).filter(([key, value]) => {
      if (item.command === 'decision' && key === 'options') return false;
      if (item.command === 'line' && key === 'name') return isResourceName(value, true);
      return true;
    })),
  })));
}

// The audit also checks individual directives in files the parser cannot play
// all the way through. Keep its variant checks in sync with publication.
export function unsupportedVariant({ command, args: a }) {
  if ((a.yscale && a.xscale && a.yscale !== a.xscale)
    || (a.yscaleto && a.xscaleto && a.yscaleto !== a.xscaleto)
    || (a.yscalefrom && a.xscalefrom && a.yscalefrom !== a.xscalefrom)) {
    return 'Nonuniform image scaling';
  }
  if (command === 'dialog' && 'head' in a) return 'Portrait chat dialogue';
  if (command === 'cameraeffect' && a.effect?.toLowerCase() !== 'grayscale') return `Camera effect: ${a.effect}`;
  if (command === 'gotopage' && a.dest?.toLowerCase() !== 'home') return `Page destination: ${a.dest}`;
  if (command === 'charactercutin' && ((a.style && a.style !== 'cutin')
    || (a.fadestyle && !['alpha', 'horiz_expand_center'].includes(a.fadestyle)))) {
    return 'Unvalidated cut-in style';
  }
  if (command === 'showitem' && a.is_module && !['false', '0'].includes(a.is_module.toLowerCase())) {
    return 'Module item artwork';
  }
}

export function inspectScript(source) {
  let commands;
  try { commands = parseScript(source); }
  catch (error) { return { issues: [{ code: error.code || 'invalid', line: error.line, command: error.command, detail: error.message }] }; }
  const issues = [];
  const soundKeys = new Set();
  let values = [], conditional = false;
  for (const item of commands) {
    const { command, args: a, line } = item;
    if (command === 'predicate') conditional = !!a.references && values.some((value) => !a.references.split(';').includes(value));
    if (command === 'decision') {
      if (conditional) issues.push({ code: 'unsupported', command, line, detail: 'Conditional or nested decisions' });
      values = decisionOptions(a).map((option) => option.value); conditional = false;
    }
    const detail = unsupportedVariant(item);
    if (detail) issues.push({ code: 'unsupported', command, line, detail });
    if (command === 'playmusic' || command === 'playsound') {
      for (const value of [a.key, a.intro].filter(Boolean)) soundKeys.add(value.replace(/^\$/, ''));
    }
  }
  // Exercise every answer at each decision, without exponential combinations.
  // AVG predicates here depend only on the most recent decision.
  if (!issues.length) try {
    const choices = commands.filter((c) => c.command === 'decision');
    const answers = Object.fromEntries(choices.map((c) => [c.line, decisionOptions(c.args)[0].value]));
    const paths = [answers, ...choices.flatMap((c) => decisionOptions(c.args).slice(1).map(({ value }) => ({ ...answers, [c.line]: value })))];
    for (const path of paths) {
      const timeline = buildTimeline(commands, path);
      if (!timeline.some((s) => s.kind === 'dialogue') || timeline.at(-1).kind !== 'end') throw new Error('Incomplete story path');
    }
  } catch (error) { issues.push({ code: error.code || 'invalid', detail: error.message }); }
  const cover = commands.find((c) => ['background', 'image'].includes(c.command) && c.args.image && !/^(bg_)?(black|white)$/i.test(c.args.image));
  return { commands, issues, soundKeys: [...soundKeys].sort(), cover: cover ? [cover.command, cover.args.image] : null };
}
