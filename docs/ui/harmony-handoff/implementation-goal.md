# Goal: ship the Harmony, Brain, Synth and Drums redesign

> Implementation goal, 25 November 2026. It turns the accepted specs into ordered milestones that can each be shipped. The specs govern behaviour and UI; this document governs order, scope per change, and when each milestone counts as done.
>
> Specs: [Harmony, Random and Brain](../harmony-random-brain-design.md) · [UI integration](../harmony-ui-integration.md) · [Groove generator](kessho-groove-generator.md) · [Wider redesign proposal](kessho-wider-redesign-proposal.md) · [Players and printing](kessho-players-and-printing-scope.md) · [Handoff index](README.md)

## Active goal · Complete sequencer unification

Continue from the first unfinished item in the progress table. Close the remaining M2–M4.5 gaps, then implement M5, M6, M7, M8a, M8b and the M9 Global transport summary. The other M9 proposals are separate follow-up work.

Start with the current browser and WebAssembly evidence, then verify the integrated macOS, iPad and connected-host paths when available. Follow the [progress table and next action](#progress) for the latest evidence. Keep the existing work on `m4-part-overview` intact. Check the current diff before each session so another contributor’s work is preserved.

After each change, record the tests run, unresolved checks and the next concrete task here. If live playback or a device is unavailable, leave that check open and continue independent work. A blocked check never counts as a pass. Close this goal only when the acceptance criteria below have evidence for the entire scoped change, including the final integrated build.

## Outcome

Kessho ships with:

- **Harmony:** one Harmony pipeline (Engine → Live layer → Parts), with Brain as the single live layer.
- **Chords:** one inline Chord value, with Follow / Fixed.
- **Synth:** six uniform sequencer slots with Part and Overview views and one lane model.
- **Drums:** on the same sequencer shell, with Groove replacing Scatter.
- **Global:** one Harmony surface with drawers.

Everything these replace is deleted in the same change that replaces it.

**Done means all of these hold:**

1. Every acceptance check in the Harmony design (1–21), the Groove spec (1–10) and the UI integration doc passes. Each one has an automated test, or a recorded manual check where automation is impossible (device audio, latency).
2. `npm run core:product:ci` is green on every milestone's PR. So are the native suites each milestone touches, and the web, macOS and iOS smoke gates already in the repo.
3. **Only old-preset decoders remain** of the superseded code. Searches for the following find nothing else:
   - **Harmony and Synth:** the Harmony takeover route, the morph read-only banner, the Synth Simple view, the chord bank, the Play chord sequencer and the uncalled generated recorder.
   - **Drums:** Scatter, `MorphSlider` and `DragNumber`.
4. **No regressions:** CPU and realtime-safety budgets hold (`core:product:cpu`, `core:product:realtime-safety`), and the redesigned pages follow the "Avoid generic UI patterns" rules.

## Ground rules for every milestone

- **One milestone, one PR,** on its own branch from `main`, with a short PR description linking the spec sections it implements.
- **Delete what you replace in the same PR.** No feature flags, parallel paths or temporary compatibility shims; `core:product:no-temporary-runtime-compat` and `core:product:legacy-boundary` must stay green.
- **Engine changes go through the generated bindings.** Change the native interface through `core:product:generate`, and keep `core:product:abi` (`ProductAbiLayoutTests`) and `core:product:schema` green. Bump the preset behaviour version only where the specs say so (per-slot randomness).
- **Sliders:** every new or moved slider uses the shared slider architecture; `test:slider-system` stays green.
- **Visual rules:** UI follows Kessho tokens and the "Avoid generic UI patterns" checklist. Review screenshots at 380px and desktop width for every UI PR.
- **Audio thread:** no allocation, sorting or analysis there. Resolve chords, routes and suggestions on musical events.
- **Specs stay true:** if implementation forces a decision the specs don't cover, update the spec in the same PR.

## Milestones

Order follows the design doc's phases, with the printer repair folded into the chord model (they share the per-step payload). Drums come after the shared shell exists.

### M0 · Land the in-progress host-transport work *(prerequisite)*

Landed on `main` on 25 November 2026 (commits `c8664160`, `c728a463`, `56732f75`). The host-synced transport changes for the Audio Unit were:

- **Engine:** fractional beats per bar and host position, in `ProductTransport`, `KesshoProductEngine`, `KesshoProductApi`, `KesshoProductCore.h` and `JourneyMorphClock`.
- **New targets:** `macos/KesshoAudioUnit/`.
- **Visualizer:** `TransportVisualizerPage` and `transportRandom.ts`.

These files are on the path of M3, M6, M7 and M9.

- [x] Commit or merge that work to `main` (or explicitly shelve it) before M2 starts.
- [x] Merge the docs branch `docs/harmony-redesign-decisions` so specs and code live together.

### M1 · Fixtures and baselines

Capture the "before" picture that later milestones are measured against.

- [x] **Event statistics:** `npm run test:m1-arrangement-statistics`. A TS exporter turns String Waves and three variants (chords only, notes only, beat clock) into engine snapshots. The native `ProductArrangementStatisticsTests` renders 256 phrases with no audio and compares events per phrase, onset histogram, velocity, pitch, voices per chord and voice-entry spread (p90) against `cpp/KesshoCore/tests/fixtures/arrangement-statistics.json`, with tolerances meant for M3. `KESSHO_M1_RECORD=1` re-records. The test was confirmed to fail on drift.
- [x] **CPU baseline:** [m1-cpu-baseline.md](m1-cpu-baseline.md). Covers native budget scenarios and refreshed browser CPU evidence; `core:product:cpu`, `cpu-scenarios` and `module-cpu` all pass.
- [x] **Screenshot baselines:** [m1-baselines/](m1-baselines/index.md). Global, Synth (Simple, Detail, Overview) and Drums (Overview, Detail, Scatter) at 390 and 1280 px; regenerate with `node scripts/m1/capture-ui-baselines.mjs`.
- [x] **Preset-library audit:** [m1-preset-audit.md](m1-preset-audit.md), via `node scripts/m1/audit-presets.mjs`. Only String Waves uses Random Chords and Notes. No repo preset uses authored chords, active Scatter, Walker or Orbit. Four presets use key drift.

**Done when** the fixtures are committed and a script reports any drift from them.

**Caveats:**

- The cloud and user preset library isn't available offline; audit it before declaring migration parity.
- The baselines were measured on a working tree that included the uncommitted M0 host-transport changes. Re-run `test:m1-arrangement-statistics` and `core:product:cpu` once M0 lands.

### M2 · Chord model and printer repair

*Spec: design doc Chords; Players and printing; acceptance 16–18, 5, 10.*

- [ ] **Chord value:** the `Chord` and `ChordNote` types, one TS encoder and one native decoder and validator. A single native resolver serves live, scheduled and printed chords.
- [ ] **Notes lane:** Chord, Harmony or Rest cells; per-lane Advance (Hits / Steps); lane articulation with per-cell override.
- [ ] **Progression and Palette:** inline progression events (Auto or Chord, 1/2/4/8 bars, 64 events); a copy-only Palette (16).
- [ ] **Printer repair** (the four confirmed findings):
  - Per-note destination and offset survive.
  - Dense attacks fit.
  - Morph and Distance are no longer cleared.
  - Printing writes the chosen variation, not the whole bank.
  - Plus: a fixed-window capture policy, the Random and Chords producer taps, and acknowledged commit with retry and Undo.
- [ ] **Delete:**
  - The chord bank, slot strip, Manage Pool and Make Unique.
  - The Play chord sub-sequencer (`synthPlayConfigs`, `SeqChordChoiceLane`, `SeqChordInteractionBay`, `SeqDraftControls`, `SeqLiveChordControls`).
  - Draft and Capture.
  - The `SharedHarmonyChord` bookkeeping, the Auto playback behaviour and all legacy chord decoders.
  - The uncalled generated recorder.

**Done when** acceptance 5, 10 and 16–18 pass, and `core:product:harmony`, `test:generated-sequencer-capture`, `ProductSequencerTests` and `ProductHarmonyTests` are green.

### M3 · Six uniform slots and per-slot generators

*Spec: design doc Decisions (Slots, Randomness); acceptance 1–4.*

- [ ] **Slots:** six uniform slots in native state, the snapshot and persistence; Random added to the type control.
- [ ] **Generators:** Chords and Notes become per-slot instances with their existing algorithms. Each slot's random stream is seeded from the seed window plus the slot's stable part ID; this is the one preset behaviour-version bump.
- [ ] **Delete:** the singleton arrangement state (`ProductArrangementState` generator fields, shared `rng_state`) and the Synth Simple view.

**Done when** acceptance 1–4 pass against the M1 statistics fixtures, and `core:product:determinism` and `core:product:sequencer-lane-count-guards` are green.

### Stabilization · M2–M3 through the six-slot editor

Updated 13 December 2026 on `m4-part-overview`. Keep this stage open until the remaining playback and migration checks pass. Do the integration checks on the same revision as the UI review.

- [x] Separate six part slots from four variations in the editor, runtime, playback feedback and preset handling. Check all six Notes selections. Print into B on both migrated String Waves generators and reload the saved state and shared link. Check each part ID, destination, pitch, variation and retained generator settings.
- [x] Exercise the Part and Overview recording controls through the shared take hook. Test browsing during a take, a final batch without an intermediate progress update, rejection, retry, Undo and re-arming. Exercise both Random modes against the built worklet. Verify separate variation clocks across resize and reload.
- [x] Verify that Probability and trig conditions count candidate hits, even on rejection. Test Steps, sparse Walker Grid, and a printed variation. Pitch and ratchet still count emitted hits.
- [x] Run browser Record and Print from a clean load and migrated String Waves. Verify occupied replacement, cancellation, Undo, edit and reload. Check the full-bank fallback, overflow and interrupted commits separately in the hook and data tests.
- [ ] Listen on web, macOS and iPad. Start from a clean load and a migrated String Waves. Compare Record on Steps with Print on each generator. Replace an occupied take, switch parts, reload and confirm the playing variation and routing. Exercise cancellation before the next bar, a full bank, overflow and an interrupted commit.
- [x] Send candidate counts to both visual and full telemetry. The editor and compact preview share the cursor calculation. Check sparse triggers, rejection, reverse, ping-pong and A → B → A variations, including lookahead over rests.
- [x] Compare browser playback markers with rendered events for negative nudge, skipped notes, wrap and chain handoffs. See the 19 December measurements below.
- [ ] Repeat the playhead comparison with audible events on macOS and iPad.
- [ ] Audit user and cloud presets before claiming migration parity. The bundled audit contains ten full-state examples. Run the migration on copies and compare routes, variation content and modulation assignments.

**Deployment.** Product ABI 9 adds 16 candidate counts at byte 14908. Telemetry is 14976 bytes. Event schema 27 (hash `ff67b324`) adds `SetHarmonyTiming` (78). Rebuild the native core, host and UI together for macOS and iPad. The rebuilt worklet carries meter, phrase length and timing policy through live updates. The WASM and embedded asset checks passed.

**Evidence from this branch.** The native sequencer, Harmony, shape LFO, interaction, ABI and determinism checks passed, along with all four M1 arrangement statistics fixtures and the CPU/heap budget. The CPU fixtures do not measure six-part touch latency. TypeScript, the production bundle, WASM, simulated Mac runtime, snapshot, lane count, evolution and live-update checks passed. The integrated suites cover 105 sequencer cases, 33 slider cases and five rendered checks. Browser and real-device checks remain open.

### M4 · Synth Part, Overview and the lane model

*Spec: UI integration "Synth"; design doc Subsequencers; acceptance 11–13, 19, 21.*

- [x] Synth uses Part and Overview. Drums retains Scatter until M8b.
- [x] Overview has type-specific rows, the chain rail, per-row Record or Print, routed Walker layer counts and a recent-note strip for generators without a grid. The rendered six-row test covers control visibility.
- [x] Use common lane settings for length, direction and advance. Keep collapse separate from Turn lane off. Include Probability, Ratchet and trig conditions in the lane menu.
- [x] Exercise adding, editing and disabling a Probability lane during playback. Reopen the preset and compare note data and settings in the built web engine. Device and browser checks remain below.
- [x] Offer Hold, Grid and Auto for Walker. Keep Trigger and Probability visible in Grid and expose layer routing.
- [ ] Check gesture response, the automatic clock and audible destinations on device.
- [x] Move local controls onto the shared slider primitive. Inventory all numeric Random keys across the six parts and reject local range inputs in the redesigned Synth surfaces.
- [x] Give each of the 30 Random modulation controls a distinct native address. Test independent ranges, phrase-boundary sampling in Chords and Notes, clearing one assignment, and the saved value after clearing. Keep live indicators steady across morph updates and inspector resubscription.
- [x] Exercise Mod A/B, ranges and routing through save, reload, Random mode changes and swapped L4 endpoints in both directions. Pair shared IDs in preset A’s live order. The original presets retain their own order.
- [x] Check actual inspector close and reopen, manual and automatic morph playback, keyboard increments, dragging and touch targets at 380px and desktop width.
- [x] Complete the Synth browser parity suite and review fresh screenshots at 380px and 1280px. See the 20 December results.
- [ ] Run the full CI suite before merging.

**Done when** acceptance 11–13, 19 and 21 pass and screenshots at 380px and desktop width pass review. `core:product:sequencer-ui`, `core:product:sequencer-ui-lane-count` and `test:slider-system` must be green.

### M4.5 · Shared part state and timing

- [x] Extract the take lifecycle and pure selection and commit helpers from SynthPage. Check stable part identity, mode and bank before applying a receipt or Undo.
- [x] Move selection and keyboard cursors into a shared hook. Follow part IDs for edits and Undo. Clear moved queue indicators and invalidate pending receipts on moves or player changes, including when both banks are empty or identical.
- [x] Share division and swing controls between Synth and Drum editors. The printer and both menus use the same divisions, including 1/64. Printed variations retain their own timing.
- [x] Extract variation, timing, Notes and keyboard edits into `useSynthLaneEdits`. Share trigger edits with Overview and keep each independent lane on its own index. Store Evolve panel changes with the selected variation and keep the base lane’s Reset and Dice actions out of printed banks.
- [ ] Verify live moves with native presets, queued variation changes and simultaneous modulation. Check musical phase and audio continuity. The tests exercise reordered data without adding a drag interface.
- [x] Give Steps, Walker Grid and Auto, and drum lanes independent beat and join settings. Inherit the Synth or Drum defaults in Global for older presets. Verify save, shared links, pattern imports, reordered morphs and changing one clock without restarting the other eleven.
- [x] Use the same division defaults during restore, editing and playback. Check BPM, seconds and decoupled transport, Walker swing and printed variation timing. Verify Immediate, Next Phrase and Restart Now in the native Harmony engine.
- [x] Test join and unmute separately. Cover sample rounding at 123 BPM, a triplet lane after a mid-bar host seek in 7/8, superseded clock changes, explicit mute and Stop during a pending unmute. See [Join and resume](m4-part-overview-design.md#join-and-resume).
- [ ] Repeat the timing checks during real playback on web, macOS and iPad, including a connected host changing tempo and seeking with a take armed. Confirm that unaffected parts stay in phase. Drum shell and link migration stays in M8a.
- [ ] Verify generator → edited Steps → reload and generator → Print → Undo as separate paths on web, macOS and iPad. Undo is local to the current editing session. Measure callback CPU and input latency with six active parts. Resolve outstanding web reference-engine reads of migrated keys.

**13 December 2026 · Part six playback checkpoint**

- The web processor rejected version 2 variation banks. The Mac telemetry reader also expected version 1. Both now agree with the version 2 native header and encoder. Regenerated the public worklet, runtime asset version and embedded assets.
- `npm run core:product:wasm` now tests the shipping processor and binary in a simulated audio device. Part six stays on A until frame 48,000 at 60 BPM, then acknowledges B. A zero probability cancels the next hit. Turning that lane off restores it and preserves the zero on reload. Reopened B stays silent until step three.
- The same processor captured four beats of Random Chords (3 attacks) and Notes (26). Print, switch to Steps and Undo yielded fresh generator events. A separate preset reload preserved pitch, destination, onset, velocity and gate and produced audio. The tests fix the part IDs and seed. Takes with duplicate pitches that cannot fit the finest grid must still be rejected without losing the source.
- `test:synth-sequencer`, `test:slider-system`, `core:product:sequencer-ui-lane-count`, simulated Mac runtime, native sequencer and Harmony tests passed. Evolve configuration round-trips independently for A and B. Audible variation-specific evolution still needs native verification. The first local run reached control markup only. Vite and Chromium now start locally, but the full browser pass and screenshot review remain open. No live web, macOS, iPad or connected host result is implied.
- Run `core:product:ci` with the bundled Emscripten Python 3.13 on this Mac. The system Python 3.9 fails during the pad build. The integrated gate remains open.

**13 December 2026 · Printed Evolve and browser review**

- Product schema 28 (`b05e3829`) adds version 3 runtime banks with four independent Evolve settings. Saved variation format stays at version 2. Rebuilt the processor, WASM and embedded assets. The native sequencer test checks the outgoing variation’s cycle, mutation and event offsets. In the rendered A → B comparison the first five passes matched a disabled control sample for sample. Only B changed on pass six.
- Passed `core:product:sequencer`, `test:synth-sequencer` (106), `test:mac-native-product-runtime` (7), `core:product:realtime-safety` (280 functions), `tsc --noEmit`, `core:product:wasm`, `core:product:snapshot-regression` and `core:product:schema`. Mac simulation does not cover the installed host.
- Chromium runs locally. The Synth browser suite retained 35% swing after Home during the clock test, even with Evolve off. Initial screenshots at 380px and 1280px omitted the Random examples and showed a clipped source selector. Fix and rerun before signing off either review.

**13 December 2026 · Playing part move**

- Schema 28 (`89789ed7`) adds `SwapSynthParts` (79) and an optional part ID at the end of each runtime bank. A move carries queued edits, clock state, Random and Evolve buffers and pending ratchets. The original sender receives the acknowledgement. Replaced IDs still require a snapshot. Web and native hosts must use matching builds.
- `core:product:wasm` compared a move from six to five against an unmoved control. Both stereo channels matched sample for sample across the queued B boundary and subsequent loops. The seven-step part kept its phase and hit counts with two modulation ranges active. `core:product:sequencer` covered a same-quantum bank clear, stale owner rejection, pending ratchets, Random, phrase timing and chain routing. Also passed `test:synth-sequencer` (108), `test:mac-native-product-runtime` (7), `tsc --noEmit` and `core:product:realtime-safety` (280 functions).
- The clock and swing cache now covers parts five and six. Evolve computes the seed once and normalizes each group once per update. Browser tracing confirmed that Home reaches 0% before a second write restores 35%. Repeat the browser checks and review the corrected player group labels. Installed hosts, device playback and measured latency remain open.

**14 December 2026 · Browser timing, migration and Global**

- The manual Dice receipt now stops republishing once consumed. Before the gate fix, a single browser run queued 42,347 events by resending all six parts for each sublane flag. The host now skips unchanged flags and rebuilds changed parts once per batch. Visual telemetry also avoids copying the full preset for every playhead tick.
- Passed `core:product:host-reconciliation`, `core:product:ratchet-gating` (9), `core:product:running-sequencer-live-updates` (including 100 repeated gate batches followed by one change on part six and a clock edit), `core:product:sequencer-lane-count`, `test:preset-metadata` and `test:synth-sequencer` (110). The browser now distinguishes 1/4 and 1/16 at zero swing. Repeat Space with focus returned from the timing selector.
- Reviewed the mixed Steps, Random Chords and Random Notes Overview and Part controls at 380px and 1280px. The six-slot strip now uses separate native selection, mute and solo buttons. Web TS has per-part Random streams and six independent lane clocks. Compare playback on both engines.
- `node --import tsx scripts/m1/audit-synth-backup.mjs <offline-v2-directory>` passed on the 12 August export. All 38 state presets and 97 versions decoded, including 388 routes, 10 Chords, 64 Notes and 108 remapped modulation entries. The old shared reverb and delay sends split before decoding. The compact export omits author, creation and version note metadata, so the audit supplies those envelope fields only. No printed banks were present. Current user and cloud data, device playback, installed hosts and latency remain open.

### 14 December · Browser transport and Global review

- Product Core and web-ts passed the Synth browser case through stop, frozen playhead and restart. A repeated six-part flag update previously flooded the event queue. The host now posts only changed parts once per batch. Running-sequencer live updates, lane count, ratchet gating, reconciliation and 110 Synth tests passed.
- The 12 August offline Supabase export passed strict decoding for 97 versions in 38 presets, 388 source routes and 108 remapped assignments. It contains no printed banks. The current library and installed hosts remain open.
- The Harmony-only capture passed at 380px and 1280px through Arrange, Voicing, Palette, Generate and Drift. TypeScript, 33 slider tests and the unified architecture guard passed. The full capture also passed through the Synth Notes Palette and both sequencer pages at both widths.

### M5 · Global Harmony surface

*Spec: UI integration "Global"; acceptance 5–6 (display parts).*

- [x] **Resting surface:** the circle, progression strip, Key motion (Held / Drift), the Palette row and Brain pads (wired in M6; disabled until then).
- [x] **Drawers:** Arrange, Voicing (the shared Chord editor from M2) and Generate.
- [x] **Delete:** the Simple / Detail / Overview workspace tabs; rename "Free walk" to Key drift throughout the UI.

**Done when** the surface fits 380px and desktop width, the drawers edit the M2 progression model, and the M1 screenshot set is updated.

### M6 · Live layer (Brain)

*Spec: design doc One Harmony pipeline, Brain availability; acceptance 6–7, 14–15.*

- [x] **Native live-layer state:** root offset, destination, latch, and the participating-part mask, all applied once to participating parts.
- [x] **Availability:** `liveAvailable` and `authoringAvailable` replace `manualControlAvailable` / `morphLocked`.
- [x] **Suggestions:** one suggestion engine. The pads show its top three and freeze while engaged; All moves shows every in-scale destination with Z–M.
- [x] **Gestures:** latch by default, Shift or long-press for momentary; Return; Keep (endpoint-only).
- [x] **Delete:** the Harmony takeover route and the morph read-only banner. Keyboard scopes collapse to `harmony-live` and `chord-entry`.

**Done when** acceptance 6–7 and 14–15 pass, along with `core:product:harmony`, `core:product:live-note-contract` and the live-note latency checks.

**14 December evidence.** The shipped worklet rendered a printed sixth part byte-for-byte like a print three semitones higher, and matched the unshifted render with participation disabled. The Harmony gate passed the 20 ms dispatch assertion. Chord resolver, live-note contract, TypeScript, both architecture guards, 13 projection/event tests, 43 Harmony UI and suggestion tests and 110 Synth tests passed. Browser captures at 380px and 1280px covered latch, root shaping over a frozen pad, All moves, Shift release, Return, Keep, Undo and drawer edits. The updated [panel captures](m1-baselines/index.md) add the open Brain bank and exercise a real long press and degree-based shortcuts. The worklet passed exact printed audio comparisons at 0%, 25%, 50%, 75% and 100% with drift configured. Hardware latency, manual 50/50 playback, sustained-note and device checks remain open.

### M7 · Journey handoff

*Spec: design doc Movement ownership; acceptance 7–8.*

- [x] Journey releases the live layer and suspends key drift at the transition boundary. Pause, dwell and stop restore availability with no stale override.
- [x] Resuming continues from the drifted key, with no stale-key jump, no duplicated drift and no blend reset.

**Done when** acceptance 7–8 pass, along with `ProductJourneyScheduleTests` and `core:product:background-audio`.

**14 December evidence.** Mounted foreground and projection tests passed (11), including resuming at the held 50% blend after a key change. The prepared Journey suite passed (13), as did the 23 JavaScript background checks, ABI, Harmony with Fixed and Follow route tests, architecture boundaries, and WASM assets at version `92df1670f1a32edf`. After correcting a fixture argument and two array accesses, ProductJourneyScheduleTests, the complete background-audio gate including Sonic Autonomy and ownership checks, and TypeScript passed. A native pause exercised two real Harmony phrase boundaries and one fifth of drift before resuming the held blend. Device playback remains open.

### M8a · Drums on the shared shell

*Spec: Groove generator; wider proposal §1; Groove acceptance 1–10.*

- [ ] **Kit parts:** drum parts become kits in the shared Part / Overview shell, with one Steps row per voice; the 6 voice-targeting lanes migrate to that model.
- [ ] Settle kit count and Overview placement. Verify migrated routing, solo, independent clocks and variation recall before replacing Scatter. Retire the separate lane UI and local drum controls as their replacements land. Keep Scatter available until Groove passes its musical checks.

### M8b · Groove and drum printing

- [ ] **Groove engine:** a native generator per drum part (groove maps as data; stateless per-role decisions), with per-role Style and macros and the kit macros.
- [ ] **Loop:** a ring holding the last four bars, Release, and Print loop.
- [ ] **Printing:** Performance, Loop and Pattern prints through the M2 capture and commit path.
- [ ] **UI:** the cleaner layout from the prototype; Kessho tokens; no generic UI patterns.
- [x] **Delete:** Scatter (`src/ui/drums/scatter/*`, `ProductScatterRuntime.cpp`, `ProductScatterRuntimeState.h`, `ProductScatterTests` → replaced by Groove tests).

**Done when** Groove acceptance 1–10 pass and `core:product:sequencer-routing-smoke` (drum cases) is green. `core:product:drum-presets` and `test:drum-sequencer-transport-policy` stay green, and `test:drum-scatter-sequencer` is replaced by the Groove suite.

### M9 · Wider redesign *(after M1–M8; each item its own PR)*

*Spec: wider redesign proposal §2–7.*

- [x] **Transport:** show a Global summary of the part timing set in M4.5.
- [ ] **Journey and macros:** Journey as a progression of presets; one macro concept shared by Overview and Snowflake.
- [ ] **Sound pages:** a resting surface plus drawers on Synth sound, Granular, Reverb, Delay, Dynamics and Earth.
- [ ] **Input:** one keyboard-scope model (pads and MIDI learn).
- [ ] **Visualizer:** shared controls, keeping its own model.
- [ ] **Routing:** the mute-group indicator.
- [ ] **Perform bar:** note FX and sound FX on the live layer. Discussed but not yet in a spec, so it needs a spec section before it can be built.

## Order and parallel work

Finish stabilization, M4 and M4.5 in order. Then build Global (M5), Brain (M6) and Journey (M7). M8a depends on the shared shell and clock. M8b depends on M8a and the verified printer. M9 follows both paths. Keep one owner for changes that touch the same runtime or page.

## Risks to watch

- **`SynthPage.tsx` size.** Extract Part, Overview and the lane components as M4 lands, so later milestones touch small files.
- **Native interface churn.** M2, M3, M6 and M8 all change the native interface. Regenerate bindings and run `core:product:abi` on every PR, then the macOS and iOS smoke gates before merging.
- **Preset parity.** Authored chords have none in use, so there's no migration. Generators change exact notes once, in M3, so compare by statistics and by ear, not exact events. Measure Scatter's removal against the M1 audit.
- **CPU.** Suggestion ranking, voicing search and Groove decisions run per musical event, not per frame. Re-run `core:product:cpu` and `core:product:page-cpu-before-after` on M4, M6 and M8.
- **Web/native parity.** Every engine change must be exercised on web (wasm), macOS and iOS before its milestone is done.

## Progress

| Milestone | Status | PR |
| --- | --- | --- |
| M0 Host transport landed | Done on `main` | — |
| M1 Fixtures and baselines | Done on `main` | — |
| M2 Chord model and printer | Browser Record, Print, edited playback, Undo and saved routes pass. Device listening remains open. [M2 design](m2-chord-model-design.md) | — |
| M3 Six slots, per-slot generators | Six-slot regressions, M1 fixtures and the historical cloud export pass. String Waves opens with the same voicing and routes on Product Core and Web TS. The four 256-phrase String Waves fixtures passed again on 21 December, including separate Chords, Notes and BPM controls. All 13 named presets have decoded: 12 current app exports, plus the original Static frequencies stock record read directly and decoded by the production store. The live browser still refuses that one through its slot loader; it is not an acceptance blocker. See [Current library and iPad Groove](../../reports/kessho-current-preset-and-ipad-groove-2026-12-23.json). See [Waves and iPad verification](../../reports/kessho-waves-nature-and-ipad-variation-2026-12-23.json). [M3 design](m3-slots-design.md) | — |
| M4 Part, Overview, lane model | [Direct entry and batch editing](browser-input-audit.md) pass at 380px and 1280px. [Controls and gate cursors implemented](m4-part-overview-design.md). Reviewed mixed-player layouts. Browser clock cadence passes. The earlier four browser cases passed, including transport and clock edits. The [22 December integrated rerun](../../reports/kessho-product-ci-interrupted-2026-12-22.json) passed all four real browser cases (Synth and Drums on Product Core and Web TS) before its supervisor stopped the incomplete final CPU benchmark. The [Mod inspector](m1-baselines/index.md) retained its edited source and range through part switches at seven widths. Touch and mouse final range release, cancellation and lost capture pass. All [six mixed rows](m1-baselines/index.md) now fit in 693px on mobile and 580px on desktop. Normal Mac and iPad Simulator Steps cold recall passed; iPad Simulator also passed a playing A → B handoff with independent steps and preserved source. See [Waves and iPad verification](../../reports/kessho-waves-nature-and-ipad-variation-2026-12-23.json). Broader device timing is not signed off. | — |
| M4.5 Shared part state and timing | Part identity, take ownership, independent clocks, join, unmute and Harmony timing pass automated checks. A fresh worklet render matched stereo samples, independent-part phase and queued variation B through movement with two active modulation ranges. The native sequencer passed move ownership, pending ratchets and variation-specific Evolve without changing pitches or A. Print, Undo, preset replay, browser tempo edits and input dispatch also pass. A six-lane Web TS cursor reset is fixed: the timing regression, TypeScript and the post-edit [Web TS Drum browser run](../../reports/kessho-product-sequencer-ui-parity-web-ts-drum-clock-2026-12-22.json) pass. Web TS Drum first-join, division and unmute scheduling now read the kit’s own Beat/Join. The focused regression proves a Global triplet rejoin preserves five unrelated cursors and timers. Focused tests also cover direct Beat/Join edits during reference Steps and Drum playback, shared-default edits with pinned parts, the queued-attack fence and pending unmute. The selected [real browser Beat/Join cases](../../reports/kessho-web-ts-direct-part-timing-2026-12-22.json) passed on both pages. The [Logic AU eight-stem take](../../reports/kessho-logic-eight-stems-2026-12-22.json) passed real tempo/seek and separate stem recording. In the latest normal Mac app, changing Kit 6 Join to Step Grid during playback survived switching Kit 5 → Kit 6 without stopping playback. Full installed-device audio/phase across parts and physical latency remain open. | — |
| M5 Global Harmony surface | The progression switch and the return to a selected Synth cell or Drum kit take one tap. Single surface, shared sliders and three drawers implemented. Editing and drawer captures pass at both widths. The cross-page Palette flow passed. The combined Harmony and playing morph test passed at 380px and 1280px with String Waves and an enabled nine-event score. | — |
| M6 Live layer (Brain) | The browser [input flow](browser-input-audit.md) verifies placement from Brain and Return to Engine. See the [browser dispatch and render measurement](../../reports/kessho-browser-live-note-latency-latest.md). The [Brain panel](m1-baselines/index.md) and live layer pass at both widths and all five held blends. The earlier [page CPU retry](../../reports/kessho-product-page-cpu-before-after-latest.json) was inconclusive on Global and Global web. The native realtime scan passed 280 functions. The [Mac latency gate](../../reports/kessho-macos-live-note-latency-latest.json) prepared the harness only, with zero measured events. Repeat on the integrated build with physical input. | — |
| M7 Journey handoff | Mounted pause, prepared schedule and background-audio checks pass. Browser WASM held 40%, drifted D → A and resumed from A to E with the new score. The 23 December production web build passed all 14 named checks for Kalimba Water v8 → String Waves v17, including different Harmony/Brain setups, measured active granular sends during the morph, and both endpoint directions. Captured motion had no clipping, silent frames or underruns; two brief high-band candidates remained in Journey, neither at an endpoint. This is not a listening or AirPlay pass. The worklet preserved a playing Part 6→5 move with queued B and active modulation, unaffected stereo and phase, and native Evolve for printed B. Normal Mac and iPad Simulator Steps recall now passes. Device listening and physical latency remain open; see the integrated and iPad results below. | — |
| M8a Shared drum shell | Six kits retain the existing clocks and seeded routing. Shared Overview, voice rows, A–D and Part lane stack implemented. Presets, transport, ABI, WASM and both viewport captures passed. Native simultaneous notes, inherited targets, live edits, four kit/snapshot cases, five rendered checks and all seven drum routes pass. After bounding parallel sample loads, all 30 routing cases and the asset registrar pass. The Web TS drum browser gate passes, including preset recall, Evolve, transport and playhead. The fresh 21 December [two Drum browser cases](../../reports/kessho-product-sequencer-ui-parity-drums-2026-12-21.json) pass on both engines, including preset recall, Evolve, division, playheads, Stop and restart. | — |
| M8b Groove | Nine map positions feed per-role thresholds and a fixed native four-bar ring. Native playback, fill placement, voice layering, frozen loop, release and capture pass in ProductSequencerTests. Shipping WASM replayed 46 role hits over two bars with zero peak error. Pattern, triplets, lock, reroll, Keep and Undo passed at both widths. Removed Scatter and its preset writes. Native five-minute autonomy and suspended playback passed. [Six active kits](../../reports/kessho-product-cpu-budget-latest.md) averaged 22.12% CPU with 33.08% peak, p95 0.712 ms, p99 0.767 ms and zero misses. The FX run peaked at 40.35% with zero misses. Desktop playback passed Loop, Reroll, Print loop, Release, Capture, Keep and Undo. Both widths passed the hit editor and Return to Groove. The native skipped-kick regression passed. All four MIDI gates and 10 Groove tests passed, including profile reload for 48 independent axes. Native print validation and acknowledgement pass in the core. On 22 December a stale start failure from a previous preset was reproduced clearing a new capture. The ownership correction also rejects stale cancel failures while surfacing a current failure. All 11 Groove/kit tests, strict TypeScript and the 46-hit worklet replay passed. On 23 December, the local drum Start no longer clears the active Groove kit. The same production Chromium and WebKit flow now both freeze, survive navigation, print 16 steps / 11 hits, discard and release while playback continues. The latest normal macOS app with the identical repaired payload also freezes at the musical boundary, survives Global → Drums, opens the 16-step / 11-hit review, and returns to live playing after Discard and boundary Release. The exact iPad app later passed the whole workflow in normal iPad mini Simulator UI: selected Groove before starting, froze one bar, survived Global → Drums, printed 16 steps / 11 hits, kept the loop after Discard, and returned to live playing after boundary Release. This is separate from the earlier partial XCTest result and does not measure physical latency or following other parts’ audio/phase. See [Groove transport and platform proof](../../reports/kessho-groove-transport-and-platform-2026-12-23.json). | — |
| M9 Global timing summary | Effective independent clocks grouped in Transport & Sync. Mixed-clock rendering and [380px and desktop captures](m1-baselines/index.md) passed. Other M9 changes are outside this goal. | — |

**15 December 2026 · Print handoff and platform checks**

- The v4 variation mailbox accepts a validated drum program at a render boundary. The preset format is unchanged. During playback, Keep waits for the matching revision before changing the pattern. With playback stopped the saved pattern loads on the next start. Native tests cover invalid ratchets, overlapping requests and a full 64-step program. Separate preallocated queues protect a kit take and its end marker across a synth re-arm.
- Desktop playback passed switching pages with Loop active and during Capture, returning to Kit 6, Keep and Undo. Both widths passed pattern editing. After queue isolation, the rebuilt worklet passed simultaneous capture, rejection and retry, and two-bar playback of 46 hits with zero peak error. All 10 Groove tests, 8 Mac runtime tests, 35 slider tests and generated capture checks passed.
- Native Groove and realtime safety passed. The [six-kit run](../../reports/kessho-product-cpu-budget-latest.md) averaged 8.16% CPU, peaked at 11.4% and recorded p95 0.229 ms and p99 0.254 ms. The active FX run averaged 10.29% and peaked at 12.45%. Both had zero misses. These are separate runs with different machine loads.
- The Mac app built. The iPad Pro simulator passed [foreground](../../reports/kessho-ios-simulator-foreground-smoke-latest.json) and [background](../../reports/kessho-ios-simulator-background-smoke-latest.json) smoke checks at 48 kHz, including interruption and route changes. The Release AU passed auval and an out-of-process client exercising project recall, MIDI, sample-offset automation, repeated stems, reset and the editor. Simulator buffer duration does not measure physical input latency.
- Snapshot authority, dirty diffs and reference isolation passed on retry. The full pipeline then stopped on the ProductState header size limit. Shortened capture comments and retained the limit.

- The architecture retry passed under the existing header cap. Product WASM smoke and asset freshness passed on ad5ede383d0374c9. The mixed-platform CI run was stopped when the focus changed to the browser. Mac foreground and background smoke checks had already passed.

**15 December scope · Web browser only** — Mac, iPad and host checks were deferred in this phase; see the latest checkpoint for current scope.

The browser retry passed 380px and 1280px Pattern, Keep and Undo. Desktop playback passed Loop across a page switch, Reroll, Print loop, Release, Capture while away for six seconds, return to Kit 6, Keep and Undo. The test opens Timing and verifies that Rate is locked while armed. The take remembers its destination at arm time and reports a rejection even if the kit has switched to Steps. TypeScript, all ten Groove tests and the inactive-kit worklet regression passed. The two-bar replay matched 46 hits with zero peak error.

The lane-count guard passed all six checks. Fresh 380px and 1280px browser captures passed for Global timing, Harmony default and rest, the expanded Brain bank, Drift, Arrange, Voicing and Generate.

**15 December 2026 · Browser interaction and CPU follow-up**

- The four sequencer UI cases passed for Synth and Drums on both Product Core and Web TS. They covered preset round trips, lane controls, Evolve, clock divisions, stopped playheads and restart. This run began before the latest UI changes. Repeat it on the final build.
- The expanded Brain bank previously marked an underlying engine degree as current while a different chord was latched. The current pad now follows the live destination, including after a root change. The 380px and 1280px browser runs passed Shift+Enter, long Space, short Space, Enter to release and the current-pad check.
- The local preset picker skipped the direct-file String Waves bundle. The local factory now uses the startup decoder and preserves modulation and sequencer metadata. The original bundle is unchanged. The bundled preset regression passed. The browser loaded String Waves, checked single-step and Shift keyboard input, release and cancellation, touch or mouse scrubbing, midpoint Keep lock and both phrase controls at both widths. The 35 slider checks passed. A type mismatch between sparse editable modulation maps and sanitized files needs a fresh type check after narrowing the file result.
- Controlled sliders no longer copy every prop update into component state. The browser host reuses the arrangement projection for unchanged source records and the Harmony frame for unchanged musical telemetry. The web Harmony regression observed one resolution over 100 display-only updates and verified invalidation on pool, key, timing, metadata and walk changes. Host reconciliation, production interactions, architecture and running sequencer live updates passed.

**Browser verification follow-up**

- The [nine-page browser comparison](../../reports/kessho-product-page-cpu-comparison-latest.json) passed with zero missed Product Core quanta. Global used 9.966% versus Web TS 52.501%, Synth 36.757% versus 52.537%, Drums 20.200% versus 33.201%. This compares engines, not revisions. The before/after comparison remains inconclusive. The shared inspector was added after this run.
- The seven-width browser matrix passed at 320, 380, 600, 900, 1024, 1280 and 1500px. It verifies the mobile Overview hit targets, changes Mod A to Shape LFO, checks the saved mode and range after switching parts and checks focus on close. [Latest browser captures](m1-baselines/index.md) include Brain, the shared inspector and Preset Morph.
- The bundled preset and metadata regressions pass. A metadata-only correction now creates one stock version and keeps the previous version intact. The browser test loaded String Waves and held 50% with Keep locked.
- Scene compilation now handles stock source changes, sparse patches, part identities, trigger masks and indexed Orbit and Walker settings. The capacity measurement includes String Waves in both directions. The largest fixtures used 721 of 1024 entries and 66 of 128 commands. The audio path allocates no new buffers per transition. The existing 512-command hard limit is unchanged.
- The browser worklet replayed the two trigger patterns in both directions with 1, 1, 4, 4 and 1 audible hits across five windows. The queued 6 → 5 move with modulation retained the independent part's stereo samples. Printed B Evolve first diverged on pass six. Brain passed the five held weights with drift, including exact audio for parts opting out. Both Random modes passed Print, Undo and preset playback.
- The first integrated check exposed two further failures. An inactive nine-event progression draft blocked a transition from the eight-event default. The isolated test showed an out-of-range revision on the audio thread. Prepared playback now leaves inactive drafts with their presets and uses the exact 24-bit revision range accepted by Auto-Cycle. Transitions between different **enabled** authored progressions still require a complete atomic handoff.

- The focused browser regressions passed 34 scene, Journey and morph cases, 35 shared slider cases, three engine-sync tests and the dirty-diff classification checks. The Lead editor's sequence tempo now uses the same slider and numeric input as the other audition controls.

- The combined Harmony and Preset Morph browser run passed at 380px and 1280px. Both held 50% while playing, locked Keep, started Auto-Cycle, moved to 49% and stayed there after selecting Manual. The audio thread reported valid scene revisions 826851 and 1620165 respectively. Reproduce with `KESSHO_HARMONY_ONLY=1 KESSHO_MORPH_CONTROLS=1 KESSHO_MORPH_PLAYBACK=1 KESSHO_SCREENSHOT_DIR=/tmp/kessho-web-final node scripts/m1/capture-ui-baselines.mjs`.

- The integrated web build passed after the WebAssembly rebuild, including the browser audio smoke test, synth playback, runtime asset verification, TypeScript and Vite. Existing Vite warnings cover non-module site bridge scripts and chunks larger than 500 kB. The latest CPU comparison predates the scene changes.

**16 December 2026 · Browser playback and progression changes**

- After rebuilding the browser worklet, all 30 [routing cases](../../reports/kessho-product-web-graph-capture-smoke-selected-latest.json) and 58 live-update checks passed. An earlier routing attempt spanned two different schema versions and was discarded.
- Prepared scenes now store the two authored progressions. A Journey shares the score for each node across transitions. The audio thread validates the complete upload before adoption and switches banks only on install or when the blend crosses 50%. The existing chord clock drives the next note. Ordinary live edits still use the snapshot guard.
- Scene and Journey tests passed 30/30, including the 64-event, eight-note boundary, Follow, Fixed and Auto fields, revision changes and reverse edges. The combined run passed all 36 cases including morph UI coverage. The dirty-diff checks passed. The browser worklet reached A → B → A on successive chord ticks and rejected a missing last voice without replacing the playing scene.
- With the edited progression enabled, the combined Harmony and morph run passed at 380px and 1280px. Both played at 50%, moved to 49% and stayed there in Manual. The separate worklet Journey paused at 40% for two phrase boundaries. The root moved one fifth from D to A while the Fixed chord stayed put. Resume preserved position and root, extended the deadline and applied the E destination's score and drift policy.
- The legacy chord fixture and its saved reload produced exactly the same non-silent samples as the clean preset. No retired keys survived serialization. Two encoder tests still required version 3 after the wire format moved to 4. With the version assertions corrected, all 110 synth checks passed, including the original schema 1 musical-byte comparisons. The Harmony regression, live-note input, preset metadata and bundled preset checks passed. Groove passed 10 tests and replayed 46 role hits with zero peak error.
- The web layout run exposed a mixed Overview height of 1411px on a 380px phone and 942px on desktop. Both mouse and touch kept the last committed range after cancellation and lost pointer capture. The inspector retained its range after switching parts and Random modes. Browser MIDI hardware mapping is unavailable without the input bridge.

- Compact Overview keeps player and sound selection in the row, with the remaining settings available by tapping their label. Narrow rows show numbered groups of triggers. Selecting another group changes the visible controls only. All seven widths passed the layout matrix, including the second trigger page and both Random modes. The panel with the chain and all six mixed rows measured 693px at 380px and 580px at 1280px. The six lane and Overview checks, 35 slider cases and production web build passed.
- The [nine-page browser CPU run](../../reports/kessho-product-page-cpu-comparison-latest.json) recorded zero missed Product Core quanta on every page. Product Core used less CPU than Web TS on all nine. Global used 27.139% vs 49.934%, Synth 39.813% vs 48.703% and Drums 21.624% vs 36.266%. The earlier Global result was 9.966%. This comparison alone cannot establish the impact of a revision.

- With the edited score enabled, Brain and Return passed during playback at 0%, 25%, 50%, 75% and 100% in the browser at 380px and 1280px. Keep was available only at the two endpoints. The final [Overview captures](m1-baselines/index.md) and seven-width check passed, including the Patch page fallback for unavailable MIDI input. The live-note contract and final browser build passed. Vite still warns about chunks over 500 kB.

- The [Global-only repeat](../../reports/kessho-product-page-cpu-global-repeat-2026-12-16.json) measured Product Core at 43.330% and Web TS at 51.847%. Both Product runs reported 12 active voices and zero missed quanta. Their audio RMS differed. Profile a fixed seed and input history before attributing the difference to the changes.

**18 December 2026 · Browser input and playback**

- [Interaction audit and screenshots](browser-input-audit.md). At 380px and 1280px the browser placed a Brain chord, entered a note in two taps, edited two cells together, returned through all three workspaces, undid the two edits and pasted an independent copy. The test checks the switch stays reachable and the keyboard and Close control fit. A phone overflow found during review is fixed.
- The edited progression, Brain, Return, all five held blends and Auto-Cycle passed with playback at both widths. The synth sequencer suite passed 110 tests, sliders 35, Notes edits 6, drum lane guards 6 and drum groove 10.
- Removed large temporary scene and variation bank copies from WebAssembly startup, reset and variation validation. The earlier pad trap did not recur on the initial rerun. The runtime check then needed a Swing readout update and passed after the change. No CPU improvement is inferred from this run.

- The production build and all [four sequencer cases](../../reports/kessho-product-sequencer-ui-parity-latest.json) passed. Layout checks passed at 320, 380, 600, 900, 1024, 1280 and 1500px. The [browser runtime](../../reports/kessho-product-browser-runtime-latest.json) passed in isolation. During a concurrent run, one 250ms window after Swing release showed no ARP audio evidence. The cause remains open. The test now includes per-sample details on failure and keeps the original thresholds.

- [Global playback CPU](../../reports/kessho-product-page-cpu-steady-latest.json). Three sequential runs with `--steady --scenario=global --duration-ms=8000 --warmup-ms=3000` started the browser clock at the same UTC seed time and excluded setup and capture flushing. All produced 384,000 frames with 12 active Product voices. Product browser CPU measured 36.44%, 36.00% and 27.12%, with zero missed quanta. Web TS measured 66.20%, 60.66% and 62.00%. This comparison covers two engines on one revision. Process CPU still varied, so a change across revisions remains unproven.
- The extended Swing probe reproduced a dropout on its own. In a six-pass run the parent stopped at hit 23 while the sequencer step and audio frame continued advancing. The UI test had specified 16 steps while the engine fixture set four. Both now specify four. The test also requires fresh triggers and records a diagnostic trace in `build/synth-arp-timing-failure.json` on prolonged silence.

- The aligned six-pass [runtime rerun](../../reports/kessho-product-browser-runtime-latest.json) passed with 181 live timing samples and fresh parent triggers. Repeat twelve passes to check longer runs.

**18 December · Gesture and timing review**

- [Global CPU comparison](../../reports/kessho-product-page-cpu-before-after-steady-global-latest.md) against 3708d0ae passed on the first three interleaved pairs. The median fell from 44.545% to 39.243% (−11.90% raw, −21.35% normalized against the reference engine). The measurement covered nine seconds of playback per engine after a three-second warmup. This result predates the later shape input, diagnostic and telemetry changes. Reproduce with `node scripts/check-kessho-product-page-cpu-before-after.mjs --steady --scenario=global --baseline-ref=3708d0ae --duration-ms=9000 --warmup-ms=3000`. The current steady mode also parks the parity display timer.
- [Browser input timing](../../reports/kessho-browser-live-note-latency-latest.md) passed 30 key presses and 30 pointer presses each with Lead 1 level modulation off and on. Dispatch p95 was 0.1–0.2 ms. The audio clock advanced at most 5.34 ms at p95 between browser event handling and the first sample above the threshold. This clock advances in blocks and may report zero within a block. Do not compare it with physical input-to-speaker latency. Reproduce with `npm run core:product:browser-live-note-latency`.
- At 380px and 1280px Brain interruption, direct role dragging, Move all, final coordinates, pointer cancellation and lost capture passed. The Groove worklet replayed 46 hits exactly and the desktop browser retained its loop, printed and released it, captured off-page, kept and undid. The chord suite passed 11 tests. The browser also verified tap and drag shape entry, one-step Undo and the Follow → Fixed → Follow round trip.

- The [12-pass browser playback run](../../reports/kessho-product-browser-runtime-latest.json) passed with 283 samples, eight distinct ARP steps and no sampled silence. The test now compares the four-step parent across wraps. Switching 1/16 to 1/32 advanced 7 then 14 steps. Each Swing pass recorded 5–7 new parent triggers. The longer failure has not recurred with the aligned fixture.
- [Two-finger entry](browser-input-audit.md) passed for literal pitches and for a held shape with a root. Both layouts passed the edited progression, Brain, Return, all five blend positions and Auto-Cycle. The integrated browser build, 110 synth sequencer tests, 35 slider tests, 52 Harmony and telemetry tests and the live input regression passed. The Nature test now checks all five Random range parameters on each of the six parts against the engine’s per-slot target IDs.

- The [final paired CPU check](../../reports/kessho-product-page-cpu-before-after-steady-global-synth-drums-latest.md) passed for Global, Synth and Drums. Baseline 3708d0ae and the edited browser app ran in three interleaved pairs with no retries. Each current Product capture rendered 432,000 frames with zero missed quanta. The Nature runtime regression also passed with all 30 Random slot targets.

| Browser page | Baseline CPU | Current CPU | Relative change | Change normalized to Web TS |
| --- | ---: | ---: | ---: | ---: |
| Global | 44.523% | 43.439% | −2.44% | −1.89% |
| Synth | 50.040% | 45.398% | −9.28% | +12.42% |
| Drums | 27.887% | 20.812% | −25.37% | −24.65% |

These are median browser process CPU values during playback. Synth used less CPU in the current build, while the reference engine improved by more. The normalized Synth result warrants monitoring. The aggregate gate requires corroboration by the raw measurement. This pass used passive probe output in both revisions and supersedes the earlier Global-only figure.

Reproduce with `node scripts/check-kessho-product-page-cpu-before-after.mjs --steady --scenario=global --scenario=synth --scenario=drums --baseline-ref=3708d0ae --duration-ms=9000 --warmup-ms=3000`.

The integrated sequencer suite for this earlier checkpoint passed all four cases, covering Synth and Drums on both Product Core and Web TS. The checks include switching parts, timing edits, preset reloads, Evolve and transport restart. The final layout matrix passed at 320, 380, 600, 900, 1024, 1280 and 1500px.

**19 December 2026 · Browser playback and direct placement**

- [Brain placement and Notes playback](browser-input-audit.md) passed at 320px, 380px and 1280px. One tap places a held chord into the selected part and opens that editor. One Undo restores the whole selection. Switching pages without Place preserved the existing notes. The session check rejected stale placements after an interrupted navigation, preset change, part change, variation change or selection change.
- A dashed Notes cell has content on an inactive trigger. A single action enables the selected steps when the mapping is one-to-one. Hits and shared cells keep their existing rhythm controls. The browser followed cells 2 and 3 while cell 5 stayed selected, cleared the marker on mute and stop, and restored it on playback.
- The shipping web processor ran a 60 BPM, 48 kHz A → B → A fixture. The first changed stereo samples against the muted controls were 9,000, 37,500 and 45,000, exactly the expected early, late and early-handoff onsets. A rejected candidate left the last attack unchanged. The wrap reset the marker. Only three variation messages were sent across 830 visual updates. Run `node --import tsx scripts/test-synth-variation-playback.mjs`.
- The [sustained modulation comparison](../../reports/kessho-product-page-cpu-before-after-steady-synth-walk-latest.md) passed all three interleaved pairs against 3708d0ae without retries. Median Product CPU fell from 48.656% to 44.277% (−9.00%, −3.02% normalized to Web TS). Each Product capture rendered 432,000 frames with no missed quanta. Lead 1 level changed 91 times across about 8.96 seconds in each Product run. This measurement predates the shared Drums playback hook, variation message reduction and direct Brain shortcut. Reproduce with `node scripts/check-kessho-product-page-cpu-before-after.mjs --steady --scenario=synth-walk --baseline-ref=3708d0ae --duration-ms=9000 --warmup-ms=3000`.

- Browser verification for this checkpoint passed all four sequencer cases across Product Core and Web TS, 113 Synth tests, 10 Groove tests and a 46-hit Groove replay with zero peak error. The layout matrix passed at seven widths from 320px to 1500px. The production build passed with existing warnings for the point-cloud bridge scripts and large bundles.

**20 December 2026 · Browser recording and Print**

- [Record, Print and review](browser-input-audit.md#record-and-print) passed in Chromium at 320px, 380px and 1280px. A fresh start kept the armed part. Touch and computer keys recorded C4 into B and replaced it with E4. After a visit to Harmony, Undo restored C4. Discard left it intact.
- String Waves printed part 5 while Harmony was open and part 6 while Drums was open. The browser observed the playing B marker and Notes playhead. Phone Undo restored both generators at their musical boundaries. Desktop copied a printed cell on each part, saved a new local preset and reopened the encoded state. The route checks found Pad 1 and Lead 1 with the original generator modes. The long query used a local app shell. Deployed URL limits and physical output were not tested.
- Clock-only updates reach the meter without rendering the editor. The production build passed with existing site bridge and chunk-size warnings. The 118 Synth, 10 Groove, 35 slider and six lane-count tests passed along with Harmony architecture, drum transport policy and the 46-hit Groove replay.
- The [first six-part run](../../reports/kessho-browser-live-note-latency-six-parts-first.md) measured 0.2 ms p95 keyboard and pointer dispatch in both conditions. Window-average rendering cost at p95 was 18.75% of the block budget with level modulation off and 11.719% with Walk. One block exceeded its budget with modulation off. Walk reported zero overruns. Run `KESSHO_LATENCY_SIX_PARTS=1 KESSHO_LATENCY_SAMPLES=30 node scripts/check-kessho-browser-live-note-latency.mjs`.

**20 December 2026 · Browser timing, migrated playback and direct input**

- Reproduced a print losing the first two of four attacks when the count-in sped up. The worklet now keeps the start in beats, tracks changes of rate and reuses clock storage on ordinary blocks. The shipping WASM transport passed 60 → 120 → 60 and 60 → 30 → 60 BPM with tap events placed one sample either side of the boundaries. Both retained the first and last in-window attacks, excluded the others and used the new rate for gates. Generated Chords, Notes and simultaneous kit capture passed separately.
- The [earlier repeat](../../reports/kessho-browser-live-note-latency-six-parts-repeat.md) had one overrun with modulation off, zero with Walk and 0.2–0.3 ms p95 dispatch. The first two runs set the BPM value but left the phrase clock in seconds. Their nominal 120 BPM labels were unverified. The revised fixture uses six explicit Steps parts and asserts the reported BPM. It counts each completed render window once.
- With [six active parts](../../reports/kessho-browser-live-note-latency-six-parts-latest.md) at 120 BPM, dispatch p95 was 0.2 ms across keyboard and pointer, 60 of each per condition. Render window averages at p95 were 18.75% of the callback budget with modulation off and 15% with Walk. No block exceeded its budget. The [live take](../../reports/kessho-browser-live-note-latency-tempo-take-latest.md) also passed through 120 → 90 → 144 BPM with a 16-beat draft and no overflow in each condition. These measure input dispatch and processor time. Device buffering and physical latency require separate checks.
- String Waves at the same UTC hour opened on E Major Pentatonic in both engines. Product Core previously played 64, 68, 73, 80 from a generic preview. Its automatic start now uses the scheduler’s generated pitches 40, 42, 44, 47. Both engines retained the same two part IDs, dropped the retired fields and dispatched Chords to Pad 1 and Notes to Lead 1. This checks the opening chord and real generator routes. Individual random pitches can diverge. Run `KESSHO_MIGRATION_FLOW=1 node scripts/m1/capture-ui-baselines.mjs`.
- The desktop retry passed the full String Waves print, edit, Save As and share reload flow. Mouse and touch passed [direct copy and selection](browser-input-audit.md) at 320px, 380px and 1280px, including cancellation, an independent edit of the copy, Undo and a round trip through Harmony.

- [Recording preview](browser-input-audit.md#record-and-print) passed at 320px, 380px and 1280px. Each line in the preview corresponds to one captured note. An empty Overview take left the Keep button disabled. Again recorded Part 2, the take finished while Harmony was open, Keep wrote B and Undo in Part restored A. Both generator prints, phone Undo, desktop editing, Save As and share reload passed. The hook tests verify that clock, generated note and held-key updates reach the meter without rendering the editor.
- The [six-part preview run](../../reports/kessho-browser-live-note-latency-tempo-take-latest.md) measured 0.2 ms p95 dispatch for each input method in both conditions. Window-average rendering cost at p95 was 18.75% of budget with modulation off and with Walk. Both recorded 16 beats without overflow or a missed block. The production build, 118 Synth tests, Harmony architecture and six lane guards passed. Existing site bridge and bundle-size warnings remain.

- The final [Synth browser suite](../../reports/kessho-product-sequencer-ui-parity-selected-latest.json) passed on both Product Core and Web TS, including clock edits, playheads, keyboards, Evolve and preset round trips. Reproduce with `KESSHO_SEQUENCER_UI_CASE_TIMEOUT_MS=400000 npm run core:product:sequencer-ui -- --tab=synth`. The two Drum cases passed on the earlier revision.

- The final layout matrix passed at seven widths from 320px to 1500px, including touch and mouse interactions and the Random inspector.

**21 December 2026 · Current working tree verification**

- On `m4-part-overview` (base `3708d0ae`), `npm run core:product:wasm` passed. A playing move from part 6 to 5 preserved queued B, the unaffected seven-step part’s phase and hit counts, and both stereo channels sample for sample with two modulation ranges active. Printed variation B first changed rendered sound on pass six; earlier passes matched. The shipping asset check reported version `579f2a92d2bd7ef3`.
- Fresh native `core:product:sequencer` passed. Its move case preserved a pending ratchet and stable owner; its printed Evolve case preserved all 48 attacks, pitches and A timing while B evolved at its own interval. `test:m1-arrangement-statistics` passed four 256-phrase cases against the archived baseline: 1,536 chord and 642 lead note-ons with both generators, with independent Chords, Notes and BPM controls. This does not audit the current user or cloud library.
- The 118 Synth cases, eight Mac bridge simulation cases, six Overview/lane-count cases, Drum transport policy, Harmony architecture and realtime-safety scan of 284 functions passed. The Mac bridge simulation is not an installed app test. The complete Product CI report is still from the interrupted earlier run.

- Both current [Drum browser cases](../../reports/kessho-product-sequencer-ui-parity-drums-2026-12-21.json) passed: Product Core and Web TS retained preset state, stopped and running Evolve, division and moving or frozen playheads. The earlier Synth-only report is unchanged. This selected Drum run is not the final integrated CI report.

- A reference-path reproduction using the existing division setters moved all five unedited lanes: Synth reset them to zero and Drums reset them to the new grid boundary. The correction limits rescheduling to the edited lanes and preserves each other Drum lane’s pending visual timer. Product Core is unchanged. On 22 December the full Synth suite passed 119 cases, including exact unaffected schedules on both reference schedulers, and TypeScript passed. The [real Web TS Drum browser case](../../reports/kessho-product-sequencer-ui-parity-web-ts-drum-clock-2026-12-22.json) passed live division cadence, preset recall, Evolve, playhead freeze and restart. This is a selected browser run, not the integrated CI matrix. A separate 22 December change makes the Web TS Drum first-join, unmute and division-rejoin code use each kit’s resolved Beat/Join, falling back through the existing group defaults on Inherit. The real scheduler entry points in the regression placed Kit 6 on the Global triplet grid while leaving five unrelated cursors and their pending indicators unchanged; the 119-test suite and strict TypeScript passed again. A follow-up on 22 December isolated direct Beat/Join edits in Web TS Steps and Drum playback. The checks kept already queued attacks, prevented an older Bar request from overriding a newer Grid request, and kept unrelated and pinned parts on their existing clock when a family default changed. Pending unmute is recalculated only for the changed part. The 119-test suite and strict TypeScript passed; the [selected desktop browser verification](../../reports/kessho-web-ts-direct-part-timing-2026-12-22.json) also passed. Grid → Bar yielded zero playhead transitions on both pages during the observation window; switching back to Grid yielded six transitions on each without toggling transport. Installed-device verification remains open.

- The first 22 December integrated CI passed the production build and schema before a workflow assertion looked for the browser preview command in its old file. The repaired workflow checks the imported helper and triggers on the reference timing paths. The subsequent [bounded integrated CI](../../reports/kessho-product-ci-timebox-2026-12-22.json) passed 66 checks. The browser case in progress was closed by the supervision window; the remaining CPU and final gates did not run. The later Groove ownership change is separately verified by the exact regression and worklet checks above.

- The later [22 December integrated rerun](../../reports/kessho-product-ci-interrupted-2026-12-22.json), including the Groove ownership fix, recorded 72 of 76 official checks passed and no reported failure before the one-hour supervision window closed during the paired CPU comparison. All four current browser cases passed, as did browser runtime and CPU/heap budgets with zero missed quanta. The report's running status is the stopped process's last checkpoint, not a completed result. The CI runner now explicitly regenerates the separate page CPU report required by the final gate.
- The new [standalone browser CPU report](../../reports/kessho-product-page-cpu-comparison-latest.json) passed all nine pages, and the [module CPU](../../reports/kessho-product-module-cpu-latest.json) and [17 CPU scenarios](../../reports/kessho-product-cpu-scenarios-latest.json) passed separately. These independent software/browser results did not substitute for the paired comparison or final integrated CI.

- The [complete 22 December integrated CI](../../reports/kessho-product-ci-integrated-2026-12-22.json) exited successfully with 77/77 recorded steps and zero failures, including the full four-case browser matrix, native sequencer/Harmony suites, final validator and the current standalone CPU/heap, nine-page, module and 17-scenario gates. In this run Product versus Web TS browser-process CPU was 45.159% vs 57.477% on Global, 49.389% vs 61.271% on Synth and 24.080% vs 39.199% on Drums. The [paired before/after report](../../reports/kessho-product-page-cpu-before-after-latest.json) is **inconclusive**: its permitted repeat still had an outlying old-baseline Drums sample in both engines. The [final validator](../../reports/kessho-product-default-gate-v3-latest.json) allows this neutral result for CI, but emitted `defaultPromotionReady: false`. This is not a comparative CPU or installed-device pass.

- The current arm64 Mac application packaged successfully with byte-identical tested Product Core WASM. A [normal local Mac app smoke](../../reports/kessho-macos-integrated-ui-2026-12-22.json), using an isolated ad-hoc bundle and no diagnostic flags, verified Synth and Global, the 48 kHz built-in route, Start and Stop, and Brain latching C#m during playback. Return cleared the latch without stopping the running transport. This is visible installed-app behavior, not an audio loopback, physical latency, full part-move timing or distribution test.

- The [focused steady Drums check](../../reports/kessho-product-page-cpu-before-after-steady-drums-latest.json) passed against 3708d0ae with three accepted measurements per phase and no retry. Every Product run produced 576,000 frames over an exact 12-second capture with zero missed quanta. Median browser CPU fell from 27.317% to 21.126% (−22.67% raw, −21.32% normalized against Web TS). This constrains the earlier old-baseline Drums ambiguity under steady playback; the nine-page default comparative gate remains inconclusive.

- The [eight remaining steady pages](../../reports/kessho-product-page-cpu-before-after-steady-global-synth-earth-granular-delay-reverb-texture-routing-latest.json) produced a valid three-before/three-after set. All 48 Product captures rendered 576,000 frames with no missed quanta. Global, Synth, Earth, Delay, Texture and Routing passed. **Granular regressed** (+3.19% raw, +4.77% normalized) and **Reverb regressed** (+10.10% raw, +3.82% normalized). These are corroborated measurements, not the inconclusive default report. With the separately passed Drums check, seven of nine steady pages passed. The official CI result and its promotion status remain unchanged.

- Direct effect-page and DSP files were unchanged against the baseline. A diagnostic Chrome main-thread trace found less current browser-main work on both pages; as profiling changes timing, it does not overturn the unprofiled comparison. One [exact unprofiled repeat](../../reports/kessho-product-page-cpu-before-after-steady-granular-reverb-latest.json) accepted all three runs per phase. Granular passed at +2.64% raw with +4.49% normalized, which is below the gate’s required raw threshold; preserve its earlier +3.19% result. Reverb's raw median again rose about 10%, but its individual normalized pairs disagree, so it remains inconclusive, not fixed. No audio, scheduler or threshold changes were made to hide this result.

- The [normal Mac generator print flow](../../reports/kessho-macos-integrated-print-2026-12-22.json) passed on the same isolated ad-hoc app and public String Waves v17. Part 6 (Random Notes routed to Lead 1) captured 16 beats to empty B while Harmony was visible. Keep placed B3 in Notes cell 7 of the B Steps variation; Undo restored Random Notes and the Lead 1 route without stopping playback. This covers the installed Print/Undo path, not edited Steps save/reload or audio-loopback timing.

- The [normal Mac Groove and Loop flow](../../reports/kessho-macos-integrated-groove-2026-12-22.json) passed on isolated Kit 6 with one-bar playback. A frozen loop survived visiting Harmony while transport ran. Print loop opened a 16-step review with 11 hits. Discard left the loop frozen; Release returned to live generation without stopping transport. Stop and clean app quit passed. This does not measure rendered sample equivalence or physical input latency.

- An [instrumented Reverb diagnostic](../../reports/kessho-reverb-shared-render-diagnostic-2026-12-22.json) captured 432,000 audible frames in each of eight warm cases. Current worklet cost rose 2.5–5.2% with Reverb and Spectral Freeze active and 9.0–17.1% with those processors off. The wet whole-browser totals fell under instrumentation. One over-budget block occurred in a baseline dry case; none were observed in the four current captures. This does not isolate a Reverb DSP defect, and does not replace the inconclusive uninstrumented before/after gate. An [independent weighting and timer audit](../../reports/kessho-reverb-timing-audit-2026-12-22.json) confirms the dry path increase is larger regardless of differing telemetry-window lengths. The peaks were quantized to 1 ms against a 2.67 ms block budget, so this timer cannot attribute cost to one renderer substage.

- The [acceptance evidence index](acceptance-evidence-2026-12-22.md) maps Harmony 1–21 and Groove 1–10 to the checks in hand and the open boundaries. A fresh actual Groove browser run passed 380px and 1280px for role and group dragging, touch target size, triplet Pattern Print, Keep and Undo. Confirmed from the exact packaged Mac executable and UI that normal playback and Print used the native-backed app path, independently of the web screenshot run.

- A [real pre-migration/current String Waves A/B](../../reports/kessho-string-waves-listening-2026-12-22.json) captured over 82 seconds per build from the exact same bundled preset and normal browser transport, same seed window, without gain processing. Measured −31.4 vs −31.0 LUFS, no clipping. The listening material exists, but no subjective listening verdict or physical-device comparison is claimed.

- The [current iPad-compatible iOS 26.2 SDK build](../../reports/kessho-ios-current-sdk-build-2026-12-22.json) passed with exact current WASM and packaged UI. The arm64 simulator app contains both phone and iPad device families, and its 1,741 files are sealed. This was build-only, with no simulator boot, install or test. Reuse this exact app for the next eligible iPad run rather than rebuilding unnecessarily.

- A [normal Mac live-tempo Print](../../reports/kessho-macos-integrated-tempo-print-2026-12-22.json) on String Waves Part 6 verified the authored 16-beat draft remained active during a genuine BPM edit. Effective tempo was 73.0 at 57% progress, 73.0 just after the request at 62%, and 81.0 at 96%. The complete draft contained four notes, then Discard/Stop/Quit passed. No preset, output or host state was written.

- The [Apple AU host probe](../../reports/kessho-au-host-stems-2026-12-22.json) passed on current unchanged production code. The actual Audio Unit followed 120 → 96 BPM, explicit backward 7/8 seek and implicit forward seek at the expected beat/sample positions; pulling a second output at the same timestamp did not advance transport. Five real dry stems and Master carried the expected audio, with no dry cross-stem bleed at the measured threshold; repeated stem reads matched bit-for-bit. This did not open Logic or record actual stems. Piano, Earth and Sample 2 are published as slots but lack the current AU asset/input path.

- The subsequent [real Logic recording](../../reports/kessho-logic-stem-recording-2026-12-22.json) passed actual separate routed recording for Pad 1, Lead 1 and Drums twice. Logic imported the test tempo map, identified the actual AU as 10 stereo outputs and recorded separate private audio tracks over 120 → 96 BPM and 4/4 → 7/8; seeking backward to bar 3 re-recorded all three. The first generated Drum note stayed 3/4 of a beat into both takes. The Lead starts at the correct project position in both takes: the first file includes 96,000 frames of count-in ahead of Logic’s native Region cue, and the seek take starts at project sample 216,000 on D4. Generated Drum peaks repeat at the 24,000/30,000-frame intervals expected at 120/96 BPM. All six WAVs are sealed. This first test left Pad 2/Lead 2 and the three unwired sample-based buses open; they are covered by the subsequent eight-stem result. The private registration was removed after Logic closed.

- A [private AU candidate](../../reports/kessho-au-eight-stems-native-host-2026-12-22.json) adds the actual three missing source paths and passed the bundled Apple host test for independent output on all eight, original transport checks, and compatible AU state. Native local decoding of all 129 current Oggs and 129 MP3 companions also passed. This earlier probe was host-only evidence. The following Logic result used the same product code.

- [Actual Logic eight-stem recording](../../reports/kessho-logic-eight-stems-2026-12-22.json) on the adopted AU passed. Logic recorded Pad 1/2, Lead 1/2, Drums, Piano, Earth and Sample 2 to eight distinct tracks in one 73.06-second take with 120 → 96 BPM and 4/4 → 7/8. All eight stereo 48 kHz/24-bit files contain independently verified audio. The bar-3 seek take starts at project sample 216,000 on D4 and places the first drum hit at 22,500 samples, keeping the same three-quarter-beat position as 18,000 samples at 120 BPM. That take has audio only on the four inputs deliberately played. The private Apple AU check passed; nine narrowly scoped local AU source files were adopted after full 572-file readback. This is not VST3, a physical-latency measurement or the remaining iPad timing check.

**23 December 2026 · Post-morph integrated verification**

- The [fresh integrated Product CI and promotion gates](../../reports/kessho-product-ci-post-morph-2026-12-23.json) passed all 77 checks. Synth and Drums passed on both Product Core and Web TS; the nine-page paired CPU comparison passed after its built-in quality retry, with no inconclusive pages. Median raw Product CPU fell 4.95%; the largest increase was 1.70%, below the 3% threshold. Active FX rendered at p95 0.216 ms with no missed blocks on the test Mac. The official build reproduced the exact locally verified WASM bytes; no deployment took place.
- The [current iPad mini Simulator runtime](../../reports/kessho-ipados-current-runtime-2026-12-23.json) passed real foreground and background audio rendering, route/interruption checks and normal app startup. Each audio run rendered 8,192 nonzero frames. The disposable device was removed; all 59 existing Simulators were preserved.
- This integrated run preceded the later installed Steps and broader preset checks below. The earlier real Logic AU tempo, seek and eight-stem take remains separate host evidence.

**23 December 2026 · Printed Sequence save and cold recall**

- The [locally adopted sequence persistence repair](../../reports/kessho-printed-sequence-recall-2026-12-23.json) saves the selected printed variation, rather than the old backing Euclidean lane. The real Web and normal Mac app both restored Steps 1, 8, 9, 12 and 16 and the 1/16-triplet clock after a cold reopen. The Mac first showed the old 1/8 pattern, then the named preset restored the edit and played Variation A; independent on-disk readback confirmed private visibility and 32 stored cells. Web verified B and the destination route were unchanged.
- Unconfigured builds now list local preset saves and label them as local. Shared cloud mode is unchanged when configured. The targeted checks passed strict TypeScript, all 35 focused tests and the current-schema regression. The earlier 77-step result and its comparative CPU figures remain prior-revision evidence until the final integrated run on this repair.

**23 December 2026 · Nature Waves migration and iPad live variations**

- The [Waves and iPad verification](../../reports/kessho-waves-nature-and-ipad-variation-2026-12-23.json) uses the Nature mixer only: the parent and the Waves child each scale the dry signal and its shared sends. A real bundled-sample render through the shipping Worklet/WASM measured exact half gain on the dry, Reverb, Delay A, Delay B and Granular taps when either gain was halved. Parent Off yielded zero on all monitored taps; the old Waves taps stayed zero even with stale parameters injected into the input. This is measured software audio, not physical-device or AirPlay listening.
- The standalone legacy Waves node is gone. Older Waves-only presets migrate their controls and sends into Nature on load; canonical controls win over old duplicates. Preset source records were not overwritten. Twelve current records passed actual decoder and replay checks; **Static frequencies** still lacks a verifiable source export. The production web layout and effects picker passed at 380px and desktop.
- The iPad Simulator normal app restored saved Steps after a cold launch. On the exact later build, actual app audio start and the Synth-local A → B playback handoff both passed: B used its independent edit and retained the source and running transport; A retained its 1/16-triplet clock. The same test did not verify Groove because its later fixture opened the separate Part Timing instead of the Groove drawer. The device was removed and the original 59 records preserved. No new physical-device measurements were taken.

- The [Current library and iPad Groove](../../reports/kessho-current-preset-and-ipad-groove-2026-12-23.json) closes the named-record data audit: original Static frequencies v1 is public Factory/Stock, passed the exact production decoder, and all eight payloads and six child references were returned by the real read endpoints. No active Journey/reference blocks deletion. The live browser still displayed a load error from the same preset-management surface. No preset was deleted or altered.
- The subsequent exact iPad Finder-free hosted test still did not complete the entire Groove Loop/Print/Release workflow. Normal macOS and browser passes remain separate evidence; the iPad gate stays open.

**Next action** — Finish installed-device timing and the remaining iPad Print/Discard/Release check where the device is available. The final integrated Product CI is an end-only gate on the adopted source. Physical input-to-output latency and device listening remain separate. The Logic AU tempo, seeks and eight separate recorded engines remain verified. No deployment has occurred.
