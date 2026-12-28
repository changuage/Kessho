# UI workflow acceptance for the creative-FX Preview

This gate complements the existing Product/Core and performance checks. A page rendering without an exception (or a static screenshot resembling a design study) is not sufficient to sign off an editor.

## Repeatable checks

1. Run `npm run test:synth-sequencer` and the existing relevant Product host/lifecycle, preset, and runtime checks. The Synth suite includes Random layout/focus/visualization tests, bundled preset migration, local Preview mode, and stopped variation receipt regressions.
2. Typecheck the exact candidate. Build the production-mode Preview with `VITE_KESSHO_CREATIVE_FX_PREVIEW=true`. When the change is UI or host coordination only, verify the existing worklet/WASM and bundled preset bytes remain unchanged.
3. Serve that exact build on a loopback HTTP address. Run `npm run check:preview-preset-workflow -- --url=http://127.0.0.1:4173/` (use an installed Playwright Chromium or `--browser=webkit`, optionally `--executable=…` and `--report=…`). This intentionally exercises the **bare** local-only Preview, not an explicit `localPresets` query override. It creates a disposable browser context, blocks nonlocal traffic, and never modifies a real user's browser data. It checks ordinary String Waves loading, stable slot identities, actual dual/voice-count and dormant Pattern edits, Save As, actual page reload through Snowflake's local picker, preservation of the untouched factory preset, and accumulating Snowflake dual-range Arrow nudges.
4. Exercise each affected editor in the real running application. Desktop and phone, light (cream/night-blue) and dark (night-blue/cream), with responsive checks at 390px and the compact 320px width. Use Chromium and WebKit where available. Do not equate browser emulation with physical Safari/device validation.

## Real musical workflows, not synthetic fixtures alone

| Area | Inspect and exercise |
| --- | --- |
| Presets | Actual bundled String Waves opens Random Notes/Lead 1 on Seq 1 and Random Chords/Pad 1 on Seq 2; dormant Patterns remain editable. Intentional modern slot ordering and mixed legacy active arrangements are not rewritten. Save As edits, close/reopen, load, Undo and original preservation. Verify endpoint-A versus a partially morphed Journey scene rather than assuming either should reset the other. |
| Pattern | Trigger, Note, Chord, Harmony, Rest and retained lane data. Actual user edit, Undo, active step/notes while running, and quiet Stop; preserve selected part across page navigation. |
| Walker, Orbit, Print | Actual trace/fading or moving geometry and stable stopped state. Print a real captured gesture into a destination variation, verify original variation, stopped Undo without restarting transport, next Play and Stop, and normal preset reload. Never treat a queued UI animation or an invented engine receipt as a musical commit. A stopped authored bank edit needs a genuine renderer receipt before the next transport START, with a superseded startup barred from emitting START. |
| Random Notes, Chords | Show actual authored scalar and dual modulation ranges, eligible voices/masks/split, pitch/clock/tension and timing. Move both real range endpoints. Distinguish an illustrative generated phrase or stagger from actual playback telemetry; no imaginary live events. |
| Snowflake | Actual selected source, range-aware pointer/keyboard controls, sends, focus/ARIA, idle reveal/hide and source-linked geometry. Repeated arrows must accumulate; Home/End obey the authored range. |
| Global | Real Harmony/Brain controls, A/B endpoints and morph rail, and preset actions. Preserve authoritative harmony and preset identities. |
| Earth | Family source levels/sends, child sound controls and actual child enable/add. Do not invent independent sends for children whose family owns them. |
| Patch | Node and matrix edit the same actual route, amount and source. Keyboard/touch focus returns correctly, route selection and phone layout do not lose state. |

## Visual review and promotion

Compare actual captured screens against the selected native Cut Paper reference, side by side, in the intended desktop/phone framework. Sound is on the left and sequencer on the right where appropriate; mobile uses the agreed focused/stacked layout. Shared controls and semantic source pigments retain their interactions. Every visualization should communicate a real authored setting or genuine engine state and respond to the corresponding control; an illustrative model must be labelled. Do not add ornamental figures, duplicate controls, or silently change the intended design merely to fill a panel.

Have another reviewer reproduce meaningful workflows independently and identify material differences. Preserve failed attempts and distinguish a locator/harness failure from an application failure. Only say which checks actually passed. Surface unresolved defects or unmeasured device/runtime behavior explicitly.

Promote only an exact reviewed candidate to the separate Preview branch. Verify the branch head and deployment commit/immutable Preview URL, keep production `main` untouched, and record the actual successful browser/test evidence. A successful static build or an unverified Vercel URL cannot stand in for the workflow review.
