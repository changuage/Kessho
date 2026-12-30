# Creative FX Studio launch checklist

The integrated Preview begins at published e7a77d5c, whose exact tree matches the base of sync/creative-fx-20261229 at 06a484be. All 59 recovered Studio worktree paths were integrated with the functional parity repairs, preserving the already-published Texture artwork and two-slot Earth editor with seeded Nature timing. Keep comparison builds available separately until the user finishes listening tests. Production stays unchanged.

Use Kessho-Studio-Studies.html and Kessho-Presets-In-Context.html as visual references. The following decisions supersede prototype defaults. The demo data and simulated loaders do not belong in the app.

Checked items in P0 and P1 indicate implementation in the preview branch. P2 tracks acceptance separately. Live device and listening checks remain open.

## P0 — Common workspace and controls

- [x] Keep Studio layout as the normal Creative FX surface, with a playable fresh session on the new engines. Hide layout experiments, everyday renderer selectors and preview branding; retain a secondary stopped-only Original/Studio compatibility handoff for existing presets. Keep real preparation errors and show the storage destination in Save.
- [x] Use one stable header with a functional global preset selector, project transport, BPM, record, views, theme and help. Remove the decorative flake, standalone preset title, footer and user-facing diagnostics. Preserve the separate Simple view.
- [x] Keep Global's live Snapshot and Master Output. Remove the read-only Routing Architecture duplicate. Patch owns Nodes and Matrix.
- [x] Detect legacy effect architecture on load and distinguish it from intentional bypass. Preserve existing Original Delay and Erosion editing and audition. Show explicit Set up Studio where applicable; keep sends, dry audio and original preset intact. Never silently convert a legacy engine or its neighbor.
- [x] Use slider B with label and tabular value above the rail, a small paper seed, clear dual handles, blue Mod A and ochre Mod B. Preserve keyboard, touch, numeric entry, modulation and MIDI. Remove decorative dots.
- [x] Unify L1 engine, L2 kit, L3 source and L4 state preset controls across screens. Use the current name, chevron and outlined Save icon. No quick arrows. Preserve Snowflake search, sort, families, variants, State and Journey tabs, ratings, pools, file operations and recovery. Keep management secondary.
- [x] In the browser, name and play audition, disclosure expands, only the load arrow commits. Isolate preview from live output and unsaved edits. Fade on interruption, stop and close. Use a single dry wooden ping for delay and reverb, a sustained sound for granular, a broad-spectrum loop for texture and relevant instrument sounds for other engines.
- [x] Name the save destination and scope. Default to a new copy, retain versions for owned presets and protect stock. Preserve notes, tags, slider ranges and assignments. Verify persistence after reload.

## P1 — Individual editors

- [ ] Standardize cream and midnight themes, typography, gutters, controls, switches, A/B morphs and overlays. Include load/save, pool, rating, MIDI, routing, slider, help, Journey, errors and destructive confirmations. Replace native prompts. Preserve focus and dismissal on keyboard and touch.
- [x] Lead B uses a dedicated sheet for both leads. Retain all FM operators, tone, envelopes, audition, compare, slot switching, revert, apply, overwrite and save copy.
- [x] Motion A uses filled paper profiles with a moving seed in both modulation inspectors. Show free and linked motion, accurate cycle timing, held trigger steps and reduced motion.
- [x] Align Synth and Drums local transport, mute/solo and sequencing without duplicating project tempo. Preserve Walker, Orbit, Random, Pattern, keys, Flux, print and recording.
- [x] Align Delay styling, rename local Journey to Auto Morph, separate test strikes from playback and prevent silent changes to project clock mode. Preserve both engines and the shared pitch transition policy.
- [x] Preserve Earth's two assignable Nature slots, accurate slice visualization and family sends. Label the reverb send consistently. Preserve interactive Granular, Reverb and Texture graphics, paired processors and their detailed controls.
- [x] Harmonize Journey, Snowflake and Visualizer navigation and dialogs.

## P2 — Verification

- [x] Run TypeScript, production build, slider regression, Creative FX tests and focused interaction tests. Document exact results and unresolved failures.
- [x] Verify real desktop, tablet-width and phone-width Chromium in both themes, with keyboard, touch-enabled contexts, reduced-motion seed behavior, navigation, scoped Global/Patch popup contrast and fit. All 15 strict stages per width passed.
- [ ] Complete physical Safari/iPad and broader all-dialog accessibility checks, including auxiliary popups and long-name edge cases.
- [x] Test scoped real audio, ordinary Stop/Resume, preview isolation/cancellation, saved reload, legacy effect compatibility, Patch routing/contrast, modulation, Lead note/sequence audition and sequencer playback/Print. Verify tested original presets are unchanged.
- [ ] Extend listening/device and sample-heavy library stress coverage separately.

## Checkpoint — 30 December 2026

The integrated Creative FX Preview uses Studio for genuinely fresh sessions, with an authored Random Chords Seq 2 assigned to Pad 1 so that first Play is audible. Explicit supplied or recalled states retain their authored generators. Original effects remain editable and independently auditionable. The Preview library saves on this device, not the production cloud library. Production and earlier comparison deployments are unchanged.

The Save sheet defaults to a copy. The local store also checks for stock name collisions immediately before writing. The header refreshes when a local entry changes. Both palettes are implemented. The actual three-width stock browser regression passed Save Copy, reload, exact recall, factory preservation and dual Snowflake keyboard steps. The comprehensive all-dialog/accessibility checklist is kept separate from these scoped verified results.

### Audition behavior

- Clicking the name or play control starts a separate worklet. The load arrow applies the preset. Switching previews fades and cancels the previous one.
- Journey auditions the first referenced state available in the catalog. A manual state without a running sequence or Earth layer gets a short trigger on an enabled source.
- Complete drum and synth patterns use a private lane. A synth variation that depends on its original lane reports that dependency.
- Sample and soundscape transfers are limited to two at a time. Live testing with large sample libraries remains open.

### Automated results

| Check | Result |
| --- | --- |
| TypeScript, Vite production build, git diff whitespace check | Passed. Vite warned about chunks over 500 kB. |
| Studio | 20 passed plus the preview render and storage checks |
| Slider system | 35 passed |
| Creative FX | 26 passed |
| Creative FX integration | 76 passed plus the audio harnesses |
| Sequencers, preset sync and load fades | 91 passed with a Node loader that ignores CSS imports |
| Preset commands and soft delete | 20 passed |
| Preset metadata | Passed |

Suites overlap. The product worklet and existing WASM binary rendered all 18 Studio Reverb voices with measurable tails. All eight Texture processor previews changed the test signal. Changing Saturator tone also changed the render. The integration checks included 21 Texture modes and source routing.

Disposable local storage verified a rejected same-name stock write, two versions of a user copy, and an unchanged original. A simulated Web Audio host verified cancellation, fade scheduling and suppression of stale events. These checks do not measure perceived loudness, clicks or playback stability on a device.

### Integrated functional QA

The subsequent integration reruns passed final TypeScript, Vite, 164 Synth/sequencer tests, 45 functional-parity tests and the running-host gate, 20 Studio source tests plus actual wet render and storage regressions, exact preset compatibility and native WASM/variation/runtime assets. The two original transport groups and all restored Drum editing workflows passed actual desktop/phone tests. The six actual Synth Print workflows on the final host preserve notes and prior banks, including real attack-linked visual feedback and exact saved replay/Undo. See `docs/product-core/kessho-functional-parity.md` for the detailed regression contract and invocation paths. Final exact Studio browser acceptance passed 15 stages at each of desktop, tablet and phone widths (45 total), including repeat Stop with genuinely stale native data, acknowledged resume with positive changing audio, both Lead slots/tabs and isolated direct note/sequence, all nine tabs and both palettes. No measured external request, page/worklet error or horizontal overflow.

### Open acceptance checks

The earlier blocked browser environment has been superseded by genuine isolated Chromium runs. The stock workflow, transport, Earth, Drum, Texture, original effects and Studio tests exercise normal controls and actual audio-thread evidence. Keep physical iPhone/iPad Safari, subjective listening and broader accessibility checks (including every auxiliary dialog and sample-heavy library) open. The optional native Auto-Stop timer has a preexisting UI state-projection limitation when the timer expires; ordinary manual Stop/Play is tested separately. Run `npm run check:preview-preset-workflow -- --url=http://127.0.0.1:4173/` on a disposable locally served Preview; WebKit is an additional separate device/runtime check.
