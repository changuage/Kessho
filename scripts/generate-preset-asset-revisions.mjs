/** Verify repo-local asset bytes; never retrieve or embed audio in preset records. */
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { SAMPLE_LIBRARY_REGISTRY } from '../src/audio/sampleLibraries/sampleLibraryRegistry.ts';
import { NATURE_SAMPLE_CATALOG } from '../src/audio/natureSampleCatalog.ts';
import { encodeExactPresetJson } from '../src/presets/presetExactEncoding.ts';

const digest = value => createHash('sha256').update(value).digest('hex');
const root = path.resolve('public/samples');
const files = new Map();
async function filePin(relative) {
  const full = path.resolve(root, relative);
  if (!full.startsWith(root + path.sep)) throw new Error('Asset outside local sample root');
  if ((await fs.lstat(full)).isSymbolicLink()) throw new Error('Unexpected symlink for asset ' + relative);
  const bytes = await fs.readFile(full);
  if (!bytes.length || bytes.subarray(0,4).toString() !== 'OggS') throw new Error('Not actual Ogg audio: ' + relative);
  const sha256 = digest(bytes);
  const item = { path: relative, sha256, bytes: bytes.length };
  files.set(relative, item);
  return item;
}

const groups = {};
for (const library of SAMPLE_LIBRARY_REGISTRY) {
  const assets = [];
  if (library.assetBasePath !== 'samples') throw new Error('Unverified base path');
  for (const sample of library.samples) assets.push({ sample, file: await filePin(sample.assetPath) });
  // Hash both exact sample-selection/loop metadata and every actual referenced byte.
  const definition = { ...library, samples: assets };
  groups['sample-library:' + library.libraryKey] = {
    revision: digest(encodeExactPresetJson(definition)),
    files: [...new Set(assets.map(a => a.file.path))].sort(),
  };
}
for (const sample of NATURE_SAMPLE_CATALOG) {
  const file = await filePin(sample.assetPath);
  groups['nature:' + sample.id] = { revision: digest(encodeExactPresetJson({ sample, file })), files: [file.path] };
}
const product = JSON.parse(await fs.readFile('src/audio/coreProductAssetManifest.json','utf8'));
for (const sample of product.soundscapes) {
  const file = await filePin(sample.path);
  groups['soundscape:' + sample.key] = { revision: digest(encodeExactPresetJson({ sample, file })), files: [file.path] };
}
const output = JSON.stringify({ format: 'kessho-preset-asset-revisions-v1', groups, files: [...files.values()].sort((a,b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0) },null,2) + '\n';
const dest = 'src/presets/presetAssetRevisions.generated.json';
if (process.argv.includes('--check')) {
  if (output !== await fs.readFile(dest,'utf8')) throw new Error('Asset revision manifest drift');
} else {
  await fs.writeFile(dest,output,{flag:'wx'});
}
console.log('Verified asset groups',Object.keys(groups).length,'unique exact local byte files',files.size,'manifest SHA256',digest(output));
