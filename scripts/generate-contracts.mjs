import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { wireSchemas } from '../packages/contracts/dist/index.js';
import { format, resolveConfig } from 'prettier';

const args = process.argv.slice(2);
if (args.some((arg) => arg !== '--check') || args.length > 1) {
  throw new Error('Usage: node scripts/generate-contracts.mjs [--check]');
}
const check = args.includes('--check');
const directory = new URL('../packages/contracts/schemas/', import.meta.url);

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right, 'en'))
        .map(([key, child]) => [key, canonical(child)]),
    );
  }
  return value;
}

const formatting = await resolveConfig(
  fileURLToPath(new URL('../.prettierrc.json', import.meta.url)),
);
const expected = new Map(
  await Promise.all(
    Object.entries(wireSchemas).map(async ([name, schema]) => [
      `${name}.schema.json`,
      await format(
        JSON.stringify(
          canonical({ $schema: 'http://json-schema.org/draft-07/schema#', ...schema }),
        ),
        { ...formatting, parser: 'json' },
      ),
    ]),
  ),
);

if (!check) await mkdir(directory, { recursive: true });
const drift = [];
for (const [name, contents] of expected) {
  const target = new URL(name, directory);
  if (check) {
    const actual = await readFile(target, 'utf8').catch((error) => {
      if (error.code === 'ENOENT') return undefined;
      throw error;
    });
    if (actual !== contents) drift.push(name);
  } else {
    await writeFile(target, contents);
  }
}
const existing = await readdir(directory).catch((error) => {
  if (error.code === 'ENOENT' && check) return [];
  throw error;
});
for (const name of existing) {
  if (name.endsWith('.schema.json') && !expected.has(name)) drift.push(name);
}
if (drift.length > 0) {
  console.error(`Contract schema drift in ${fileURLToPath(directory)}: ${drift.join(', ')}`);
  process.exitCode = 1;
} else {
  console.log(`${check ? 'Checked' : 'Generated'} ${expected.size} contract schemas.`);
}
