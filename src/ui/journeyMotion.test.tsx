import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { journeyBreath, journeyPaperOpacity } from './journeyMotion';
import { JourneyPaper, JourneyArrows } from './JourneyPaper';

test('a visit and a repeated visit each have one symmetric breath over their resolved duration', () => {
  for (const phase of ['playing', 'self-loop'] as const) {
    for (const duration of [1, 16, 87.5, 800]) {
      const at = (seconds: number) => journeyBreath({ phase, phraseProgress: seconds / duration });
      assert.equal(at(0), 0);
      assert.equal(at(duration / 2), 1);
      assert.equal(at(duration), 0);
      for (let i = 1; i <= 50; i++) {
        const time = (i * duration) / 100;
        assert.ok(at(time) > at(((i - 1) * duration) / 100));
        assert.ok(Math.abs(at(time) - at(duration - time)) < 1e-12);
      }
    }
  }
});
test('morph transfers colour only, ending fades and stale progress cannot restart a breath', () => {
  const clock = { currentNodeId: 'a', nextNodeId: 'b', phraseProgress: 0.5, morphProgress: 0.25 };
  for (const phase of ['idle', 'ended', 'morphing', 'ending'] as const) {
    const c = { ...clock, phase };
    assert.equal(journeyBreath(c), 0);
    assert.equal(journeyPaperOpacity(c, 'a'), phase === 'ending' || phase === 'morphing' ? 0.75 : 0);
    assert.equal(journeyPaperOpacity(c, 'b'), phase === 'morphing' ? 0.25 : 0);
    assert.equal(journeyPaperOpacity(c, 'other'), 0);
  }
  for (const phraseProgress of [-1, 1.1, NaN])
    assert.equal(journeyBreath({ phase: 'playing', phraseProgress }), 0);
});
test('all three sheets reach their maximum together, with no free-running animation', () => {
  const render = (phraseProgress: number) =>
    renderToStaticMarkup(
      <JourneyPaper
        breath={journeyBreath({ phase: 'playing', phraseProgress })}
        radius={50}
        color="#c4724e"
        opacity={1}
      />,
    );
  assert.equal(render(0), render(1));
  assert.doesNotMatch(render(0.5), /animate|keyframes|roll/i);
  assert.equal(render(0.5).match(/journey-fibres/g)?.length, 3);
  const sizes = (t: number) => [...render(t).matchAll(/scale\(([^)]+)\)/g)].map((m) => Number(m[1]));
  assert.equal(sizes(0.5).length, 3);
  sizes(0.5).forEach((value, i) => assert.ok(value > sizes(0.49)[i]! && value > sizes(0.51)[i]!));
});
test('arrows and light follow the curved connection, with the light driven by morph progress', () => {
  const path = { getPointAtLength: (x: number) => ({ x, y: (x * x) / 100 }) } as SVGPathElement;
  const svg = renderToStaticMarkup(
    <JourneyArrows path={path} length={100} duration={5} color="black" progress={0.5} />,
  );
  assert.match(svg, /translate\(50 25\) rotate\(45\)/);
  assert.match(svg, /data-journey-light/);
});
