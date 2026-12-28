import { build } from 'esbuild';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { DEFAULT_STATE, decodeStateFromUrl, encodeStateToUrl } from '../../src/ui/state.ts';
import {
  extractEuclideanPatternDataFromDrumState,
  buildDrumEuclideanStateFromPatternData,
} from '../../src/presets/euclideanPatternBank.ts';
import { hashCanonicalJson } from '../../src/presets/presetStorageV2.ts';

const result = await build({
  stdin: {
    contents: `
import React from "react";
import {createRoot} from "react-dom/client";
import Studio from "./src/ui/drums/FluxStudio";
const root=createRoot(document.querySelector("main"));
window.mount=value=>root.render(<Studio key={++window.version} value={value} onStateChange={f=>window.saved=f({}).drumFlux} onClose={()=>{}}/>);
window.version=0;
window.mount("");
`,
    loader: 'tsx',
    resolveDir: process.cwd(),
  },
  jsx: 'automatic',
  bundle: true,
  write: false,
  plugins: [
    {
      name: 'html',
      setup(b) {
        b.onLoad({ filter: /index[.]html$/ }, (a) => ({
          contents: readFileSync(a.path, 'utf8'),
          loader: 'text',
        }));
      },
    },
  ],
});
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 1000 } });
  page.on('pageerror', console.error);
  page.setDefaultTimeout(4500);
  await page.setContent('<main></main>');
  await page.addScriptTag({ content: result.outputFiles[0].text });
  const f = page.frameLocator('iframe');
  await f.locator('[data-dual="attack"]').click();
  await f.locator('[data-time="attack"][data-top=true]').fill('61');
  await f.locator('[data-menu="presets"]').click();
  await f.locator('[data-preset="4"]').click();
  await f.locator('#freeze').click();
  await f.locator('#print').click();
  await page.waitForFunction(() => window.saved && JSON.parse(window.saved).program.parts[2].slots[1]?.take);
  const drumFlux = await page.evaluate(() => window.saved);
  const state = { ...DEFAULT_STATE, drumFlux };
  const data = extractEuclideanPatternDataFromDrumState(state);
  assert.equal(data.drumFlux, drumFlux);
  assert.equal(buildDrumEuclideanStateFromPatternData(data).drumFlux, drumFlux);
  assert.equal(decodeStateFromUrl(encodeStateToUrl(state)).drumFlux, drumFlux);
  const hash = await hashCanonicalJson(data);
  if (process.env.FLUX_FIXTURE) writeFileSync(process.env.FLUX_FIXTURE, JSON.stringify({ hash, data }));
  await page.evaluate((v) => window.mount(v), data.drumFlux);
  await f.locator('[data-slot="1"][aria-pressed=true]').waitFor();
  assert.equal(await f.locator('[data-time="attack"][data-top=true]').inputValue(), '61');
  await f.locator('[data-mode="Flux"]').click();
  assert.equal(await f.locator('[data-axis=x]').textContent(), '100%');
  console.log('PASS · Flux editor, range, print, registry, URL and restore', hash);
} finally {
  await browser.close();
}
