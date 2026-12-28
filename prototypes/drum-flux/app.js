import {
  voices,
  colors,
  paths,
  list,
  clamp,
  steps,
  initial,
  audible,
  current,
  keys,
  defs,
  mod,
  makeLane,
  printTake,
  connected,
  pageOf,
} from './rhythm.js';
import {
  num,
  label,
  btn,
  tabs,
  slider,
  soundPanel,
  updateEnvelope,
  times,
  field,
  updateDots,
  ms,
  tools,
  stem,
  cellArt,
  laneInfo,
  menuBody,
  valueText,
  tint,
} from './controls.js';
import { detailBody } from './details.js';
import { performanceClock } from './performance.js';
import { audio, wav } from './sound.js';
const $ = (id) => document.getElementById(id);
const all = (q) => [...document.querySelectorAll(q)];
const join = (a) => a.join('');
let s = initial(),
  id = 2,
  view = 'Part',
  mix = 'All',
  scope = 'Selected',
  group = [2, 3],
  division = 0,
  running = false,
  bar = 0,
  col = -1,
  offset = 0;
let past = [],
  drag,
  pop,
  shown,
  toast,
  frame = 0,
  midi,
  compact = false,
  phrase = 'Velocity',
  lit = [];
const P = () => s.parts[id],
  Q = () => current(P()),
  isFlux = () => P().mode === 'Flux';
const mobile = matchMedia('(max-width:660px)');
const width = () => (mobile.matches ? 8 : 16);
const clock = performanceClock(
  () => s,
  (t, start) => {
    remember();
    const p = s.parts[t.id];
    printTake(p, t.cells, start, t.slot, s);
    if (t.id === id) {
      offset = 0;
      refresh();
    } else {
      clock.invalidate();
      parts();
      if (!$('generator').hidden)
        $('generator')
          .querySelector('[data-dot="' + t.id + '"]')
          ?.remove();
    }
    tell('Part ' + num(t.id + 1) + ' · ' + t.cells.length + ' steps → ' + 'ABCD'[t.slot]);
  },
);
const engine = audio(
  (b, j) => ({ s, mix, rows: clock.render(b, j), division }),
  (n, rows) => {
    bar = n >> 4;
    col = n % 16;
    if (col === 0) draw(rows);
    position(rows);
  },
);
function tell(t) {
  clearTimeout(toast);
  $('status').hidden = false;
  $('status').textContent = t;
  toast = setTimeout(() => ($('status').hidden = true), 2500);
}
// Commit on gesture boundaries, never per audio tick or pointer move.
let host,
  dirty = false,
  pendingSave;
function publish() {
  if (!host || !dirty || drag) return;
  dirty = false;
  host.postMessage(JSON.stringify({ version: 1, program: s }));
}
function queueSave() {
  if (!host) return;
  dirty = true;
  clearTimeout(pendingSave);
  pendingSave = setTimeout(publish, 0);
}
function restore(value) {
  try {
    let program = initial();
    if (value) {
      const data = JSON.parse(value, (k, v) => {
        if (
          ['__proto__', 'constructor', 'prototype'].includes(k) ||
          (typeof v === 'string' && !/^[a-zA-Z0-9 .:+_-]{0,64}$/.test(v)) ||
          (typeof v === 'number' && !Number.isFinite(v))
        )
          throw Error();
        return v;
      });
      if (data.version !== 1) throw Error();
      program = data.program;
      if (
        program.parts.length !== 6 ||
        program.sounds.length !== 7 ||
        !(program.bpm >= 50 && program.bpm <= 235)
      )
        throw Error();
      for (const p of program.parts) {
        if (!voices[p.voice] || !['Steps', 'Flux'].includes(p.mode) || !program.parts[p.source])
          throw Error();
        for (const q of [p.flux, ...p.slots.filter(Boolean)]) {
          if (![8, 12, 16, 32].includes(q.rate) || !(q.length > 0 && q.length <= 256)) throw Error();
          for (const k of keys) if (!(q.lanes[k].length > 0 && q.lanes[k].length <= 256)) throw Error();
        }
      }
    }
    dirty = false;
    if (running) play(false);
    const previous = s;
    s = program;
    clock.reset();
    try {
      refresh();
    } catch (error) {
      s = previous;
      refresh();
      throw error;
    }
    past = [];
    $('undo').disabled = true;
  } catch {
    tell('Unable to load Flux program');
  }
}
if (window.parent !== window) {
  window.addEventListener('message', function init(event) {
    if (event.source !== window.parent || event.data?.type !== 'flux:init' || !event.ports[0]) return;
    window.removeEventListener('message', init);
    host = event.ports[0];
    host.onmessage = (e) => restore(e.data);
    restore(event.data.value);
  });
  document.addEventListener('change', queueSave);
  document.addEventListener('input', (e) => {
    if (e.target.type === 'range' && e.target.id !== 'vol') queueSave();
  });
  document.addEventListener('pointerup', () => queueMicrotask(publish));
  document.addEventListener('keyup', () => queueMicrotask(publish));
}
function remember() {
  queueSave();
  // Takes are immutable. Keep references to avoid copying hundreds of attacks per slider gesture.
  const frozen = [];
  const data = JSON.stringify(s, (key, value) => {
    if (value && (key === 'take' || key === 'freeze')) return { ref: frozen.push(value) - 1 };
    return value;
  });
  past.push({ data, frozen, id });
  if (past.length > 40) past.shift();
  $('undo').disabled = false;
}
function undo() {
  if (!past.length) return;
  queueSave();
  const prev = past.pop();
  s = JSON.parse(prev.data, (_, v) => (v && typeof v === 'object' && 'ref' in v ? prev.frozen[v.ref] : v));
  id = prev.id;
  clock.cancel();
  refresh();
}
function update() {
  clock.invalidate();
  if (!frame)
    frame = requestAnimationFrame(() => {
      frame = 0;
      draw();
    });
}
function playIcon() {
  $('play').setAttribute('aria-label', running ? 'Stop' : 'Play');
  $('play').innerHTML =
    '<svg viewBox="0 0 24 24"><path stroke="none" fill="currentColor" d="' +
    (running ? 'M4 4H20V20H4Z' : 'M5 2L22 12 5 22Z') +
    '"/></svg>';
}
async function play(on) {
  running = on;
  playIcon();
  if (!on) {
    for (const p of s.parts) {
      for (const q of p.slots) if (q) q.start = 0;
      if (p.freeze) p.freeze = { ...p.freeze, start: 0 };
    }
    repeat(0);
    engine.stop();
    clock.reset();
    bar = 0;
    col = -1;
    refresh();
    return;
  }
  try {
    await engine.start();
  } catch (e) {
    play(false);
    tell('Audio unavailable. Open in Safari or Chrome.');
    console.error(e);
  }
}
function visibleRange() {
  const count = Math.min(Q().rate, width());
  offset = clamp(offset, Q().rate - count);
  return list(count).map((j) => j + offset);
}
function position(rows) {
  $('bar').textContent = num(bar + 1) + '.' + (1 + (Math.max(0, col) >> 2));
  const target = $('playhead'),
    active = Math.floor((col * Q().rate) / 16);
  for (const node of lit) node.classList.remove('now');
  lit = [];
  if (view === 'Part' && active >= offset && active < offset + width()) {
    const mark = document.querySelectorAll('#lanes [data-j="' + active + '"]');
    for (const node of mark) {
      node.classList.add('now');
      lit.push(node);
    }
  }
  if (
    view === 'Part' &&
    col >= 0 &&
    Q().rate > width() &&
    running &&
    !drag &&
    !pop &&
    (active < offset || active >= offset + width()) &&
    rows
  ) {
    offset = Math.min(Q().rate - width(), Math.floor(active / width()) * width());
    draw(rows);
  }
  if (target) {
    target.hidden = col < 0 || active < offset || active >= offset + width();
    target.style.setProperty('--pos', active - offset);
  }
  if ($('ovhead')) {
    $('ovhead').hidden = col < 0;
    $('ovhead').style.setProperty('--pos', col);
  }
  if (rows && col >= 0 && audible(s, id, mix)) {
    const row = rows[id];
    let event;
    for (let j = Math.ceil((col * row.length) / 16); j < Math.ceil(((col + 1) * row.length) / 16); j++)
      if (row[j].length) event = row[j].at(-1);
    if (event) {
      $('liveMix').style.setProperty('--pos', event.morph + '%');
      $('liveMix').style.color = tint(event.morph);
    }
  }
  const rec = clock.armed;
  if (rec && $('print'))
    $('print').style.setProperty('--progress', (100 * rec.cells.length) / rec.size + '%');
}
function parts() {
  const overview = view === 'Overview';
  $('seqTitle').textContent = overview ? 'Overview' : 'Seq';
  $('parts').hidden = overview;
  $('parts').innerHTML = overview
    ? ''
    : join(
        s.parts.map((p, i) => {
          const state = clock.armed?.id === i ? 'Printing' : p.freeze ? 'Frozen' : p.mode;
          const title = label(s, i) + ' · ' + state + (p.mute ? ' · Muted' : p.solo ? ' · Solo' : '');
          return `<button data-pick="${i}" data-off="${!audible(s, i, mix)}" data-state="${state}" aria-label="Seq ${title}" title="${title}" aria-pressed="${i === id}">${num(i + 1)}</button>`;
        }),
      );
  $('view').textContent = $('view').dataset.view = overview ? 'Part' : 'Overview';
  $('tools').innerHTML = tools(s, id, clock.armed, overview, compact);
  const voice = $('sound').querySelector('[data-control="part.voice"]');
  voice.disabled = clock.armed?.id === id;
  voice.title = voice.disabled ? 'Finish printing to change drum' : 'Assign drum to Seq ' + num(id + 1);
}
function refresh(invalidate = true) {
  closePopup();
  if (invalidate) clock.invalidate();
  $('bpm').value = s.bpm;
  $('undo').disabled = !past.length;
  document.querySelector('article').style.setProperty('--c', colors[P().voice]);
  $('sound').innerHTML = soundPanel(s, id);
  updateEnvelope($('envelope'), s.sounds[P().voice]);
  $('liveMix').style.setProperty('--pos', s.sounds[P().voice].morph + '%');
  $('mobileSound').textContent = voices[P().voice] + ' ▸';
  parts();
  const overview = view === 'Overview';
  $('generator').innerHTML = overview || isFlux() ? field(s, id, scope, group, overview) : '';
  $('generator').hidden = !overview && (!isFlux() || compact);

  $('freezeAll').hidden = !overview || !s.parts.some((p) => p.mode === 'Flux');
  $('freezeAll').textContent = s.parts.some((p) => p.mode === 'Flux' && !p.freeze)
    ? 'Freeze all'
    : 'Release all';
  $('mix').innerHTML = '<span>Listen</span>' + tabs('mix', ['All', 'Steps', 'Flux'], mix);
  $('swing').innerHTML = slider('swing', 'Swing', s.swing, 0, 65);
  draw();
}
// Keep the row controls mounted as the live score changes, including keyboard focus.
function drawOverview(rows) {
  const score = $('score');
  const layout = s.parts.map((p, i) => [p.voice, p.mode, rows[i].length].join(':')).join('/');
  if (score.firstElementChild?.dataset.layout !== layout) {
    score.innerHTML =
      '<div class="overview" data-layout="' +
      layout +
      '">' +
      join(
        s.parts.map((p, i) => {
          const cells = rows[i].map(
            (_, j) =>
              `<button data-oi="${i}" data-oj="${j}" aria-label="${label(s, i)} step ${j + 1}"></button>`,
          );
          return `<div class="orow" style="--c:${colors[p.voice]}">${btn('pick', i, label(s, i), i === id)}${ms(p, i)}<div class="overviewGrid">${join(cells)}</div></div>`;
        }),
      ) +
      '<div id="ovhead"></div></div>';
  }
  const lines = score.firstElementChild.children;
  rows.forEach((r, i) => {
    const line = lines[i],
      p = s.parts[i],
      [pickButton, mixButtons, grid] = line.children;
    line.dataset.off = !audible(s, i, mix);
    if (pickButton.getAttribute('aria-pressed') !== String(i === id) || !pickButton.title) {
      pickButton.setAttribute('aria-pressed', i === id);
      pickButton.title = (i === id ? 'Open part ' : 'Select ') + label(s, i) + ' · ' + p.mode;
    }
    mixButtons.children[0].setAttribute('aria-pressed', p.mute);
    mixButtons.children[1].setAttribute('aria-pressed', p.solo);
    r.forEach((a, j) => {
      const cell = grid.children[j];
      const html =
        p.mode === 'Flux'
          ? stem(a, true, r.meta[j].candidate && !a.length)
          : '<i class="pad ' + (a.length ? 'on' : '') + '"></i>';
      if (cell.rendered !== html) {
        cell.innerHTML = html;
        cell.rendered = html;
      }
    });
  });
}
function draw(rows = clock.project(bar)) {
  shown = rows;
  const p = P(),
    q = Q(),
    row = rows[id];
  if (!$('generator').hidden) updateDots(s, bar);
  if (view === 'Overview') {
    if ($('lanes').firstChild) $('lanes').replaceChildren();
    drawOverview(rows);
    position();
    return;
  }
  const cells = visibleRange(),
    n = cells.length;
  const page = q.take ? pageOf(q, bar) : 0;
  const pager =
    q.rate > width()
      ? btn('page', 'back', '‹') + num(offset + 1) + '–' + num(offset + n) + btn('page', 'next', '›')
      : '';
  const loop = q.take
    ? (running ? '' : btn('bar', 'back', '‹')) +
      (page + 1) +
      ' / ' +
      q.take.length / q.rate +
      (running ? '' : btn('bar', 'next', '›'))
    : '';
  $('score').innerHTML =
    `<div class="phrase" style="--count:${n}"><div class="phlabel"><strong>Phrase</strong>${btn('phrase', 'switch', phrase + ' ⇅', null, 'Switch height between velocity and pitch')}<span>${pager}</span><span>${loop}</span></div>
 <div class="music">${join(cells.map((j) => `<button class="bud" data-bud="${j}" aria-label="Step ${j + 1} attacks"><span>${j + 1}</span>${stem(row[j], false, row.meta[j].candidate && !row[j].length, phrase, row.meta[j].values.probability)}</button>`))}<div id="playhead"></div></div>
 <div class="line trg">${btn('menu', q.take ? 'take' : 'rhythm', 'Trigger')}${isFlux() ? btn('trigger-owner', 'change', q.trigger) : '<small>' + (q.take ? q.take.length : q.hits + '/' + q.length) + '</small>'}</div>
 <div class="music pads">${join(
   cells.map((j) => {
     const m = row.meta[j];
     return `<button aria-label="Trigger ${j + 1}" aria-pressed="${!!m.candidate}" data-trig="${j}" class="${q.locks[m.at] ? 'locked' : ''}"><i class="pad ${m.candidate ? 'on' : ''}"></i>${row[j].length > 1 ? '<b>×' + row[j].length + '</b>' : q.locks[m.at] === -1 ? '<b>–</b>' : ''}</button>`;
   }),
 )}</div></div>`;
  // Keep the 8×16 lane controls mounted while playing or dragging.
  const layout = [id, q.rate, offset, n, p.mode, isFlux() ? 0 : p.slot].join('/');
  if ($('lanes').dataset.layout !== layout || !$('lanes').firstChild) {
    $('lanes').dataset.layout = layout;
    $('lanes').innerHTML = join(
      keys.map((k) => {
        const l = q.lanes[k],
          def = defs[k];
        return `<div class="lane" style="--color:${def[5]};--count:${n}">
 <div class="line laneName"><button data-lane="${k}" title="Source, length, direction and advance">
 ${def[0]} <small class="${l.length === q.rate ? 'standard' : ''}">${l.length}</small>${isFlux() ? '<span class="source">' + (l.mode === 'Flux' ? '' : l.mode) + '</span>' : ''}</button></div>
 <div class="music values">${join(
   cells.map((j) => {
     const { v, pin, detail, a } = laneInfo(q, row, j, k);
     const title = def[0] + ' ' + (a + 1) + ' · ' + valueText(k, v);
     return `<button data-lane-key="${k}" data-j="${j}" data-at="${a}" aria-label="${title}" title="${title}" class="${!row[j].length && isFlux() ? 'ghost' : ''}">${cellArt(k, v, detail, pin, l.mode === 'Flux')}</button>`;
   }),
 )}</div></div>`;
      }),
    );
  } else {
    const lanes = $('lanes').children;
    keys.forEach((k, i) => {
      const l = q.lanes[k],
        buttons = lanes[i].lastElementChild.children;
      const lengthLabel = lanes[i].querySelector('small');
      if (+lengthLabel.textContent !== l.length) {
        lengthLabel.textContent = l.length;
        lengthLabel.classList.toggle('standard', l.length === q.rate);
      }
      const owner = lanes[i].querySelector('.source');
      const source = l.mode === 'Flux' ? '' : l.mode;
      if (owner && owner.textContent !== source) owner.textContent = source;
      cells.forEach((j, index) => {
        const { v, pin, detail, a } = laneInfo(q, row, j, k),
          b = buttons[index],
          ghost = !row[j].length && isFlux();
        const sig = [+v.toFixed(2), pin, !!detail, a, l.mode, ghost].join('/');
        if (b.dataset.sig === sig) return;
        b.dataset.sig = sig;
        b.dataset.at = a;
        b.title = defs[k][0] + ' ' + (a + 1) + ' · ' + valueText(k, v);
        b.setAttribute('aria-label', b.title);
        b.classList.toggle('ghost', ghost);
        b.innerHTML = cellArt(k, v, detail, pin, l.mode === 'Flux');
      });
    });
  }
  position();
}
function pick(i) {
  if (id === i) return;
  id = i;
  offset = 0;
  refresh(false);
}
function targets() {
  if (scope === 'Selected') return [id];
  return list(6).filter(
    (i) => s.parts[i].mode === 'Flux' && (scope === 'All' || group.includes(i) || i === id),
  );
}
function release(i) {
  if (s.parts[i].freeze) {
    s.parts[i].freeze = null;
    parts();
  }
}
function switchMode(m) {
  if (P().mode === m || clock.armed?.id === id) return;
  remember();
  P().mode = m;
  P().freeze = null;
  if (isFlux() && connected(s, id, P().source)) P().link = 'Free';
  offset = 0;
  refresh();
}
function print(slot) {
  if (clock.armed) {
    clock.cancel();
    refresh();
    return;
  }
  if (slot === undefined) slot = P().slots.indexOf(null);
  if (slot < 0) {
    popup('replace', $('print'));
    return;
  }
  clock.arm(id, slot, bar);
  if (clock.armed) {
    parts();
    if (!running) play(true);
  }
}
// Mount the pads once so changing parts never interrupts a held cut.
const cutKeys = 'qwer';
$('cuts').innerHTML =
  '<span>Hold to cut</span>' +
  join(
    [16, 32, 64, 128].map((n, i) => {
      const key = cutKeys[i].toUpperCase();
      return btn('repeat', n, '<kbd>' + key + '</kbd>1/' + n, false, 'Hold ' + key + ' to repeat 1/' + n);
    }),
  );
function setPerformance(open) {
  $('cuts').hidden = !open;
  $('performance').setAttribute('aria-expanded', open);
  if (open) $('cuts').scrollIntoView({ block: 'nearest' });
}
$('performance').onclick = () => setPerformance($('cuts').hidden);
function repeat(n) {
  if (division === n) return;
  $('cutRate').textContent = n ? '1/' + n : '';
  division = n;
  all('[data-repeat]').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.repeat === n));
}
function closePopup() {
  if (pop?.type === 'presets') {
    const trigger = document.querySelector('[data-menu="presets"]');
    trigger?.setAttribute('aria-expanded', 'false');
    if ($('popup').contains(document.activeElement)) trigger?.focus({ preventScroll: true });
  }
  pop = null;
  $('popup').hidden = true;
}
function popup(type, button, info = {}) {
  const q = Q(),
    r = button?.getBoundingClientRect() ?? pop?.rect;
  if (type === 'presets') {
    info.targets = targets();
    button.setAttribute('aria-expanded', 'true');
  }
  pop = { type, rect: r, ...info };
  const panel = $('popup');
  const titles = {
    presets: 'Flux presets',
    axes: 'XY position',
    link: 'Interaction',
    motion: 'Field motion',
    rhythm: 'Euclidean',
    mix: 'Part mix',
    take: 'Variation ' + 'ABCD'[P().slot],
    replace: 'Choose a destination',
    group: 'Move together',
    lane: info.k ? defs[info.k][0] : '',
    cell: info.k ? defs[info.k][0] + ' · ' + num(info.a + 1) : '',
  };
  let body = type === 'cell' ? detailBody(q, info) : menuBody(s, id, type, info);
  if (type === 'group')
    body =
      '<div class="line">' +
      join(
        s.parts.map((p, i) =>
          p.mode === 'Flux' ? btn('member', i, label(s, i), group.includes(i) || id === i) : '',
        ),
      ) +
      '</div>';
  const scroll = button ? 0 : panel.scrollTop;
  panel.innerHTML = `<div class="heading"><h3 id="popupTitle">${titles[type]}</h3><button id="dismiss" aria-label="Close">×</button></div>${body}`;
  panel.dataset.type = type;
  panel.hidden = false;
  const dock = innerWidth > 900 && ['cell', 'lane', 'motion', 'link', 'rhythm'].includes(type);
  panel.style.left =
    (dock
      ? Math.max(10, $('score').getBoundingClientRect().left - panel.offsetWidth - 24)
      : clamp(r.left, innerWidth - panel.offsetWidth - 12, 10)) + 'px';
  panel.style.top =
    clamp(
      dock
        ? Math.max(72, r.top - panel.offsetHeight * 0.6)
        : r.bottom + 4 + panel.offsetHeight > innerHeight
          ? r.top - 5 - panel.offsetHeight
          : r.bottom + 4,
      innerHeight - panel.offsetHeight - 10,
      10,
    ) + 'px';
  panel.scrollTop = scroll;
  if (type === 'presets')
    (panel.querySelector('[data-preset][aria-pressed=true]') || panel.querySelector('[data-preset]')).focus({
      preventScroll: true,
    });
}
function showCell(k, j, button, open = false) {
  const row = shown[id],
    { a, v } = laneInfo(Q(), row, j, k);
  popup('cell', button, { k, a, step: row.meta[j].at, events: row[j], n: 0, open, value: v });
}
function setCell(l, a, v) {
  if (l.mode === 'Flux') l.pins[a] = v;
  else l.values[a] = v;
}
function editTrig(i, j) {
  release(i);
  const p = s.parts[i],
    q = current(p),
    at = shown[i].meta[j].at;
  if (p.mode === 'Flux' && q.trigger !== 'Manual')
    q.locks[at] = q.locks[at] === 1 ? -1 : q.locks[at] === -1 ? 0 : 1;
  else q.pattern[at] = !q.pattern[at];
}
function regen(q) {
  q.rot = Math.min(q.rot, q.length - 1);
  q.hits = Math.min(q.hits, q.length);
  q.pattern = steps(q.hits, q.rot, q.length);
  for (const key of ['rot', 'hits']) {
    const el = document.querySelector('[data-control="seq.' + key + '"]');
    if (el) {
      el.max = q.length - (key === 'rot' ? 1 : 0);
      el.value = q[key];
      el.nextElementSibling.value = q[key];
    }
  }
}
function syncField() {
  for (const el of all('#generator input, #popup[data-type="axes"]:not([hidden]) input')) {
    const k = el.dataset.control.split('.')[1];
    el.value = P()[k];
    el.nextElementSibling.value = P()[k] + '%';
  }
  for (const el of all('[data-axis]')) el.textContent = P()[el.dataset.axis] + '%';
}
function applyControl(el) {
  const [kind, k] = el.dataset.control.split('.');
  const val = isNaN(+el.value) ? el.value : +el.value;
  const q = Q(),
    p = P(),
    l = pop?.k ? q.lanes[pop.k] : null;
  if (el.type === 'range') el.nextElementSibling.value = val + (el.dataset.unit || '');
  if (kind === 'swing') {
    s.swing = val;
    all('[data-control=swing]').forEach((b) => {
      b.value = val;
      b.nextElementSibling.value = val + '%';
    });
    return;
  }
  if (kind === 'sound') {
    s.sounds[p.voice][k] = val;

    if (k === 'morph') $('liveMix').style.setProperty('--pos', val + '%');
  } else {
    if (!['level', 'pan', 'bars'].includes(k)) release(id);
    if (kind === 'part') {
      if (k === 'voice' && clock.armed?.id === id) {
        el.value = p.voice;
        return;
      }
      if (k === 'link' && val !== 'Free' && connected(s, id, p.source)) {
        const source = list(6).find((i) => !connected(s, id, i));
        if (source == null) {
          el.value = 'Free';
          tell('Other parts depend on this one');
          return;
        }
        p.source = source;
      }
      if (el.closest('#generator') || pop?.type === 'axes') {
        const delta = val - p[k];
        for (const i of targets()) {
          release(i);
          const o = s.parts[i];
          o[k] = clamp(o[k] + delta, 100);
        }
        syncField();
      } else p[k] = val;
      if (k === 'voice') {
        refresh();
        return;
      }
      if (['link', 'source', 'level'].includes(k)) parts();
    } else if (kind === 'seq') {
      q[k] = val;
      if (k === 'rate') {
        offset = 0;
        refresh();
        return;
      }
      if (k !== 'triggerDepth') regen(q);
      parts();
      const euclid = document.querySelector('#generator [data-menu="rhythm"]');
      if (euclid) euclid.textContent = 'Euclid ' + q.hits + '/' + q.length;
    } else if (kind === 'x' || kind === 'y') {
      p.motion[kind][k] = val;
      if (val === 'MIDI') setupMidi();
    } else if (kind === 'lane') l[k] = val;
    else if (kind === 'value') {
      setCell(l, pop.a, val);
      pop.value = val;
    } else if (kind === 'detail') {
      (l.detail[pop.a] ??= {})[k] = val;
    } else if (kind === 'hit') {
      ((q.attacks[pop.step] ??= [])[pop.n] ??= {})[k] = val;
      const marker = document.querySelector('[data-attack="' + pop.n + '"]');
      if (marker && k === 'morph') marker.style.setProperty('--col', tint(val));
      if (marker && k === 'v') marker.style.setProperty('--v', val + '%');
    }
  }
  update();
  if (kind === 'value' && pop?.k === 'ratchet') {
    const row = clock.project(bar)[id];
    const events = row[row.meta.findIndex((m) => m.at === pop.step)];
    if (events) {
      pop.events = events;
      pop.n = 0;
    }
  }
  if (pop && el.tagName === 'SELECT' && el.closest('#popup')) {
    popup(pop.type, null, pop);
    if (pop.type === 'link') $('generator').innerHTML = field(s, id, scope, group, view === 'Overview');
  }
}
async function setupMidi() {
  if (midi) return;
  try {
    midi = await navigator.requestMIDIAccess();
    const bind = () => {
      for (const inp of midi.inputs.values())
        inp.onmidimessage = ({ data }) => {
          if ((data[0] & 240) !== 176) return;
          s.parts.forEach((p) => {
            for (const k of ['x', 'y'])
              if (p.motion[k].type === 'MIDI' && p.motion[k].cc === data[1])
                p[k] = Math.round((data[2] * 100) / 127);
          });
          syncField();
          update();
        };
    };
    bind();
    midi.onstatechange = bind;
  } catch {
    tell('MIDI unavailable in this browser');
  }
}
$('play').onclick = () => play(!running);
$('restart').onclick = () => {
  const was = running;
  play(false);
  if (was) play(true);
};
$('undo').onclick = undo;
$('reset').onclick = () => {
  remember();
  s = initial();
  mix = 'All';
  scope = 'Selected';
  id = 2;
  view = 'Part';
  offset = 0;
  phrase = 'Velocity';
  compact = false;
  setPerformance(false);
  group = [2, 3];
  clock.reset();
  if (running) {
    play(false);
    play(true);
  }
  refresh();
};
$('help').onclick = () => $('manual').showModal();
$('close').onclick = () => $('manual').close();
$('save').onclick = () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(
    new Blob([wav(Array(8).fill(s), mix, $('vol').value / 100)], { type: 'audio/wav' }),
  );
  link.download = 'Kessho-' + mix + '-' + s.bpm + 'bpm.wav';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  tell('Rendered eight bars · ' + mix);
};
function editTime(k) {
  const input = $('sound').querySelector('[data-control="sound.' + k + '"]');
  input.focus({ preventScroll: true });
  input.select();
}
function setTime(k, value, commit) {
  const { min, max } = times[k];
  const d = s.sounds[P().voice];
  const v = Number.isFinite(value) ? clamp(Math.round(value), d[k + 'High'] ?? max, min) : d[k];
  $('sound').querySelector('[data-control="sound.' + k + '"]').value = v;
  if (v === d[k]) {
    updateEnvelope($('envelope'), d);
    return;
  }
  if (commit) remember();
  d[k] = v;
  updateEnvelope($('envelope'), d);
  update();
}
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.control === 'value' && pop?.k === 'ratchet') popup('cell', null, pop);
  if (el.type === 'number' && el.closest('.time')) {
    setTime(el.dataset.control.split('.')[1], el.valueAsNumber, true);
    return;
  }
  if (el.id === 'bpm') {
    remember();
    s.bpm = clamp(Math.round(+el.value), 235, 50);
    el.value = s.bpm;
  }
  if (el.dataset.control && el.tagName === 'SELECT') {
    remember();
    applyControl(el);
  }
});
document.addEventListener('input', (e) => {
  const el = e.target,
    k = el.dataset.time;
  if (k) {
    if (el.dataset.top === 'true') {
      const d = s.sounds[P().voice];
      d[k + 'High'] = Math.max(d[k], +el.value);
      updateEnvelope($('envelope'), d);
      update();
    } else setTime(k, +el.value, false);
    return;
  }
  if (e.target.id === 'vol') engine.volume(e.target.value / 100);
  else if (e.target.dataset.control && e.target.type === 'range') applyControl(e.target);
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset,
    p = P(),
    q = Q();
  if (d.dual) {
    remember();
    const k = d.dual,
      sound = s.sounds[p.voice],
      high = k + 'High';
    if (sound[high] != null) delete sound[high];
    else {
      const { min, max } = times[k];
      const width = Math.round((max - min) / 4);
      sound[high] = Math.min(max, sound[k] + width);
      sound[k] = Math.min(sound[k], max - width);
    }
    refresh();
    return;
  }
  if (d.pick != null) {
    if (view === 'Overview' && id === +d.pick) {
      view = 'Part';
      refresh(false);
    } else pick(+d.pick);
    document.querySelector('[data-pick="' + id + '"]').focus({ preventScroll: true });
    return;
  }
  if (d.view) {
    view = d.view;
    refresh(false);
  }
  if (d.mix) {
    mix = d.mix;
    all('[data-mix]').forEach((el) => el.setAttribute('aria-pressed', el.dataset.mix === mix));
    parts();
    if (view === 'Overview') draw();
  }
  if (d.dot != null && !e.detail) {
    pick(+d.dot);
    document.querySelector('[data-dot][aria-pressed="true"]')?.focus({ preventScroll: true });
  }
  if (b.hasAttribute('data-enable-flux')) switchMode('Flux');
  if (d.mode) switchMode(d.mode);
  if (d.phrase) {
    phrase = phrase === 'Velocity' ? 'Pitch' : 'Velocity';
    draw();
  }
  if (d.collapse) {
    compact = !compact;
    $('generator').hidden = compact;
    if (!compact) updateDots(s, bar);
    parts();
  }
  if (d.menu) {
    if (d.menu === 'presets' && pop?.type === 'presets') closePopup();
    else popup(d.menu, b);
  }
  if (b.id === 'audition') engine.audition(s.sounds[p.voice]);
  if (b.id === 'mobileSound') document.body.classList.add('soundOpen');
  if (b.id === 'done') document.body.classList.remove('soundOpen');
  if (d.slot != null) {
    const slot = +d.slot;
    if (slot === p.slot) return;
    remember();
    if (!p.slots[slot]) p.slots[slot] = JSON.parse(JSON.stringify(q));
    p.slot = slot;
    offset = 0;
    refresh();
  }
  if (d.page) {
    offset =
      d.page === 'back'
        ? offset === 0
          ? Math.max(0, q.rate - width())
          : Math.max(0, offset - width())
        : offset + width() >= q.rate
          ? 0
          : offset + width();
    draw();
  }
  if (d.bar) {
    bar = mod(bar + (d.bar === 'back' ? -1 : 1), q.take.length / q.rate);
    draw();
  }
  for (const k of ['mute', 'solo'])
    if (d[k] != null) {
      remember();
      const a = s.parts[+d[k]];
      a[k] = !a[k];
      parts();
      draw();
    }
  if (d.scope) {
    scope = d.scope;
    if (scope === 'Group') {
      if (!group.includes(id)) group.push(id);
      popup('group', b);
    }
    all('[data-scope]').forEach((el) => el.setAttribute('aria-pressed', el.dataset.scope === scope));
    showGroup();
  }
  if (d.member != null) {
    const i = +d.member;
    if (i !== id) group = group.includes(i) ? group.filter((n) => n !== i) : group.concat(i);
    b.setAttribute('aria-pressed', i === id || group.includes(i));
    showGroup();
  }
  if (d.preset != null) {
    remember();
    const [, x, y, density, tone] = paths[d.preset];
    closePopup();
    for (const i of targets()) {
      release(i);
      Object.assign(s.parts[i], { x, y, density, tone });
    }
    syncField();
    update();
  }
  if (b.id === 'roll') {
    remember();
    for (const i of targets()) {
      release(i);
      s.parts[i].seed++;
    }
    update();
  }
  if (b.id === 'freeze' || b.id === 'freezeAll') {
    const groupFreeze = b.id === 'freezeAll';
    const ids = groupFreeze
      ? list(6).filter((i) => s.parts[i].mode === 'Flux' && clock.armed?.id !== i)
      : [id];
    const should = ids.some((i) => !s.parts[i].freeze);
    remember();
    for (const i of ids) if (!!s.parts[i].freeze !== should) clock.freeze(i, bar);
    refresh();
  }
  if (b.id === 'print') print();
  if (d.replace != null) {
    print(+d.replace);
    closePopup();
  }
  if (d.bud != null) showCell('ratchet', +d.bud, b, true);
  if (d.trig != null) {
    remember();
    editTrig(id, +d.trig);
    update();
  }
  if (d.oi != null) {
    remember();
    editTrig(+d.oi, +d.oj);
    update();
  }
  if (d.lane) popup('lane', b, { k: d.lane });
  if (d.laneKey && e.detail === 0 && !pop) showCell(d.laneKey, +d.j, b);
  if (d.triggerOwner) {
    remember();
    release(id);
    const modes = ['Manual', 'Flux', 'Blend'];
    q.trigger = modes[(modes.indexOf(q.trigger) + 1) % 3];
    update();
  }
  if (d.owner && pop?.type === 'lane' && q.lanes[pop.k].mode !== d.owner) {
    remember();
    release(id);
    q.lanes[pop.k].mode = d.owner;
    popup('lane', null, pop);
    document.querySelector('[data-owner="' + d.owner + '"]').focus({ preventScroll: true });
    update();
  }
  if (d.attack != null && pop) {
    if (d.attack === 'toggle') pop.open = !pop.open;
    else {
      pop.n = +d.attack;
      pop.open = true;
    }
    popup('cell', null, pop);
  }
  if (d.ramp && pop) {
    remember();
    release(id);
    const l = q.lanes[pop.k],
      h = (l.detail[pop.a] ??= {});
    if (h.end != null) delete h.end;
    else h.end = pop.value;
    popup('cell', null, pop);
    update();
  }
  if (d.clear && pop) {
    remember();
    release(id);
    const l = q.lanes[pop.k];
    if (d.clear === 'pins') l.pins = {};
    if (d.clear === 'values') q.lanes[pop.k] = makeLane(pop.k, isFlux(), q.take ? q.length : 16);
    if (d.clear === 'cell') {
      delete l.pins[pop.a];
      delete l.detail[pop.a];
      l.values[pop.a] = null;
    }
    if (d.clear === 'attack' && q.attacks[pop.step]) delete q.attacks[pop.step][pop.n];
    if (d.clear === 'take') p.slots[p.slot] = initial().parts[id].slots[0];
    refresh();
  }
  if (b.id === 'dismiss') closePopup();
});
function showGroup() {
  $('field').dataset.scopeMode = scope;
  const ids = targets();
  all('[data-dot]').forEach((b) => (b.dataset.linked = ids.includes(+b.dataset.dot)));
  updateDots(s, bar);
}
function move(e) {
  const g = drag,
    r = g.rect,
    u = (e.clientX - r.left) / r.width,
    v = (e.clientY - r.top) / r.height;
  if (g.area === 'field') {
    let dx = ((u - g.u) * 100) / 0.86,
      dy = ((g.v - v) * 100) / 0.6;
    for (const { x, y } of g.start) {
      dx = clamp(dx, 100 - x, -x);
      dy = clamp(dy, 100 - y, -y);
    }
    for (const { i, x, y } of g.start) {
      release(i);
      const p = s.parts[i];
      p.x = Math.round(x + dx);
      p.y = Math.round(y + dy);
    }
    syncField();
  } else if (g.area === 'env') {
    const { min, max, span } = times[g.key];
    const delta = ((e.clientX - g.lastX) * (max - min) * 100) / (span * r.width);
    g.lastX = e.clientX;
    g.value = clamp(g.value + delta * (e.shiftKey ? 0.1 : 1), max, min);
    setTime(g.key, g.value, false);
    return;
  } else {
    const { k, l, idx } = g;
    const j = clamp(Math.floor(u * idx.length), idx.length - 1);
    const [, min, max] = defs[k];
    const val = Math.round(clamp(g.base + ((g.y - e.clientY) * (max - min)) / 83, max, min));
    for (let a = Math.min(g.last, j); a <= Math.max(g.last, j); a++) setCell(l, idx[a], val);
    g.last = j;
    const flag = $('tip');
    flag.hidden = false;
    flag.textContent = defs[k][0] + ' ' + num(idx[j] + 1) + ' · ' + valueText(k, val);
    flag.style.left = clamp(e.clientX, innerWidth - 86, 86) + 'px';
    flag.style.top = Math.max(2, e.clientY - 52) + 'px';
  }
  update();
}
// WebKit sends a compatibility mousedown after touchend. Keep the time field focused.
$('sound').addEventListener('mousedown', (e) => {
  if (e.target.dataset.handle) e.preventDefault();
});
document.addEventListener('pointerdown', (e) => {
  const el = e.target;
  if (pop && !el.closest('#popup') && !(pop.type === 'presets' && el.closest('[data-menu="presets"]')))
    closePopup();
  if (document.body.classList.contains('soundOpen') && !el.closest('#sound')) {
    document.body.classList.remove('soundOpen');
    return;
  }
  if (e.button !== 0 || !e.isPrimary) return;
  if (el.type === 'range' && el.id !== 'vol') remember();
  const repeatBtn = el.closest('[data-repeat]');
  if (repeatBtn) {
    if (running) {
      repeatBtn.setPointerCapture(e.pointerId);
      repeat(+repeatBtn.dataset.repeat);
    } else tell('Start playback, then hold a cut');
    return;
  }
  if (el.closest('[data-menu="axes"]')) return;
  if (!isFlux() && el.closest('#field') && !el.closest('[data-dot]')) return;
  const target = el.closest('#field,[data-lane-key],[data-handle]');
  if (!target) return;
  e.preventDefault();
  // Capture on the persistent shell so cell redraws never interrupt a gesture.
  document.querySelector('main').setPointerCapture(e.pointerId);
  drag = { pointer: e.pointerId, x: e.clientX, y: e.clientY };
  if (target.id === 'field') {
    const dot = el.closest('[data-dot]');
    const rect = target.getBoundingClientRect();
    if (dot && +dot.dataset.dot !== id) pick(+dot.dataset.dot);
    if (!isFlux()) {
      drag = null;
      return;
    }
    if (!dot) remember();
    drag.onDot = !!dot;
    const start = targets().map((i) => ({ i, x: s.parts[i].x, y: s.parts[i].y }));

    Object.assign(drag, {
      area: 'field',
      start,
      rect,
      u: dot ? (e.clientX - rect.left) / rect.width : 0.07 + 0.0086 * P().x,
      v: dot ? (e.clientY - rect.top) / rect.height : 0.8 - 0.006 * P().y,
    });
    if (!dot) move(e);
  } else if (target.dataset.handle) {
    const key = target.dataset.handle;
    target.focus({ preventScroll: true });
    target.dataset.drag = 'true';
    Object.assign(drag, {
      area: 'env',
      key,
      target,
      value: s.sounds[P().voice][key],
      lastX: e.clientX,
      rect: $('envelope').getBoundingClientRect(),
    });
  } else {
    const k = target.dataset.laneKey,
      j = +target.dataset.j,
      row = shown[id];
    Object.assign(drag, {
      area: 'lane',
      k,
      j,
      l: Q().lanes[k],
      rect: target.parentElement.getBoundingClientRect(),
      base: row.meta[j].values[k],
      idx: visibleRange().map((j) => row.meta[j].idx[k]),
      last: j - offset,
    });
  }
});
document.addEventListener('pointermove', (e) => {
  if (!drag || drag.pointer !== e.pointerId) return;
  if (!drag.moved && Math.hypot(drag.x - e.clientX, drag.y - e.clientY) < 3) return;
  if (!drag.moved && (drag.onDot || drag.area === 'env')) remember();
  if (!drag.moved && drag.area === 'lane') {
    remember();
    release(id);
  }
  drag.moved = true;
  move(e);
});
document.addEventListener('pointerup', (e) => {
  if (!drag || drag.pointer !== e.pointerId) return;
  $('tip').hidden = true;
  if (drag.area === 'env') {
    delete drag.target.dataset.drag;
    if (!drag.moved) {
      editTime(drag.key);
    }
  }
  if (drag.area === 'lane' && !drag.moved) {
    const { k, j } = drag,
      button = document.querySelector('[data-lane-key="' + k + '"][data-j="' + j + '"]');
    if (button) showCell(k, j, button);
  }
  drag = null;
});
document.addEventListener('lostpointercapture', (e) => {
  if (e.target.closest?.('[data-repeat]')) repeat(0);
  if (drag?.pointer === e.pointerId) {
    if (drag.area === 'env') delete drag.target.dataset.drag;
    drag = null;
  }
  $('tip').hidden = true;
});
window.addEventListener('blur', () => repeat(0));
document.addEventListener('keyup', (e) => {
  const i = cutKeys.indexOf(e.key.toLowerCase());
  if ((i >= 0 && division === 16 << i) || (e.key === 'Enter' && e.target.dataset?.repeat)) repeat(0);
});
document.addEventListener('keydown', (e) => {
  if ($('manual').open) return;
  if (e.target.type === 'number' && e.target.closest('.time') && (e.key === 'Enter' || e.key === 'Escape')) {
    e.preventDefault();
    const k = e.target.dataset.control.split('.')[1];
    if (e.key === 'Escape') e.target.value = s.sounds[P().voice][k];
    e.target.blur();
    return;
  }
  if (e.key === 'Escape') {
    closePopup();
    document.body.classList.remove('soundOpen');
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    undo();
    return;
  }
  if (e.target.type === 'number' || e.target.tagName === 'SELECT') return;
  const handle = e.target.dataset.handle;
  if (handle) {
    if (e.key === 'Enter') {
      e.preventDefault();
      editTime(handle);
      return;
    }
    const { min, max } = times[handle],
      v = s.sounds[P().voice][handle],
      step = e.shiftKey ? 10 : 1;
    const value = {
      ArrowLeft: v - step,
      ArrowDown: v - step,
      ArrowRight: v + step,
      ArrowUp: v + step,
      Home: min,
      End: max,
    }[e.key];
    if (value != null) {
      e.preventDefault();
      setTime(handle, value, !e.repeat);
      return;
    }
  }
  if (e.key === 'Enter' && e.target.dataset.repeat) {
    e.preventDefault();
    if (running) repeat(+e.target.dataset.repeat);
    else tell('Start playback, then hold a cut');
    return;
  }
  if (pop?.type === 'presets' && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
    e.preventDefault();
    const items = all('[data-preset]');
    items[mod(items.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1), items.length)].focus();
    return;
  }
  if (!drag && !e.metaKey && !e.ctrlKey && !e.altKey) {
    const arrow =
      e.target.matches('[data-pick]') &&
      (view === 'Overview' ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight']).includes(e.key);
    if (arrow || /^[1-6]$/.test(e.key)) {
      e.preventDefault();
      pick(
        arrow ? mod(id + (['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 1), s.parts.length) : +e.key - 1,
      );
      if (arrow) document.querySelector('[data-pick][aria-pressed=true]').focus({ preventScroll: true });
      return;
    }
  }
  if (running && cutKeys.includes(e.key.toLowerCase()) && !e.metaKey && !e.ctrlKey) {
    repeat(16 << cutKeys.indexOf(e.key.toLowerCase()));
    return;
  }
  if (e.code === 'Space') {
    e.preventDefault();
    if (!e.repeat) play(!running);
    return;
  }
  if (e.target.type === 'range' && e.target.id !== 'vol' && !e.repeat) remember();
  if (isFlux() && e.target === $('field') && e.key.startsWith('Arrow')) {
    e.preventDefault();
    if (!e.repeat) remember();
    const [k, v] = { ArrowLeft: ['x', -1], ArrowRight: ['x', 1], ArrowUp: ['y', 1], ArrowDown: ['y', -1] }[
      e.key
    ];
    for (const i of targets()) {
      release(i);
      s.parts[i][k] = clamp(s.parts[i][k] + v * (e.shiftKey ? 10 : 1), 100);
    }
    syncField();
    update();
  }
});
mobile.addEventListener('change', () => {
  offset = 0;
  refresh();
});
refresh();
playIcon();
