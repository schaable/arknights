import { restoreTables } from './tables.mjs';
const directory = process.argv[2];
if (!directory || process.argv.length !== 3) throw new Error('Usage: node tools/catalog/restore-tables.mjs <empty-directory>');
await restoreTables(directory);
console.log(`Restored seven checksum-verified tables to ${directory}`);
