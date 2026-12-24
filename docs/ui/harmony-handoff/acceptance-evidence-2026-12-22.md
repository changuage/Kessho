# Harmony and Groove acceptance evidence · 22 December 2026

This indexes available proof, not another test run or a release sign-off. Browser and portable native tests do not stand in for a connected DAW, iPad, device latency, or the current raw user preset library.

[77-step integrated CI](../../reports/kessho-product-ci-integrated-2026-12-22.json) passed. [Progress and scopes](implementation-goal.md#progress), [responsive input evidence](browser-input-audit.md), and [UI captures](m1-baselines/index.md) preserve run dates. The default comparative CPU result remains inconclusive; the passing CI permits this neutral status.

## Harmony 1–21

| Check | Evidence in hand | Still open or not represented |
| --- | --- | --- |
| 1 · Random defaults/migration | Current native sequencer and preset-model checks; four archived 256-phrase controls. | Current user-library migration. |
| 2 · String Waves | Both simultaneous families, isolated routes and BPM fixture pass archived event-statistics baseline; current Mac public preset played during Print. | [A real old/current listening pair](../../reports/kessho-string-waves-listening-2026-12-22.json) is captured; subjective comparison and current cloud library remain open. |
| 3 · Masks, routes, holds, tension, scale, clocks | Archived String Waves fixtures and preset boundary/model suites; compiled save and scene routing tests. | Current raw library and installed save/reload/morph matrix. |
| 4 · Slot isolation | Actual WASM part 6→5 with queued variation B and two active modulations; unaffected seven-step part phase and stereo unchanged. Native ownership and independent sources pass. | Same precision trace on an installed device. |
| 5 · Circle distinctions and fixed blend | Browser Global Harmony captures and separate visual/authority/clock proofs; wired nine-event score with playing morph at both widths. | Device interaction pass. |
| 6 · Brain across held blends | Real browser/replayed worklet covers 0, 25, 50, 75 and 100% and Return; actual normal Mac Brain latch C#m then Return during playback. | Integrated iPad and physical input timing. |
| 7 · Journey handoff | Product Journey native handoff test asserts release on transition, refusal while moving, and re-enabled Brain on pause/dwell/arrival. | Installed Journey tempo and device listening. |
| 8 · Pause, drift, resume | Same native test proves one fifth, retained blend and remainder, resumed effective root, and no stale pad. | Actual connected or installed output through changes, including supported common-tone behavior. |
| 9 · Independent motion | Rendered modulation, Harmony authority and independent Walker and per-part clock checks; paused Journey test keeps transport moving. | Combined cross-platform listening; not inferred from a hidden-drawer screenshot. |
| 10 · Shared optional Print | Worklet exact source/printed playback tests, six-part browser tempo-take, normal Mac Print → Keep → Undo. No alternate recorder needed. | The iPad and physical latency checks are open. Logic stem recording is a separate host scope, not this Print workflow. |
| 11 · Shared sliders | Shared-slider regression and architecture, browser native/fine interactions and dual-range UI captures. | Installed touch/physical MIDI verification where relevant. |
| 12 · Mod A/B preservation | Model round-trip and L4 identity/morph checks; queued-move worklet kept two active ranges; prior local-version and legacy load proofs. | Current raw library and normal installed save/recall. |
| 13 · Input, cancellation, CPU | Browser touch/mouse and keyboard gestures, release/cancel, six-part p95 dispatch at 0.2 ms and 16-beat tempo-take with no missed block. | Real MIDI input-to-output latency and comparative CPU gate. |
| 14 · One live layer | Compiled Harmony/layer tests, browser place/return and native ordinary Brain latch/Return. | Installed combined pad/suggestion/root gestures and actual support on iPad. |
| 15 · Keep/Home rules | Recorded browser endpoint Keep, middle blend lockout and native musical-boundary live-harmony timing. | Device proof. |
| 16 · Independent notes and Place | Direct mouse/touch copy, Palette Place and deep-copy model checks; native Hits cursor regressions. | Installed device gestures. |
| 17 · Follow vs Fixed | Native rules/rendered printed transposition, browser Follow/Fixed round trip, and independent Brain participation waveform control. | Device audio across the same route combinations. |
| 18 · Old chord fields | Canonical preset migration and native schema/reference checks; 97 archived versions decode without needing the removed live chord UI. | Current raw library includes newer saved formats not present in the archive. |
| 19 · Six-slot Overview | Recorded 380px/1280px mixed Overview, lane-count and routing/slot browser cases, plus six-lane native playback. | Physical device interaction. |
| 20 · Removed paths | Current Product CI legacy, no-temporary-compatibility and unsupported-surface guards. | No separate claim about old archived or prototype source. |
| 21 · Sublanes and Hits | Native gate/cursor and ratchet/conditions tests, shared UI and browser part/playback checks. | iPad control pass; standalone screenshots are not proofs of audible output. |

## Groove 1–10

Native [Groove fixture source](../../../cpp/KesshoCore/tests/ProductGrooveTests.cpp) and [model tests](../../../src/audio/groove.test.ts) identify which assertions exist; the fresh run receipts are in the [progress record](implementation-goal.md#progress).

| Check | Evidence in hand | Still open or not represented |
| --- | --- | --- |
| 1 · Density only adds | Model tests enumerate style, rate, role and fill positions. | No claim about every physical device. |
| 2 · Repeatability and locks | Model seed/lock, kit reload and current real mouse/touch Reroll checks. | Current raw preset library. |
| 3 · Zero Color neutral | Native checked hue/pitch neutrality at the neutral value across bar/step fixture. | Installed listening comparison. |
| 4 · Memory and Fill | Native 1/2/4/8 memory, repeated bars and fill-ratchet location; model role Fill share. | Integrated iPad/device counterpart. |
| 5 · Performance print | Actual WASM two-bar 46-hit replay with zero peak error; desktop Keep/Undo and bank isolation. | Same waveform proof on installed device. |
| 6 · Pattern probability/condition | Native 40,000-bar probability and fourth-bar conditional fill; model parity and fresh real 380px/1280px triplet Keep/Undo. | iPad app counterpart. |
| 7 · Return to Groove | Browser restores generator with role lock after Print and Undo; actual normal Mac Discard and Release retained live generator. | iPad app counterpart. |
| 8 · Fit/Overview | Fresh real browser 380px touch targets ≥44px, no Groove overflow, six kits; desktop 1280px also passed. | Physical touch check; viewport emulation is not iPad. |
| 9 · Role isolation/Move all | Model independent roles and browser pointer/touch move, group spacing, interruption and release. | Physical-device interaction. |
| 10 · Loop exactness/release | Native 1/2/4-bar repeat and aligned release; browser Print loop and capture; normal native-backed Mac 16-step/11-hit loop review, Discard and live Release. | Latest production Chromium/WebKit both completed 16 steps / 11 hits, Discard and Release. Actual iPad Simulator froze and opened review; count/Discard/Release and physical timing remain open. No private take was committed in the Mac run. |

## Installed and host boundaries

The verified private Mac package uses a WKWebView UI but native AVAudioEngine playback/capture in normal Product Core mode. The tested Swift executable (`bfe5d40b…`) injects the complete native audio bridge at document start. The tested UI bundle (`5ea260bd…`) selects that bridge, suspends Web Audio for rendering and routes Print to native capture. The Mac results cover actual interface behavior on that native-backed path; they did not measure audio loopback or input latency.

Logic Pro is installed, but no Kessho AU registration was visible in the read-only local check. The clarified host target is recording engine stems on separate Logic tracks while the Audio Unit follows Logic tempo and seeks, not a Print editor inside the AU. The earlier AU exposed Master plus nine auxiliary stereo buses, but only Pad 1, Pad 2, Lead 1, Lead 2 and Drums were wired as instrument sources; Piano, Earth and Sample 2 had no AU asset/input paths. A fresh [Apple AU host probe](../../reports/kessho-au-host-stems-2026-12-22.json) verified 120 → 96 BPM and backward/forward seeks against exact samples and beats; repeated output pulls did not advance playback twice. Five available dry stems rendered independently, with byte-identical repeated reads and no cross-stem bleed above the test threshold. That probe did not launch Logic. A separate [real Logic 11.2.2 run](../../reports/kessho-logic-stem-recording-2026-12-22.json) then simultaneously recorded Pad 1, Lead 1 and Drums on isolated buses, through 120 → 96 BPM and into 7/8, and a second take after seeking to bar 3. Six distinct, non-silent stereo WAVs verified; the first generated Drum onset kept its 3/4-beat position at both tempi. The Broadcast WAV metadata shows 96,000 frames of preroll excluded by the first take’s Region cue: its Lead C4 is exactly on project sample 0. The seek take begins at project sample 216,000 with D4. This first run established playback alignment in three routed tracks; the other five are covered by the subsequent run below.

The [new eight-stem AU](../../reports/kessho-au-eight-stems-native-host-2026-12-22.json) passed actual Apple host rendering on all eight, including Piano, Earth and Sample 2, and old/new project-state decoding. Its two sample slots are independent and share the regular factory Piano data. Earth Scene is explicit and off for older projects. The [subsequent adopted Logic result](../../reports/kessho-logic-eight-stems-2026-12-22.json) recorded all eight independently on separate tracks in one 73.06-second take with 120 → 96 BPM and 4/4 → 7/8. In the alternate real seek take, bar 3 starts at sample 216,000, Lead 1 plays D4 immediately, and Drums land 22,500 samples after the seek (three quarters of a beat at 96 BPM). Only Lead 1, Pad 1, Drums and Earth were played in that second take. This closes the scoped Logic AU check, not VST3, installed iPad or physical latency.

At the 22 December checkpoint, iPad boot repeatedly encountered a sustained macOS memory warning before the test could execute. The earlier iOS smoke is historical. The [current iPad-capable SDK build](../../reports/kessho-ios-current-sdk-build-2026-12-22.json) passed and its 1,741-file app is sealed. It has not been installed or opened. The normal Mac app also defaults to shared public preset writes; its edited Steps cold reload remains open, while the verified local-only browser flow stands separately.

**23 December follow-up.** Normal Mac and iPad Simulator Steps cold recall then passed. On the repaired normal Mac app, Kit 6 froze one musical bar, survived Global → Drums, printed 16 steps / 11 hits into review, retained the freeze on Discard, and returned to live playing after Release. Kit 6 also retained its Step Grid Join after switching Kit 5 → Kit 6 while playing. The exact repaired app also passed the full workflow through ordinary iPad mini Simulator UI: actual one-bar freeze, Global → Drums, a 16-step / 11-hit review, Discard retaining freeze, and boundary Release to continuing live playback. See the [actual Groove platform proof](../../reports/kessho-groove-transport-and-platform-2026-12-23.json). Device listening, physical input and full installed audio/phase comparison remain outside these results.
