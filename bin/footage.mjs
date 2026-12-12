#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { downloadFootage, listSources, searchFootage } from '../src/footage.mjs';

const usage = `Footage Toolkit

  node bin/footage.mjs sources
  node --env-file-if-exists=.env bin/footage.mjs search --query "Bangkok street" --orientation portrait --out results.json
  node bin/footage.mjs download --from results.json --id pexels:123 --dir footage-output

Search: --provider auto|pexels|pixabay|coverr, --kind any|footage|motion,
        --orientation any|portrait|landscape|square, --limit 1–20, --page 1–50
Search matches are written as JSON. Download saves one selected MP4 and source.json.
`;

async function main([command, ...args]) {
  if (!command || command === '--help' || command === 'help') return process.stdout.write(usage);
  if (command === 'sources') {
    parseArgs({ args, options: {} });
    return console.log(JSON.stringify(listSources(), null, 2));
  }
  if (command === 'search') {
    const { values } = parseArgs({ args, options: {
      query: { type: 'string' }, provider: { type: 'string' }, orientation: { type: 'string' },
      kind: { type: 'string' }, limit: { type: 'string', default: '8' }, page: { type: 'string', default: '1' },
      out: { type: 'string' },
    } });
    const { out, limit, page, ...options } = values;
    const manifest = await searchFootage({ ...options, limit: Number(limit), page: Number(page) });
    const json = JSON.stringify(manifest, null, 2) + '\n';
    if (!out) return process.stdout.write(json);
    await writeFile(out, json, { flag: 'wx', mode: 0o600 });
    return console.error(`Saved ${manifest.results.length} results to ${out}.`);
  }
  if (command === 'download') {
    const { values } = parseArgs({ args, options: {
      from: { type: 'string' }, id: { type: 'string' }, dir: { type: 'string' },
    } });
    if (!values.from || !values.id) throw new Error('Download needs --from <manifest.json> and --id <provider:id>.');
    const manifest = JSON.parse(await readFile(values.from, 'utf8'));
    return console.log(JSON.stringify(await downloadFootage(manifest, values.id, values.dir), null, 2));
  }
  throw new Error(`Unknown command ${command}. Run with --help.`);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
