# Creative FX and sequencer integration acceptance

The creative Preview has a separate local preset library and must never mutate production preset storage. The checks below are against the latest Drum sequencer foundation, with one combined runtime build and exact emitted Worklet/WASM. Technical stimulus is generated in-process; no licensed demo audio is downloaded.

## UI controls

- Texture Studio: pair modules, both themes, model/profile controls and actual parameter callbacks; Sidechain is the event-keyed envelope, not a fictional spectral detector.
- Delay A/B: their independent Power and Return owners, endpoint editing, live mid-position Patch override and visualization, all source sends, explicit canonical graph edges.
- Snowflake: dual send and existing level keyboard/pointer ownership; authored range, actual runtime display.
- Global: mounted A/B lists invalidate on committed Save/Rename/Delete; stale catalog requests cannot overwrite newer lists.
- Patch: direct terminal inserts are not additive graph sends; canonical graph conflicts safely bypass, live control and visual route must agree.
- Drum recent release: cold/live per-voice pitch, On Hits/On Steps, independent length/direction/clock, trigger pattern retention, ordinary Save/Recall.

## UX behavior

- Ordinary fresh Play from separate or combined Form/Character, persisted full creative preset reload, Stop/restart.
- Fixed/Random/Walker/Orbit Print, Undo, chain and preset reopen; compare actual product receipts and generated note attacks.
- Manual versus foreground Auto/Journey have one structured sidecar interpolation law; reject cross-renderer morphs, pause when hidden.
- Test real pointer and keyboard controls and responsive layout, not merely a screenshot or button label.

## Sonic architecture and renderer

- Both current Sample slots, all Earth family semantic ranges, independent Pad1/Pad2, unrelated source off must not change another source's shared FX path. Incremental Degrade and Freeze source-send changes emit exact native source target IDs (14 up/down/no-op combinations).
- Separate wet input, pre-Return routes and direct Return, including Form, Character, Freeze, both Delay engines and Degrade; old scalar routes cannot revive explicit Off or override authored graph.
- 0/50/99/100 morph points with cold and held live tails, actual output near endpoint; legacy restricted bilateral delay remains isolated.
- Freeze capture/held/release, 6ms direct Return ramp separate from outgoing route; 44.1/48/96kHz native test.
- Master stereo-linked limiter ceiling and 40ms release, exact unity after rest; no independent channel hard clipping.
- Texture explicit stereo V2 medium/profile 18 IDs +3 legacy IDs; actual route-only output independent of Return, explicit Off, stale history, both live model handoff directions. Legacy wet kernel equivalence and neutral saturation retained; intentional corrected Tone tilt and Bias DC behavior measured.

## Reproduction

```sh
npm run core:build:wasm
npm run test:creative-fx-integration-source
npm run test:creative-fx-integration-renderer
npm run core:product:wasm
```

The renderer runner accepts optional `KESSHO_SONIC_REPORT` for each individual graph/level script and `KESSHO_TEXTURE_REPORT` for the Texture script. Retain raw JSON/TAP/exit status. Existing C++ `ProductFxRoutingTests` and `ProductSequencerTests` exercise physical targets, actual held returns, terminal ownership and limiter state. Run the existing native focused Texture test executables from the source build manifest. For browser checks, build a production-mode isolated Preview dist, use local Chromium with Playwright, set `KESSHO_DIST`, `KESSHO_BROWSER_EXECUTABLE`, `KESSHO_REPORT_DIR` for `scripts/qa/test-creatives-playback-entry.py`; use `scripts/qa/test-drum-pitch-live.py --dist ... --chromium ... --output ... --width 1440` and `--width 390`. The Global same-origin harness is `scripts/qa/test-global-manual-auto.mjs` (`--url`, `--report`, Chromium environment). Patch/Snow is `scripts/qa/test-patch-snow.mjs` (`KESSHO_TEST_URL`, `KESSHO_PROOF`, `KESSHO_SOURCE_ROOT`, `KESSHO_BROWSER_EXECUTABLE`). The full-snapshot retention witness is `scripts/qa/test-creative-full-snapshot-retention.mjs` (`KESSHO_DIST`, `KESSHO_REPORT_DIR`, `KESSHO_BROWSER_EXECUTABLE`). Normal Play is `scripts/qa/test-normal-play.py --dist ... --chromium ... --output ...` plus `scripts/qa/recheck-normal-play.py --proof ... --output ...`. Texture is `scripts/qa/test-texture-browser.mjs` (`KESSHO_BROWSER_URL`, `KESSHO_BROWSER_REPORT_DIR`, `KESSHO_CHROMIUM_PATH`). All tests are isolated loopback only. These are browser/worklet functional checks, not physical Safari/iPad or human listening sign-off.
