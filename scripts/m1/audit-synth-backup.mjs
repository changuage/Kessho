// node --import tsx scripts/m1/audit-synth-backup.mjs path/to/offline-v2-export
// Never connect to a store or print authors, names, ids or payloads.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { SupabasePresetStore } from '../../src/presets/SupabasePresetStore.ts';
import { canonicalizeStoredPresetEntry } from '../../src/presets/storedPresetCompatibility.ts';
import { decodeCurrentPresetEntry } from '../../src/presets/currentPresetSchema.ts';
import { RETIRED_ARRANGEMENT_STATE_KEYS } from '../../src/ui/state.ts';
import { synthSequencerFacesNeedMigration, normalizeSynthSequencerFaceState } from '../../src/ui/sequencer/sequencerModeTypes.ts';

const dir = process.argv[2];
if (!dir) throw Error('Provide a directory containing a V2 backup');
const read = table => JSON.parse(readFileSync(join(dir, table + '_v2.json'), 'utf8'));
const targetPresets = read('presets');
const rows = read('preset_versions');
const refs = read('preset_version_refs');
const contentRefs = read('preset_version_content_refs');
const payloads = new Map(read('preset_payloads').map(row => [row.hash, row.payload]));
const store = new SupabasePresetStore(null);
const counts = { presets: 0, versions: 0, chords: 0, notes: 0, routes: 0, banks: 0, assignments: 0, warnings: 0 };
const issues = {};
function check(ok, reason) {
  if (!ok) issues[reason] = (issues[reason] ?? 0) + 1;
}

function compare(before, after) {
  ++counts.versions;
  const prev = before.data;
  const next = after.data;
  const slots = normalizeSynthSequencerFaceState(next.synthSequencerFaces).slots;
  check(new Set(slots.map(s => s.partId)).size === 6 && slots.every(s => s.partId > 0), 'part identities');
  check(isDeepStrictEqual(prev.synthSequenceVariationBanks, next.synthSequenceVariationBanks), 'variation content');
  counts.banks += prev.synthSequenceVariationBanks?.filter(Boolean).length ?? 0;
  check(isDeepStrictEqual(before.synthStepOverrides, after.synthStepOverrides), 'step overrides');
  const legacy = synthSequencerFacesNeedMigration(prev.synthSequencerFaces);
  for (let lane = 1; lane <= (legacy ? 4 : 6); ++lane) {
    const key = 'synthEuclid' + lane;
    const source = prev[key + 'Source'];
    if (source == null) continue;
    ++counts.routes;
    const voice = legacy && /^synth[1-8]$/i.test(source) ? 1 << (Number(source.slice(-1)) - 1) : 0;
    const expected = voice ? (prev.pad2Enabled && (prev.pad2VoiceAssign & voice) ? 'pad2' : 'pad1') : source;
    check(next[key + 'Source'] === expected && (!voice || next[key + 'VoiceMask'] === voice), 'part routing');
  }
  for (const field of ['data', 'dualRanges', 'dualSliderConfigs', 'sliderModes']) {
    check(!RETIRED_ARRANGEMENT_STATE_KEYS.some(k => k in (after[field] ?? {})), 'retired ' + field);
  }
  if (!legacy) return;
  let lane = 4;
  function generator(mode, source, assignments) {
    ++counts[mode];
    const prefix = 'synthEuclid' + (++lane);
    check(slots[lane - 1].mode === 'random' && next[prefix + 'RandomMode'] === mode &&
      next[prefix + 'Enabled'] === true && next[prefix + 'Source'] === source, mode + ' routing');
    for (const [oldKey, suffix] of Object.entries(assignments)) {
      for (const field of ['dualRanges', 'sliderModes', 'dualSliderConfigs']) {
        const value = before[field]?.[oldKey];
        if (value === undefined) continue;
        ++counts.assignments;
        const expected = field === 'dualSliderConfigs' && Array.isArray(value.range)
          ? { range: value.range, source: value.source === 'b' || value.mode === 'sampleHold' ? 'b' : 'a' } : value;
        check(isDeepStrictEqual(expected, after[field]?.[prefix + 'Random' + suffix]), 'remapped ' + field);
      }
    }
  }
  if (prev.synthChordGeneratorEnabled) {
    const source = prev.synthChordGeneratorSource ?? 'sample1';
    generator('chords', source === 'both' ? 'pad1' : source, { waveSpread: 'WaveSpread', synthOctave: 'Octave' });
  }
  if (prev.leadRandomEnabled) {
    const source = prev.leadRandomSource ?? 'lead1';
    generator('notes', source === 'piano' ? 'sample1' : source,
      { lead1Density: 'Density', lead1Octave: 'NotesOctave', lead1OctaveRange: 'OctaveRange' });
  }
}

for (const preset of targetPresets.filter(p => p.type === 'state')) {
  ++counts.presets;
  const versions = rows.filter(v => v.preset_id === preset.id).map(v => ({ note: '', ...v }))
    .sort((a, b) => a.version_no - b.version_no);
  const ids = new Set(versions.map(v => v.id));
  const relevant = ref => ids.has(ref.version_id);
  // The compact maintenance export omits non-musical envelope fields.
  const envelope = { author: 'cloud', library: 'cloud', created_at: versions[0]?.created_at ?? preset.updated_at, ...preset };
  const restored = await store.reconstructDetailBundleV2({
    preset: envelope, versions, refs: refs.filter(relevant), contentRefs: contentRefs.filter(relevant), targetPresets, payloads: [],
  }, undefined, payloads);
  if (!restored) { check(false, 'empty history'); continue; }
  counts.warnings += restored.recoveryWarnings.length;
  const migrated = canonicalizeStoredPresetEntry(structuredClone(restored.raw));
  for (const [i, version] of restored.raw.versions.entries()) compare(version, migrated.versions[i]);
  check(isDeepStrictEqual(canonicalizeStoredPresetEntry(structuredClone(migrated)), migrated), 'second migration');
  try { decodeCurrentPresetEntry(migrated); }
  catch (error) {
    const field = error.message.match(/versions\[\d+\]\.([A-Za-z0-9]+(?:\.[A-Za-z0-9_]+)?)/)?.[1];
    check(false, 'strict decode ' + (field ?? 'entry'));
  }
}
console.log(JSON.stringify({ counts, issues }));
if (!counts.versions || counts.warnings || Object.keys(issues).length) process.exitCode = 1;
