# Functional parity after the Creative FX interface refresh

This acceptance contract is for the isolated Creative FX Preview, not a claim that physical devices or all artistic presets have been verified. New artwork and original controls must coexist. Source unit tests are necessary but are not a substitute for real browser interaction and accepted audio-thread state.

## Transport ownership

- Global Play and Stop control the transport clock, not the authored Drum and Pattern/Walker/Orbit group masters. Global Stop must not rewrite either master, sequence lane, selected sound, or stored preset. A later Global Play resumes the user's arrangement. Explicit local group Stop still disarms that group only.
- An armed local group may resume global clock without enabling muted lanes. Passive editing while globally stopped must not start audio. When both groups are off, Global Play must respect both choices. Independent Random lanes are unchanged. A stored master boolean is not a transport-start command: the host may enter the legacy compatibility start path only when an explicit trigger-critical group-start commit owns a newly armed master.
- The original stock String Waves can legitimately have Pattern and Drum groups off. The empty new Studio previously suppressed automatic String Waves loading without providing any sound generator; first Play was genuinely silent. A fresh-only default now starts the existing Random Chords editor on Seq 2 assigned to Pad 1, without arming the Pattern or Drum group or changing part identities. Existing explicit URL states and preset loads bypass this initializer. Ordinary fresh Play, explicit stock recall, repeated Stop/Play, separate local stop, saved arrangement and reload require actual audio-thread evidence. Audible sequencer allocations and native hit/step telemetry, plus the accepted runtime-start snapshot before START, distinguish real Play from an animated button.
- Shared header tempo is the project authority; do not introduce a second divergent Synth tempo.
- A completed host Stop owns the visible running state. A suspended renderer can repeat its last pre-STOP native telemetry frame; that observational raw data is not fabricated as a fresh receipt, and cannot reassert playing. Resume requires the actual audio-thread accepted runtime-start snapshot with transport stopped, then START. The optional native timer expiry has a separately identified preexisting UI-state limitation; do not conflate it with ordinary Play/Stop.

## Restored Drum workflows

- Steps, Flux, and original Groove are distinct authoring/player choices. Existing Groove kit versions retain their original settings and mode on recall instead of a hidden conversion. Groove recording/Take and original Evolution settings, reset and dice remain available. Drum Probability, Ratchet and Condition now use the same explicit host enable events as Synth; disabled values remain authored but do not sound. Native callbacks and home payloads cover all six visible slots, including retained Synth pitch mode/root/scale on slots 5 and 6. Manual Dice captures a new Reset home as in the original implementation.
- Flux print requires choosing a destination and explicitly resolving occupied Steps. Preview, cancellation, replacement and Undo must not change unrelated kits or discard their projected lane data. Printed lane snapshots include the original step overrides and settings needed for full recall.

## Restored FX workflows

- Original Delay A/B can be recalled, edited and saved without silently converting the other engine to Creative Studio. Explicit renderer changes have an intentional stopped handoff. The current Studio remains available. Original compatibility remains a secondary disclosure, not an ordinary Studio renderer selector.
- Original Texture has the full 30-cell Erosion modulation matrix. Stereo model controls remain explicit and supported; legacy controls are not advertised on incompatible renderers. The Dynamics Bus has a group switch, independently of leaf/section power. Original is a secondary stopped compatibility action; fresh Studio stays on its new renderer.
- Verify original parameter changes actually reach native worklet events and output, while an unchanged neighboring renderer remains unchanged. Preserve Creative FX graph routing, morphing and asset contracts from the previous release.

## Earth and the current Studio controls

- Preserve the latest published Earth artwork, all six Water layers, two freely assignable Nature slots and both insect voices, their own editors and the 15 family/individual level controls. Slots 3/4 remain stored and supported but intentionally hidden. The original Water model, including shared setup/morph and the seven Density Loop controls, remains reachable; a family power switch must not discard the enabled child configuration. The seeded Nature timeline must react to duration and density rather than draw a decorative animation.
- The current shared header, paper slider controls, State/Journey selector and L1–L4 preset browsing came from the owner’s latest separate Studio unification. Keep the approved Texture art and original Earth timeline while integrating those controls. A copied preset must persist across reload, retain authored lane data and leave the stock entry unchanged. Names/Play audition in an isolated worklet; only Load commits. Existing legacy effects can be heard and edited without silently converting their architecture.
- Actual browser regression scope: project/global and independent lane transport at 1440 and 390 widths; all seven Earth interaction stages at 1440 and 390; stock preset editing, disposable Save Copy, exact reload and Snowflake dual-range keyboard control at 1440, 820 touch and 390 touch; Original Delay and Texture compatibility editing at 1440 and 390. Browser witnesses use real native receipts and block external requests. The current native WASM/worklet are unchanged; source/asset consistency, preset schema/load/graph authority and the full variation playback suite pass.

## Current measured acceptance

| Workflow | Measured result |
| --- | --- |
| Source/type/build | Final TypeScript and production Vite build; 164 Synth/sequencer and 45 functional-parity tests, separate running host behavior and Drum transport policy, all passed. |
| DSP and preset compatibility | Existing native worklet/WASM bytes unchanged; full native variation and runtime-assets tests, exact preset schema/load/graph authority, Studio 20 tests plus 18 Reverb voices and 9 real Original/Studio wet audition cases passed. The previous native Creative FX graph, level, morph and routing regression remains applicable to the unchanged DSP. |
| Ordinary transport | 18 actual user-flow stages at each of desktop and phone widths, including independent on/off, explicit restart, saved arrangement and shared BPM; fresh Studio now has genuine generated Pad 1 output. Late Stop telemetry reproduced the old host-state defect before the change and passes the exact corrected host regression. |
| Earth | Seven actual stages each at desktop and phone widths; original shared controls and editors, real timeline response, source assignment, family/child state, native playback. |
| Drum | Eight desktop and seven phone stages using native acknowledgements: exact Evolution save/reload, Dice/Reset home, active Probability/Ratchet masks, Flux cancellation and destination/Undo, Groove playback and arrangement reload; representative lane 5 verified desktop and six-slot source contracts. |
| Synth Print | All six real cases passed on the final host: Walker and Orbit on desktop/phone, Random Notes Seq 1 and Random Chords Seq 2. 39 captured events, 68 native compact attack events, 78 repeated allocated voices; visible pulses correlated to actual attacks; four saved reloads and two stopped Undo cases restored exact banks before ordinary Global START. |
| Preset browser | Genuine stock Save Copy and reload at 1440, 820 touch-enabled, and 390 touch-enabled widths, factory unchanged; Snowflake dual-range keyboard steps apply actual successive changes. |
| Original FX and artwork | Original Delay controls, Tape/Clocked and restored old Texture Erosion matrix with actual native power/bypass events at desktop and phone. Current eight Texture shapes, paired/single editors, model/profile, curve and actual live Degrade/Freeze Patch sends verified in both themes. |
| Final Studio | All 15 strict live stages at 1440, 820 touch-enabled, 390 touch-enabled (45 total) passed. Every width saw the old stale native frame on two real suspends; Play remained correct, new runtime-start native acknowledgement preceded START by 74.9/58.4/26.1 ms with real changing positive output and exact stock state. Global/Patch contrast minimum 7.84:1 light/5.97:1 dark, actual moving/reduced-motion visualizer, direct isolated Lead note/edited sequence controls and scope auditions, all nine tabs both themes. No page, worklet, external or overflow issue in these witnesses. |

## Repeatable checks

From the repository root:

```sh
npm run test:functional-parity-source
npm run test:synth-sequencer
npm run test:creative-fx-integration
npm run test:preset-current-schema
npm run test:preset-exact-load
npm run test:preset-graph-authority
npm run test:studio
npm run core:product:wasm
```

Build the exact preview (`VITE_KESSHO_CREATIVE_FX_PREVIEW=true`) and run the real local browser witnesses under `scripts/qa`, with a Chromium executable and the built dist. The witnesses exercise normal user controls over loopback, use actual worklet messages and audio-thread receipts (not synthesized events), and test desktop and phone-width viewports. No browser proof is a physical Safari/iPhone certification. The test scripts use local presets; they must never write the production cloud preset library.

The actual browser regressions are durable as `scripts/qa/test-global-transport-resume.py`, `test-drum-functional-parity.py`, `test-earth-live-usability.py`, `test-synth-print.py`, `test-fx-parity.mjs`, `test-approved-texture-art.mjs` (also accessible through the original `test-texture-browser.mjs` entry point), and `test-studio-integrated.mjs`. Build the Preview with `VITE_KESSHO_CREATIVE_FX_PREVIEW=true`. The first three Python tests accept `--dist`, `--chromium`, `--output` and `--width 1440` or `--width 390`; the Print test accepts `ORBIT_AUDIT_DIST`, `ORBIT_AUDIT_CHROMIUM`, and `PRINT_OUTPUT_DIR`. The JavaScript browser witnesses accept `KESSHO_BROWSER_URL`, `KESSHO_CHROMIUM_PATH` and `KESSHO_BROWSER_REPORT_DIR` and refuse non-loopback external targets. The stock workflow is `npm run check:preview-preset-workflow -- --url=http://127.0.0.1:4173/`. Use disposable contexts, never a production URL or real cloud preset library.

The unified preset browser auditions in an isolated worklet (name/play previews; load arrow commits). The actual native preview suite includes separate Original Echo Line, Clocked Space, Delay Kit/source, Reverb, Granular and Degrade wet outputs, and an imported long Granular capture ring with the original authored buffer and renderer preserved.
