import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const manifestPath = resolve('dist/manifest.webmanifest');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));

manifest.start_url = './#/';
manifest.shortcuts = (manifest.shortcuts || []).map((shortcut) => ({
  ...shortcut,
  url: `./#/${String(shortcut.url || '').replace(/^\.\/?/, '')}`,
}));

await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
