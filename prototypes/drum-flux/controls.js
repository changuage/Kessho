import {
  voices,
  paths,
  list,
  clamp,
  defs,
  conditions,
  links,
  axis,
  connected,
  presets,
  current,
} from './rhythm.js';
export const num = (n) => String(n).padStart(2, '0');
const join = (a) => a.join('');
export const label = (s, i) => num(i + 1) + ' ' + voices[s.parts[i].voice];
export const btn = (key, value, text, on, title = '') =>
  `<button data-${key}="${value}" ${on == null ? '' : 'aria-pressed="' + on + '"'} title="${title}">${text}</button>`;
export const tabs = (key, values, active) => join(values.map((v) => btn(key, v, v, v === active)));
export function slider(key, name, value, min = 0, max = 100, unit = '%', step = 1) {
  return `<label class="rail"><span>${name}</span><input aria-label="${name}" type="range" min="${min}" max="${max}" step="${step}" data-control="${key}" value="${value}" data-unit="${unit}"><output>${+Number(value).toFixed(2)}${unit}</output></label>`;
}
export const select = (key, name, labels, value, values = labels, disabled = []) =>
  `<label class="choice">${name ? '<span>' + name + '</span>' : ''}<select aria-label="${name || key}" data-control="${key}">${join(labels.map((label, i) => `<option value="${values[i]}" ${values[i] === value ? 'selected' : ''} ${disabled.includes(i) ? 'disabled' : ''}>${label}</option>`))}</select></label>`;
// Reserve separate horizontal spans for the two times so a long attack
// never crosses a short decay. Both the curve and drag use the same scale.
export const times = {
  attack: { name: 'Attack', min: 0, max: 70, start: 5, span: 28 },
  decay: { name: 'Decay', min: 20, max: 800, start: 38, span: 57 },
};
function envelopePanel(d) {
  const values = [],
    handles = [];
  for (const [k, { name, min, max }] of Object.entries(times)) {
    const high = d[k + 'High'];
    const range = (name, value, top) =>
      `<input type="range" min="${min}" max="${max}" value="${value}" aria-label="${name}" data-time="${k}" data-top="${top}">`;
    values.push(`<div class="time ${k}">
      <button data-dual="${k}" aria-pressed="${high != null}" title="Toggle per-hit range for ${name}">${name} <span>${high == null ? '○' : '○○'}</span></button>
      <div class="timeTrack">${range(name, d[k], false)}${high == null ? '' : range(name + ' maximum', high, true)}</div>
      <label><input type="number" inputmode="numeric" min="${min}" max="${max}" value="${d[k]}" aria-label="${name} in milliseconds" data-control="sound.${k}"><span class="high"></span> ms</label></div>`);
    handles.push(
      `<div class="handle ${k}" role="slider" tabindex="0" data-handle="${k}" aria-label="${name}" aria-valuemin="${min}" aria-valuemax="${max}" title="Drag to change ${name.toLowerCase()}"></div>`,
    );
  }
  return `<div class="envPanel" role="group" aria-label="Amplitude envelope">

    <div id="envelope"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <path stroke="#ad9d85" stroke-dasharray="3 5"/>
      <path stroke="none" fill="#c9954e" opacity=".19"/>
      <path stroke="#302a22" stroke-width="2"/>
    </svg>${join(handles)}</div><div class="envTimes">${join(values)}</div></div>`;
}
export function updateEnvelope(root, d) {
  function position(k) {
    const { min, max, start, span } = times[k];
    const x = start + (span * (d[k] - min)) / (max - min);
    const row = root.parentElement.querySelector('.time.' + k);
    const high = d[k + 'High'];
    const [lo, hi] = row.querySelectorAll('input[type=range]');
    lo.value = d[k];
    if (hi) hi.value = high;
    row.querySelector('.high').textContent = high == null ? '' : '–' + high;
    row.querySelector('.timeTrack').style.setProperty('--lo', (100 * (d[k] - min)) / (max - min) + '%');
    row
      .querySelector('.timeTrack')
      .style.setProperty('--hi', (100 * ((high ?? d[k]) - min)) / (max - min) + '%');
    const handle = root.querySelector('[data-handle="' + k + '"]');
    handle.style.left = x + '%';
    handle.setAttribute('aria-valuenow', d[k]);
    handle.setAttribute('aria-valuetext', d[k] + ' ms');
    return x;
  }
  const x = position('attack'),
    end = position('decay');
  const line = `M1 90 Q${x * 0.85} 88 ${x} 10 C${x + (end - x) * 0.12} 10 ${x + (end - x) * 0.22} 90 ${end} 90`;
  const [guides, fill, curve] = root.querySelector('svg').children;
  guides.setAttribute('d', `M1 90H99 M${x} 10V90 M${end} 10V90`);
  fill.setAttribute('d', line + 'Z');
  curve.setAttribute('d', line + 'H99');
}
export function soundPanel(s, id) {
  const voice = s.parts[id].voice,
    shared = s.parts.flatMap((p, i) => (i !== id && p.voice === voice ? [num(i + 1)] : [])),
    d = s.sounds[voice],
    a = presets[voice];
  const rail = (k, name, min, max, unit) => slider('sound.' + k, name, d[k], min, max, unit);
  return `<div class="heading soundhead">
 <select aria-label="Drum for Seq ${num(id + 1)}" data-control="part.voice">${join(voices.map((n, i) => `<option value="${i}" ${i === voice ? 'selected' : ''}>${n}</option>`))}</select>
 <button id="audition" title="Audition ${voices[voice]}">▷ Hit</button><button id="done">Done</button></div>
 ${shared.length ? '<div class="shared">Also used by Seq ' + shared.join(', ') + '</div>' : ''}
 <div class="pair">${select('sound.a', 'A', a, d.a, list(4))}${select('sound.b', 'B', a, d.b, list(4))}</div>
 <div class="morph">${rail('morph', 'Morph')}<div id="liveMix"></div></div>
 ${envelopePanel(d)}
 <hr>${rail('tune', 'Tune', -24, 24, ' st')}${rail('filter', 'Filter')}${rail('drive', 'Drive')}
 <hr>${rail('distance', 'Distance')}${rail('send', 'Echo')}
 `;
}
export function field(s, id, scope, group, overview) {
  const p = s.parts[id],
    q = p.flux;
  const flux = p.mode === 'Flux';
  const param = (k, name) => slider('part.' + k, name, p[k]);
  const points = s.parts.map((a, i) => {
    if (a.mode !== 'Flux' && i !== id) return '';
    const name = label(s, i) + ' · ' + a.mode;
    return `<button class="dot" data-dot="${i}" aria-label="${name}" title="${name}" aria-pressed="${i === id}" data-linked="${flux && (scope === 'All' || (scope === 'Group' && group.includes(i)))}"><span>${num(i + 1)}</span></button>`;
  });
  const axisLabel = (k, name) =>
    flux
      ? `<button data-menu="axes" class="axis${k}" title="Adjust both axes">${name} <span data-axis="${k}">${p[k]}%</span></button>`
      : `<span class="axis${k}">${name}</span>`;
  const pad = `<div id="field" data-scope-mode="${scope}" tabindex="${flux ? 0 : -1}" aria-label="Fracture and mutation">
    ${axisLabel('y', 'Mutation ↑')}${axisLabel('x', 'Fracture →')}${join(points)}</div>`;
  if (!flux)
    return `<div class="fieldbox big dormant">
    <div class="mapcol">${pad}</div>
    <div class="standby"><strong>${label(s, id)} · Steps</strong><button data-enable-flux>Switch to Flux</button></div></div>`;
  return `<div class="fieldbox ${overview ? 'big' : ''}">
 <div class="mapcol"><div class="tabs scope">${tabs('scope', ['Selected', 'All', 'Group'], scope)}</div>${pad}</div>
 <div class="macros">
 <div class="line fieldActions"><button data-menu="presets" aria-haspopup="dialog" aria-expanded="false">Presets ▾</button><button id="roll">Reroll</button></div>
 <div class="grid2">${param('density', 'Density')}${param('tone', 'Timbre')}${param('burst', 'Bursts')}${param('complexity', 'Complexity')}</div>
 <div class="line options">${btn('menu', 'rhythm', 'Euclid ' + q.hits + '/' + q.length)}${btn('menu', 'motion', 'Motion')}${btn('menu', 'link', p.link === 'Free' ? 'Relation ＋' : p.link + ' · ' + num(p.source + 1))}</div>
 </div></div>`;
}
export function updateDots(s, bar) {
  const points = [];
  document.querySelectorAll('[data-dot]').forEach((b) => {
    const field = b.parentElement;
    const active = b.getAttribute('aria-pressed') === 'true';
    if (!active && field.dataset.scopeMode === 'Selected' && !field.closest('.big')) return;
    const p = s.parts[b.dataset.dot];
    const x = 7 + (p.mode === 'Flux' ? axis(p, 'x', bar) : p.x) * 0.86,
      y = 80 - (p.mode === 'Flux' ? axis(p, 'y', bar) : p.y) * 0.6;
    b.style.left = x + '%';
    b.style.top = y + '%';
    if (active) {
      field.style.setProperty('--x', x + '%');
      field.style.setProperty('--y', y + '%');
    }
    points.push({ x, y, b });
  });
  for (const a of points) {
    const same = points.filter((o) => Math.abs(o.x - a.x) < 3 && Math.abs(o.y - a.y) < 4);
    a.b.style.marginLeft =
      same.length > 1
        ? (same.indexOf(a) - (a.x < 22 ? 0 : a.x > 78 ? same.length - 1 : (same.length - 1) * 0.5)) * 24 +
          'px'
        : '';
  }
}
export function tint(n) {
  return 'rgb(' + [191 - 0.8 * n, 108 - 0.32 * n, 31 + 1.23 * n].map(Math.round).join(',') + ')';
}
export function stem(a, small = false, skip = false, display = 'Velocity', probability = 100) {
  const v = a.map((h, n) => {
    const x = clamp(5 + h.t * 35 + h.nudge * 0.13 + (a.length === 1 ? 17 : 0), 42, 2),
      y = display === 'Pitch' ? clamp(34 - h.pitch, 57, 9) : 63 - 9 - h.v * 0.44;
    const bend = clamp(h.glide * 0.85, 10, -10);
    const size = ((small ? 4.7 : 5.8) * (0.65 + (0.4 * h.v) / 100)) / Math.max(1, Math.sqrt(a.length) * 0.65);
    return `<g opacity="${1 - h.distance * 0.0068}">
 <path d="M${x} 64q${-bend} -16 ${bend} ${y - 64}" stroke="#3b382e" stroke-width="${a.length > 4 ? 0.85 : 1.55}"/>
 ${h.v > 49 && a.length === 1 ? `<path d="M${x} 58q-7 -4-8 -17 7 8 8 17m0-7q1-8 7-13l-7 16Z" fill="#403a2e"/>` : ''}
 ${!small && probability < 99.99 && n === 0 ? '<circle cx="' + (x + bend) + '" cy="' + y + '" r="9" stroke="#647248" stroke-width="1.6" stroke-dasharray="' + probability * 0.565 + ' 57" />' : ''}
 <ellipse cx="${x + bend}" cy="${y}" rx="${size * 0.8}" ry="${size * 1.32}" transform="rotate(${n % 2 ? -26 : 28} ${x + bend} ${y})" fill="${tint(h.morph)}"/></g>`;
  });
  return `<svg viewBox="0 0 44 70" preserveAspectRatio="none">${join(v)}${skip ? '<circle cx="22" cy="33" r="5" stroke="#a79985"/>' : ''}</svg>`;
}
export const ms = (p, i) =>
  `<div class="ms">${btn('mute', i, 'M', p.mute, 'Mute part ' + (i + 1))}${btn('solo', i, 'S', p.solo, 'Solo part ' + (i + 1))}</div>`;
export function tools(s, id, armed, overview, compact) {
  const p = s.parts[id],
    q = current(p),
    flux = p.mode === 'Flux';
  const locked = armed?.id === id;
  return `<div class="line toolrow">
 <div class="tabs">${tabs('mode', ['Steps', 'Flux'], p.mode)}</div>
 ${q.take || p.freeze || locked ? '<span>' + { 8: '1/8', 12: '1/8T', 16: '1/16', 32: '1/32' }[q.rate] + '</span>' : select('seq.rate', '', ['1/8', '1/8T', '1/16', '1/32'], q.rate, [8, 12, 16, 32])}
 ${btn('menu', 'mix', 'Level ' + p.level)}${overview ? '' : ms(p, id)}
 ${
   flux
     ? `${overview ? '' : btn('collapse', 'map', compact ? 'Field ▸' : 'Field ▾', !compact)}<div class="line print">
 <button id="freeze" aria-pressed="${!!p.freeze}" ${locked ? 'disabled' : ''}>${p.freeze ? 'Release' : 'Freeze'}</button>
 ${p.freeze || locked ? '<span>' + p.bars + ' bar' + (p.bars > 1 ? 's' : '') + '</span>' : select('part.bars', '', ['1 bar', '2 bars', '4 bars', '8 bars'], p.bars, [1, 2, 4, 8])}
 <button id="print" ${armed && !locked ? 'disabled' : ''}>${locked ? 'Cancel' : 'Print'}</button></div>`
     : `<div class="line variations">${join(list(4).map((n) => btn('slot', n, 'ABCD'[n] + (!p.slots[n] ? '·' : ''), p.slot === n)))}${q.take ? '<button data-menu="take">' + q.take.length / q.rate + ' bar' + (q.take.length === q.rate ? '' : 's') + ' ↗</button>' : btn('menu', 'rhythm', 'Euclid ' + q.hits + '/' + q.length)}</div>`
 }
 </div>`;
}
export function valueText(k, v) {
  if (k === 'trig') return conditions[Math.round(v)] || 'Always';
  return (k === 'nudge' && v > 0 ? '+' : '') + +v.toFixed(1) + defs[k][4];
}
export function cellArt(k, v, detail, pinned, generated) {
  const [, min, max, , , c] = defs[k],
    r = clamp((v - min) / (max - min)),
    h = 4 + Math.round(r * 92);
  const color = k === 'morph' ? tint(v) : c;
  const text = k === 'trig' ? (v ? conditions[v] : '') : k === 'ratchet' ? (v > 1 ? '×' + v : '') : '';
  const bipolar = k === 'pitch' || k === 'nudge';
  const signed = bipolar
    ? 'height:' +
      Math.max(6, Math.abs(r - 0.5) * 95) +
      '%;bottom:' +
      (r > 0.5 ? 50 : Math.min(47, 50 - (0.5 - r) * 95)) +
      '%;'
    : '';
  return `<i class="${k === 'trig' || k === 'ratchet' ? 'txt' : ''}" style="${signed}--h:${h}%;--inkcell:${color};--o:${generated && !pinned ? 0.65 : 1}">${text}</i>${pinned ? '<small></small>' : ''}${detail ? '<u>↗</u>' : ''}`;
}
export function laneInfo(q, row, j, k) {
  const l = q.lanes[k],
    a = row.meta[j].idx[k],
    v = row.meta[j].values[k];
  return { l, a, v, pin: l.pins[a] != null, detail: l.detail[a] };
}
export function menuBody(s, id, type, info) {
  const p = s.parts[id],
    q = current(p),
    seq = (k, t, min, max) => slider('seq.' + k, t, q[k], min, max, '');
  switch (type) {
    case 'presets':
      return (
        '<div class="presetList">' +
        join(
          paths.map(([name, x, y, density, tone], i) =>
            btn(
              'preset',
              i,
              name,
              info.targets.every((j) => {
                const a = s.parts[j];
                return a.x === x && a.y === y && a.density === density && a.tone === tone;
              }),
            ),
          ),
        ) +
        '</div>'
      );
    case 'axes':
      return slider('part.x', 'Fracture', p.x) + slider('part.y', 'Mutation', p.y);
    case 'mix':
      return slider('part.level', 'Level', p.level) + slider('part.pan', 'Pan', p.pan, -100, 100, '');
    case 'rhythm':
      return (
        seq('hits', 'Pulses', 0, q.length) +
        seq('length', 'Length', 2, 32) +
        seq('rot', 'Rotate', 0, q.length - 1) +
        (q.trigger === 'Blend' ? slider('seq.triggerDepth', 'Flux depth', q.triggerDepth) : '')
      );
    case 'link':
      return (
        select('part.link', 'Relation', links, p.link) +
        select(
          'part.source',
          'Source',
          s.parts.map((_, i) => label(s, i)),
          p.source,
          list(6),
          list(6).filter((i) => connected(s, id, i)),
        ) +
        slider('part.strength', 'Strength', p.strength) +
        select('part.memory', 'Memory', ['1 bar', '2 bars', '4 bars', '8 bars'], p.memory, [1, 2, 4, 8])
      );
    case 'motion':
      return ['x', 'y']
        .map((k) => {
          const m = p.motion[k];
          return (
            '<div class="motion">' +
            select(
              k + '.type',
              k === 'x' ? 'Fracture' : 'Mutation',
              ['Manual', 'LFO', 'Walk', 'Random', 'MIDI'],
              m.type,
            ) +
            (m.type === 'Manual'
              ? ''
              : m.type === 'MIDI'
                ? slider(k + '.cc', 'CC', m.cc, 0, 127, '')
                : slider(k + '.depth', 'Range', m.depth) +
                  select(k + '.period', 'Bars', [2, 4, 8, 16, 32], m.period)) +
            '</div>'
          );
        })
        .join('');
    case 'lane': {
      const l = q.lanes[info.k];
      return (
        (p.mode === 'Flux'
          ? '<div class="line owners">' + tabs('owner', ['Manual', 'Blend', 'Flux'], l.mode) + '</div>'
          : '') +
        slider('lane.length', 'Length', l.length, 1, Math.max(32, q.length), '') +
        select('lane.direction', 'Direction', ['Forward', 'Reverse', 'Bounce'], l.direction) +
        select('lane.advance', 'Advance', ['Steps', 'Hits'], l.advance) +
        (l.mode === 'Blend' ? slider('lane.depth', 'Blend depth', l.depth) : '') +
        '<div class="line">' +
        btn('clear', 'pins', 'Clear pins') +
        btn('clear', 'values', 'Reset lane') +
        '</div>'
      );
    }
    case 'take':
      return '<div class="line">' + btn('clear', 'take', 'Clear printed variation') + '</div>';
    case 'replace':
      return (
        '<div class="line">' + join(list(4).map((n) => btn('replace', n, 'Replace ' + 'ABCD'[n]))) + '</div>'
      );
  }
}
