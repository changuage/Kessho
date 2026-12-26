# Kessho Audio Unit 0.2

Kessho is a macOS AUv3 instrument for Logic Pro. It renders Product Core once per host block and copies each requested stereo stem directly into the output buffer. The host must provide the same valid, integral sample timestamp and frame count for each serialized bus pull in a quantum. Missing or invalid sample time and concurrent render pulls are rejected rather than advancing the engine or stems inconsistently.

Open `KesshoAudioUnit.xcodeproj`, or regenerate it after editing `project.yml` and build it from the command line:

```sh
xcodegen generate --spec macos/KesshoAudioUnit/project.yml
xcodebuild -project macos/KesshoAudioUnit/KesshoAudioUnit.xcodeproj \
  -scheme KesshoAudioUnitApp -configuration Release build
```

Run the built **Kessho Audio Unit** app once to register the extension. In Logic Pro, insert **Kessho › Kessho** as a multi-output software instrument. The main output carries the full mix. The auxiliary outputs carry eight independently recordable dry engine stems plus the shared FX return. For separate live recording in Logic, route the desired instrument aux outputs to unused buses and record-enable stereo audio tracks fed by those buses. The main stereo pair is the full mix; avoid summing it with the stem monitors.

The native editor exposes Master Gain, MIDI Target, Host Sync, eight source faders, Reverb Mix, and switches for the built-in Pad and Drum patterns and Earth Scene. Controls support Logic automation and project recall. Previous IDs and stereo bus order are unchanged; Earth is off when opening older projects.

MIDI Target selects Pad 1, Pad 2, Lead 1, Lead 2, Drums, Piano (Sample 1), or Sample 2. The two independent Sample slots use the factory regular Piano register and share the same decoded content. The AU does not expose the standalone sample library picker or alternate articulations. Earth Scene is the factory Ocean texture and follows transport; leave it off for notes only. MIDI CC 20 controls Master Gain, CC 21–25 retain their original five faders, and CC 91 controls Reverb Mix.

Host Sync follows playback, tempo, the current measure downbeat, and time signatures including 5/8 and 7/8. Turning it off lets the patterns run independently. A Host Sync automation change inside a render block takes effect at the next block boundary. Seek phase is preserved for Euclidean lanes. Anchor Walker, Orbit, harmony, and arrangement timelines restart on a seek.

## Validation

With the built extension registered, run Apple's validation and the out-of-process host smoke test:

```sh
auval -v aumu Ksho Ksho
xcrun clang++ -std=c++17 -fobjc-arc -framework AudioToolbox -framework AVFoundation \
  -framework CoreAudioKit -framework AppKit macos/KesshoAudioUnit/Tests/KesshoAudioUnitSmoke.mm \
  -o /tmp/kessho-au-smoke
/tmp/kessho-au-smoke
```

