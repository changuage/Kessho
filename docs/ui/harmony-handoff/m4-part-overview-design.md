# M4 technical design: Part, Overview and the lane model

> Implementation design for milestone M4 of the [implementation goal](implementation-goal.md), 28 November 2026. Behaviour and layout are fixed by [UI integration → Synth](../harmony-ui-integration.md#synth-preserve-the-subsequencer-workspace), the Synth views and Subsequencers rows of the [Decisions](../harmony-random-brain-design.md#decisions-24-november-2026) table, and acceptance 11–13, 19 and 21 there. This document decides how the code changes.

## Starting point

| Concern | Today | Where |
| --- | --- | --- |
| View modes | `SequencerViewMode = 'detail' \| 'overview' \| 'scatter' \| 'chain'`, shared with Drums. Synth uses `detail` and `overview`; Drums also uses `scatter`; nothing uses `chain` | `useEuclideanSequencer.ts:72`, `SynthPage.tsx:6051`, `DrumPage.tsx:1153` |
| Sublane state | `SubLaneState { enabled, steps, direction, followTriggerHits?, … }` for pitch, expression, morph, distance, nudge (+ drum slice, reverse), per slot and per variation. Nudge is forced to follow hits | `useEuclideanSequencer.ts:86-98, 416-435`, `sequencePresetLane.ts` |
| Probability, Ratchet, trig conditions | Per-step overlays on the Trigger lane with no length, direction or advance of their own. Native already has sublane fields 1–3 for them (variation `sublane_steps/directions/follow mask`, lane-level `step_value_configs[1..3]`) that TS never fills independently | `SynthPage.tsx:8892-8913`, `synthSequenceVariationEncoder.ts:243-251`, `KesshoProductSequencerVariations.h:67-88` |
| Pitch advance | Lane-level `PitchBindingMode` (`polyrhythmic \| linked \| sequence`), param `SequencerLanePitchBindingMode` (214), native `midi_note_binding_mode`, plus the `linked` UI emulation that rewrites pitch length to the hit count | `drumSeqTypes.ts:6`, `SequencerEventBuffer.cpp:263`, `SynthPage.tsx:4367-4382` |
| Lane visibility | One expanded sparkline editor at a time (`seq.openLane`); the sparkline badge toggles `enabled`. Collapse and off are already separate, but the off switch is an unlabelled badge | `SynthPage.tsx:9035-9066` |
| Overview | Inline in `SynthPage.tsx:9272+`. Steps, Walker and Orbit all render a Steps-style row (Walker and Orbit show their slot's euclid data). Random shows one macro. No type control, no Print | `SynthPage.tsx:9283-9560` |
| Walker | `WalkerTriggerMode` exists in TS and native, but the UI exposes only Input `Hybrid / Grid` and derives the mode from it; `autoClock` is unreachable. Per-layer `targetSourceId` exists in TS and native, with no UI | `anchorWalkerTypes.ts:10, 49`, `AnchorWalkerSequencerBody.tsx:146-190` |
| Activity | No recent-note display. The generated-event capture stream (`KesshoProductGeneratedSequencerCaptureEvent`) carries source lane, mode, note, velocity and gate, and is only enabled for Print | `useProductRuntimeSynthPageEvents.ts:69-76` |
| Visual telemetry | Orbit and Walker visual-state arrays are 4 long in TS, so slots 5 and 6 draw nothing | `SynthPage.tsx:1943-1944, 3559-3570` |
| Local sliders | `<input type="range">` for Swing, Evolution, Evolve write offset, Orbit and Walker controls | `SynthPage.tsx:8561, 8625, 8712`, `OrbitSequencerBody.tsx:178`, `OrbitRange.tsx:27`, `AnchorWalkerSequencerBody.tsx:342` |

## Decisions

### L1 · One lane model
- **Lane kinds:** `SubLaneKind` gains `probability`, `ratchet` and `trigCondition`. Each has a `SubLaneState` like every other lane, per slot and per variation.
- **Uniform settings:** every lane, Notes included, has `steps`, `direction` and `advance: 'steps' | 'hits'` (`followTriggerHits`, now required). No lane forces its advance; nudge's forced `true` becomes its default.
- **Hits advance on emitted hits only:** a lane with Advance = Hits steps its index when a hit is emitted, so a hit suppressed by Probability or a trig condition does not advance it.
- **Data unchanged:** per-step values stay where they are (the 32-entry probability, ratchet and trig-condition arrays). A lane's index into them now comes from its own length, direction and advance instead of the trigger step.
- **Native:** the variation path already reads fields 1–3 and the follow mask, so it only needs the encoder to fill them. The lane-level path (`step_value_configs`) gains `follow_trigger_hits`, carried on the existing step-field config event, and reads it for every field. The probability, ratchet and trig-condition reads go through `subLaneStepForField` like pitch does.

### L2 · Pitch binding collapses into Advance
Completes D3 from the [M2 design](m2-chord-model-design.md).

- **Deleted:** `PitchBindingMode`, every `pitchBindingMode(s)` field, the `SequencerLanePitchBindingMode` param (214, retired in the schema), native `midi_note_binding_mode` and `kSequencerPitchBinding*`, the `linked` emulation effect, and the binding select.
- **Pitch advance** is `subLaneStates.pitch.followTriggerHits`, edited in the lane settings row like any lane.
- **Loading old state** (preset load and variation load, once): `polyrhythmic` → Hits; `sequence` → Steps; `linked` → Hits with the pitch length set to the trigger lane's hit count, as the UI did.

### L3 · Lane migration for Probability, Ratchet and trig conditions
On load, a slot or variation without these lane states gets: length = trigger steps, direction forward, advance Steps (so the index equals the trigger step and playback is unchanged), enabled if any override is set in that lane. No behaviour-version bump.

### V1 · Views are Part and Overview
- `SequencerViewMode = 'part' | 'overview' | 'scatter'`. `detail` is renamed `part` everywhere, with Drums' Detail button relabelled Part. `chain` is deleted. `scatter` stays until M8 replaces it with Groove.
- **Shared shell for M8:** new lane components live in `src/ui/sequencer/lanes/`, not under `src/ui/drums/`. Code that Synth takes from `SeqLane` or `SeqSparkline` is moved there, not copied; Drums imports the moved code until M8 deletes its own UI.

### P1 · Part lane stack
- **Always shown:** Trigger and Notes.
- **Active lanes:** every other enabled lane shows as a one-line summary: label, shape (sparkline), length and playhead.
- **One detail panel:** tapping a lane label opens one detail panel beneath the lanes. It holds the lane's settings row (length · direction · Advance) and its value editor. Closing it only collapses it.
- **Turn lane off:** an explicit button in the detail panel. It clears `enabled` and keeps the lane's values.
- **Add or turn on a lane:** one menu after the stack, listing the inactive lanes (Pitch, Expression, Morph, Distance, Nudge, Probability, Ratchet, Trig conditions). Picking one enables it and opens its panel.
- **Trigger lane:** loses its probability, ratchet and trig-condition overlays; those values are edited in their own lanes. The Notes cell editor keeps its per-cell override.

### W1 · Walker
- **Trigger mode:** a three-way `Trigger: Hold · Grid · Auto` control (gesture hold, step grid, auto clock) replaces the Input `Hybrid / Grid` select.
  - `triggerMode` is the stored setting. `playMode` remains only as the native field derived from it (Grid → grid pattern, otherwise hybrid), so the snapshot layout is unchanged. A config saved with only the old Input choice loads Grid as the step grid and Hybrid as Hold.
  - Auto shows the existing `autoRate` and `autoFeel` controls. Choosing Auto with no rate starts at 1/8, because the engine never moves an auto clock without one.
  - Native also reads `auto_rate` as Hold's repeat rate while a gesture is held. The snapshot sends rate and feel only in Auto, so Hold keeps stepping once per press as before.
- **Step grid:** the Trigger and Probability lanes render beneath the Walker surface, as the engine already uses them. They edit the slot's own lane, which the step grid reads. A Probability lane that is off shows the trigger steps, matching how the engine indexes it.
- **Layer routing:** each layer's anchor and routing details get a sound control (`Follow slot` or a source), writing `targetSourceId`.

### O1 · Overview rows
Overview is a component of its own (`src/ui/sequencer/SequencerOverview.tsx`) instead of inline JSX. The chain rail sits on top; each row has the following.

- **Every row:** name (opens the slot in Part), enable, mute and solo, sound destination (with "+N" when Walker layers route elsewhere), type control with the Chords / Notes choice under Random, and Print.
- **Rhythm column:**
  - **Steps:** trigger toggles and A–D.
  - **Walker in step-grid mode:** trigger toggles and the Movement macro.
  - **Walker on its own clock, Orbit and Random:** an activity strip and one macro: Movement (Walker), Speed (Orbit), Density (Random Notes) or Wave timing (Random Chords).
- **Activity strip:** recent notes from the generated-event capture stream, one subscription for the whole Overview. It is enabled only while Overview shows a generator row, filtered to those lanes, and redraws on capture events, not animation frames.
- **Print:** starts the existing capture flow for that row's slot. Progress and Keep / Discard appear in that row only while relevant.
- **Width:** all six rows fit at the 380px panel width without horizontal scroll.
- **Deferred to M6:** Respond to Brain. The per-part live-layer flag arrives with the live layer.

### S1 · Sliders
- **Replace local ranges:** every local `<input type="range">` on the Synth sequencer surfaces (Swing, Evolution, Evolve write offset, Orbit, OrbitRange, Walker) uses the shared `Slider` / `SliderPrimitive`.
  - Registered parameters go through `sliderProps`.
  - Unregistered single-only values use the primitive in single mode.
- **Inventory test:** `sliderCapabilities.test.ts` extends to the Synth Part and Overview controls. Every control is classified and none renders a local range (acceptance 11).
- **Round-trip tests:** Mod A/B, assignments and ranges survive save/load, L4 morph, slot reorder, Random mode switch and inspector close (acceptance 12–13).

### Telemetry
The Orbit and Walker visual-state arrays use `SYNTH_EUCLIDEAN_LANE_COUNT`, not 4.

## Tasks

| # | Task | Agent |
| --- | --- | --- |
| M4-T1 | Lane model (L1–L3): new lane kinds, required advance, native `follow_trigger_hits` on the lane-level path, delete pitch binding everywhere (TS, native, param, presets, scripts), load migration, six-slot visual arrays. Native and preset tests. | Sonnet |
| M4-T2 | Part (V1, P1): rename `detail` → `part`, delete `chain`, `src/ui/sequencer/lanes/` lane stack with settings row, detail panel, Turn lane off and the Add-lane menu; Trigger-lane overlays removed. | Sonnet |
| M4-T3 | Walker (W1): trigger-mode control, step-grid lanes beneath the surface, per-layer routing. | Sonnet |
| M4-T4 | Overview (O1): `SequencerOverview` component, type-shaped rows, activity strip, per-row Print, "+N", 380px layout. | Sonnet |
| M4-T5 | Sliders (S1): replace local ranges, inventory and round-trip tests. | Sonnet |
| M4-T6 | Gate: update `core:product:sequencer-ui` selectors and lane coverage, extend `core:product:sequencer-ui-lane-count` to Synth, screenshots at 380px and desktop, `test:slider-system`, full CI, and a search for the deleted names. | Haiku runs it; main session triages |
