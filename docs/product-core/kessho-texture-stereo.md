# Texture: Studio and versioned wet renderer

The Studio is the default paper layout for Texture. Eight persistent paper
selectors keep focus independent of each module's power switch. Desktop shows
related pairs; narrow layouts show one focused editor. Patch owns routing.
Control response plots are analytic/seeded authored probes, not measured audio.
Product Core exposes real master input/output and limiter meters, not a fictional
per-effect meter. Sidechain responds to drum events; its historical detector
HP/LP fields are retained for compatibility but have no current audio-band
detector and are not active controls.

## Wet compatibility

`textureModel` is a shared Degrade group value. Old or missing values are legacy.
Legacy Drift mode IDs 0/1/2, existing 99-float DynamicsDrift ABI, SnapshotV2
layout, individual Drift/Erosion preset fields and old renderer output are
preserved. New values encode 3 + three times the media index + the independent
Drift profile (six media, eighteen explicit IDs). Stereo is an opt-in model,
not a forced migration of old presets. Degrade group presets own the model;
individual effect presets do not change another effect's renderer.

V2 is one serial, true stereo wet process (Drift → Erosion), with independent
left/right histories and local wet/dry controls; the graph's direct Return and
outgoing sends are distinct. Drift uses irregular seeded target timing in
audio samples and linked envelope/filter, independent delay histories,
zero-depth motion, and stereo width. Erosion has separate Wow and Flutter and
a medium response; only explicit Digital runs hold+quantization. Wear/noise/
failure are bounded, noise is keyed by input envelope, media and Drift have
one shared renderer selection. Legacy-only controls remain stored but are not
presented as V2 working controls. No external pedal clone or audio-keyed
sidechain claim.

A direct renderer/profile change uses a short bounded wet-to-input-to-wet
handoff, never two fully rendered wet processors, and resets stale histories.
Interactive cross-version selection requires stopped audio. Unlike renderer
versions cannot be interpolated across Manual/Journey; existing compatible
versions retain their model semantics. Lifecycle, graph drain and explicit
power are handled in Product Core separately from the local kernels.

## Saturation

The creative and master saturation nodes share the same kernel. The previously
scalar Tone is now a real complementary 1.2 kHz spectral tilt; centered Tone
and Bias retain the legacy PCM, while noncenter Tone intentionally changes
spectral balance and noncenter Bias removes its own DC offset and residual
8 Hz average. The view displays static low/high limits; it does not pretend
to measure live harmonic power. The master and creative nodes retain separate
authored state and routes.

## Verification

Focused TS tests cover paper selector identity, responsive paired editors,
controls, static responses, model IDs and real tone/bias shape. Native tests
cover all 18 stereo models at 44.1/48/96 kHz, stereo polarity and zero depth,
sample-clock invariance across block partition, silence and reset, plus all
five saturation modes/three qualities/three rates with actual spectral and
bias measurements. The original wet optimization is sample-preserving;
it does not assert physical mobile CPU or fidelity to a third-party pedal.
