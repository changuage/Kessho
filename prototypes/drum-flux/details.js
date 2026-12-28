import { defs, conditions, list } from './rhythm.js';
import { btn, select, slider, tint } from './controls.js';
export function detailBody(q, info) {
  const { k, a, step, events, n, value } = info;
  const l = q.lanes[k],
    d = l.detail[a] || {};
  const v = l.pins[a] ?? l.values[a] ?? value;
  const [name, min, max, , unit] = defs[k];
  const ctrl = (key, label, initial, min, max, u = '', inc = 1) =>
    slider('detail.' + key, label, d[key] ?? initial, min, max, u, inc);
  let html =
    k === 'trig'
      ? select('value', 'Condition', conditions, v, list(8))
      : slider('value', name, v, min, max, unit, k === 'pitch' ? 0.1 : 1);
  if (k === 'pitch') {
    html += select(
      'detail.fromLast',
      'Glide',
      ['Within hit', 'From previous'],
      Number(d.fromLast || 0),
      [0, 1],
    );
    if (!d.fromLast) html += ctrl('glide', 'Bend', events[0]?.glide || 0, -36, 36, ' st', 0.1);
    html += ctrl('ms', 'Time', events[0]?.ms ?? 65, 1, 400, ' ms') + ctrl('curve', 'Curve', 0, -100, 100);
  }
  if (k === 'ratchet')
    html += ctrl('span', 'Duration', 100, 5, 100, '%') + ctrl('spacing', 'Spacing', 1, 0.2, 4, '', 0.05);
  if (['pitch', 'morph', 'distance', 'v'].includes(k)) {
    html += btn('ramp', 'toggle', d.end != null ? 'Remove ramp' : '+ Ramp across burst', d.end != null);
    if (d.end != null)
      html += ctrl('end', 'End', v, min, max, unit) + ctrl('ramp', 'Ramp curve', 1, 0.2, 4, '', 0.05);
  }
  if (l.pins[a] != null || d.end != null || Object.keys(d).length) html += btn('clear', 'cell', 'Reset cell');
  if (events.length) {
    const h = { ...events[n], ...q.attacks[step]?.[n] };
    html +=
      '<hr><div class="line"><strong>Attack ' +
      (n + 1) +
      ' / ' +
      events.length +
      '</strong>' +
      btn('attack', 'toggle', info.open ? 'Hide detail' : 'Edit attacks', info.open) +
      '</div>';
    html +=
      '<div class="attacks">' +
      events
        .map(
          (hit, i) =>
            '<button data-attack="' +
            i +
            '" style="--v:' +
            hit.v +
            '%;--col:' +
            tint(hit.morph) +
            '" aria-pressed="' +
            (i === n) +
            '">' +
            (i + 1) +
            '</button>',
        )
        .join('') +
      '</div>';
    if (info.open) {
      const row = (key, name, min, max, u, step = 1) => slider('hit.' + key, name, h[key], min, max, u, step);
      html +=
        row('t', 'Position', 0, 0.999, '', 0.001) +
        row('pitch', 'Pitch', -48, 48, ' st', 0.1) +
        row('glide', 'Glide', -36, 36, ' st', 0.1) +
        row('ms', 'Glide time', 1, 400, ' ms') +
        row('v', 'Expression', 0, 100, '%') +
        row('morph', 'Morph', 0, 100, '%') +
        row('distance', 'Distance', 0, 100, '%') +
        row('nudge', 'Nudge', -35, 35, ' ms') +
        row('gate', 'Gate', 0.05, 2, '×', 0.01) +
        row('crush', 'Hold', 1, 16, '×') +
        btn('clear', 'attack', 'Reset attack');
    }
  }
  return html;
}
