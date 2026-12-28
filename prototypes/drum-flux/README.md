# Drum Flux on test

Choose **Flux** on the Drums page. The editor runs its own Web Audio transport and synthesized kit in a sandboxed frame. It has an independent WAV export. The normal drum sequencer and Groove remain available under **Drums**. Returning to Drums closes the Flux audio session.

Drag the envelope handles or use Attack and Decay. Click either slider label to toggle a per-hit range. The solid thumb and envelope handle set the lower bound. The hollow thumb sets the upper bound. Print stores resolved hit times and sound settings.

Use the app preset manager to save. The host stores a versioned drumFlux program in the drumEuclidean scope. It includes all six parts, shared sounds, lanes, variations, freezes and prints. Editing focus, transport state and undo history stay local. The standalone HTML has no account connection.

After editing the studio source, rebuild the HTML imported by the app. Run from the repository root.

    node prototypes/drum-flux/build.mjs
    node --import tsx prototypes/drum-flux/verify.mjs
    node prototypes/drum-flux/check.mjs
    node prototypes/drum-flux/check.mjs --webkit
    node --import tsx prototypes/drum-flux/preset.test.mjs
