// Run each harness with a fresh browser profile against the packaged tree.
import { spawnSync } from 'node:child_process';
import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { projectRoot } from '../../tools/lib/story-source.mjs';

const { values: { media }, positionals } = parseArgs({ allowPositionals: true, options: { media: { type: 'boolean' } } });
const suites = media ? ['browser', 'covers', 'history', 'scenes', 'loading']
  : ['migration', 'regressions', 'review', 'navigation', 'library', 'branches', 'preferences', 'autoplay',
    'fullscreen', 'keyboard', 'characters', 'operators', 'topics', 'loading'];
for (const name of positionals) {
  if (!suites.includes(name)) throw new Error('Expected one of ' + suites.join(', '));
}
const artifact = resolve(process.env.VN_ARTIFACT || resolve(projectRoot, 'dist/site'));
await access(resolve(artifact, 'index.html'));
const mounts = process.env.VN_BASE_PATH ? [process.env.VN_BASE_PATH] : ['/', '/arknights/'];
const results = resolve(process.env.VN_SCREENSHOTS || 'test-results', media ? 'media' : 'offline');
let passed = 0;
for (const base of mounts) for (const name of positionals.length ? positionals : suites) {
  if (!/^\/(?:[\w-]+\/)*$/.test(base)) throw new Error('Expected a path such as / or /arknights/');
  const screenshots = resolve(results, base === '/' ? 'root' : base.slice(1), name);
  console.log('Testing ' + name + ' at ' + base + ' from ' + artifact);
  const env = { ...process.env, VN_ARTIFACT: artifact, VN_BASE_PATH: base, VN_SCREENSHOTS: screenshots,
    VN_OFFLINE: media ? '0' : '1' };
  // Release runs always use the selected catalog and full traversal.
  for (const key of ['VN_CANDIDATE_DATA', 'VN_FAILURES_ONLY', 'VN_REAL_ART']) delete env[key];
  const result = spawnSync(process.execPath, ['vn/tests/' + name + '.cjs'], { cwd: projectRoot, stdio: 'inherit', env });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(name + ' failed at ' + base + ' (' + (result.signal || result.status) + ')');
  passed++;
}
console.log('Passed ' + passed + ' ' + (media ? 'network media' : 'offline') + ' browser checks.');
