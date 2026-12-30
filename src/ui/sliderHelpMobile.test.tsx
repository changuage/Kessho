import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { SliderHelpProvider, StudioHelpToggle } from './SliderHelpOverlay';

test('Studio help is an in-flow header button, without invisible or floating viewport controls', () => {
  const html = renderToStaticMarkup(<SliderHelpProvider inlineControl activePage="synth">
    <header><StudioHelpToggle /></header><main>Project</main>
  </SliderHelpProvider>);
  assert.match(html, /<header><button[^>]+studio-inline-help-toggle/);
  assert.match(html, /aria-label="Show control help" aria-pressed="false"/);
  assert.doesNotMatch(html, /slider-help-floating|Triple-click to toggle control help/);
  assert.equal((html.match(/<button/g)||[]).length,1);
});
