import type { RoutingRowId } from '../routing';

// Pulse the tip and both tiers only on an actual engine event. Avoid a React render or an analyser loop per note.
const last = new Map<RoutingRowId, number>();
export function pulseBranch(id: RoutingRowId, strength: number) {
  if (
    document.visibilityState !== 'visible' ||
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  )
    return;
  const now = performance.now();
  if (now - (last.get(id) ?? -Infinity) < 60) return;
  last.set(id, now);
  const height = 1.06 + Math.min(1, Math.max(0, strength)) * 0.13;
  const timing = { duration: id === 'drums' ? 175 : 410, easing: 'ease-out' };
  const tip = document.querySelector<SVGGElement>(`.ks-running [data-tip-engine="${id}"]`);
  if (tip?.dataset.pigment) {
    const ink = tip.getAttribute('color') ?? 'currentColor';
    tip.animate?.(
      [
        { color: ink, transform: 'scale(1)' },
        { color: tip.dataset.pigment, transform: `scale(${height})`, offset: 0.18 },
        { color: ink, transform: 'scale(1)' },
      ],
      timing,
    );
  }
  document.querySelectorAll<SVGGElement>(`.ks-running [data-engine="${id}"] .ks-sprig`).forEach((sprig) => {
    sprig.animate?.(
      [
        { transform: 'scaleY(1)' },
        { transform: `scaleY(${height})`, offset: 0.18 },
        { transform: 'scaleY(1)' },
      ],
      timing,
    );
  });
}
