# Voice input

Every composer has a mic button. Speech is turned into text on this Mac by a local model. Nothing is uploaded.

## Pipeline

1. The renderer hook `useVoice(onText)` (`src/renderer/ui/voice.ts`, exported from `src/renderer/ui`) is one call from any
   component. It returns `{ state, phase, seconds, meter, toggle, cancel, hint }`. The shared `VoiceMic` button
   (`voice-mic.tsx`) draws the feedback; every composer uses it (the shared `Composer`, and the inbox chat and group
   composers). The first click on the mic starts recording, the second stops it and inserts the text into the field,
   at the end of what is there. Recording stops by itself after 2 minutes and the text recognised so far is inserted.
2. Recording uses `getUserMedia` and `MediaRecorder` in the renderer. On stop, the blob is decoded with Web Audio
   (`AudioContext` at 16 kHz), mixed to mono and converted to 16-bit samples. No new dependency.
3. The samples go to the data layer as the command `voice.transcribe` with `{ pcm: Int16Array, rate: 16000 }` over the
   existing message port. The answer carries `data: { text }`.
4. The data layer (`src/data/voice.ts`, handled before the source in `src/data/index.ts`, so the fake and real sources
   behave the same) writes a temporary 16 kHz mono WAV, runs the helper `flagship-asr --model <gguf> --wav <wav>
   --language auto` with an argument array and a 60 second timeout, parses its one JSON line, deletes the temporary
   folder and returns the text. Recordings over 300 seconds are refused. Set `FLAGSHIP_ASR_LANGUAGE` to `en`, `ru` or
   `uk` for more accurate results than `auto` on one-language speech.
5. If the helper or the model is missing, the command fails with the error code `voice-model-missing` and a one-line
   message naming the missing file; the renderer shows it in the base one-line toast.

The helper is `native/asr/` (Rust, `transcribe-cpp` 0.6.0, Metal). It loads the model, transcribes the whole clip and
exits. One call takes about 0.13 s for a 3 second clip when the model file is already in the OS file cache, and about 3.4 s
when it has to be read from disk first. A 740 MB model that stays in the file cache does not need a resident helper.

## Files and lookup order

| What | Name | Looked up in this order |
|---|---|---|
| Helper | `flagship-asr` | `<app resources>/voice/` (packaged); `native/asr/target/release/` (dev, from the repo root); `$FLAGSHIP_ASR_BIN` |
| Model | `nemotron-labs-unified-asr-0.6b-Q8_0.gguf` (740 MB) | `$FLAGSHIP_ASR_MODEL`; `<userData>/models/`; `~/Library/Application Support/Cue/models/` |

`<userData>` is the app's Electron user data folder (on a Mac, `~/Library/Application Support/Flagship`).

Voice depends on the model that the Cue app already keeps on this Mac. Flagship reads Cue's file in place: it never copies,
moves or changes it, and it never downloads anything. If Cue is removed, copy the file to `<userData>/models/` or point
`FLAGSHIP_ASR_MODEL` at it. The model is not bundled in the app; the helper is (about 9.5 MB, added by
`scripts/package.mjs`, which runs `cargo build --release` and copies the binary into the app's `Resources/voice/`).
Building the helper needs `cargo` and `cmake` (both in `/opt/homebrew/bin`): `npm run build:asr`.

## What the owner sees

The phases come from a pure reducer in `src/renderer/ui/voice-state.ts` (unit tests in `tests/unit/voice-state.test.ts`).
`data-voice-state` on the mic button holds the phase; `data-voice` keeps the old values (`recording` for starting and
listening, `transcribing` for recognising) because the boards check them.

| Phase | Button | Field placeholder |
|---|---|---|
| `idle` | unchanged mic glyph | the composer's own text |
| `starting` (asking for the microphone) | grey tile with a spinner | Starting the microphone |
| `listening` | ink tile, white glyph replaced by 4 bars that follow the real input level (Web Audio `AnalyserNode` on the same stream; `data-voice-level` is 0 to 1); silence is flat | Listening 0:07 |
| `recognising` | grey tile with a spinner | Recognising, then Still recognising after 5 s |

The field stays editable in every phase. Escape while starting or listening is handled before the screen sees it: if
nothing was heard yet it cancels with no text and no toast, if speech was heard it stops and recognises. Clicking the
button while starting cancels. When the text lands, focus goes back to the field. Failures are one toast and the button
returns to rest: Allow the microphone in System Settings, No microphone found, The microphone is not available, Nothing
heard, Voice input failed, The recording could not be read, and the `voice-model-missing` message. With reduced motion
the spinner is a static arc and the bars are static; the placeholder still says what is happening.

The styles are in `src/renderer/ui/voice.css`. `npm run test:voice` also drives the real app with Chromium's fake
microphone (a generated WAV file, `--no-sandbox` so the audio service can read it) and a stub helper that waits 1.5 s,
for the chat composer and the Chief drawer, and saves a screenshot of each state in `out/voice/`.

## Test

`npm run test:voice` makes speech with macOS `say`, converts it to 16 kHz mono WAV, runs it through the same `transcribe`
function as the command, and checks the words (English, plus Russian when the Milena voice exists). It also checks the
`voice-model-missing` error with a bogus model path. No microphone is used.

## Licences

transcribe.cpp (the engine inside the helper): MIT. The NVIDIA Nemotron unified ASR model: OpenMDW-1.1. Both are listed in
`THIRD-PARTY-NOTICES.md`.

## Remove the feature

Delete `native/asr/`, `src/data/voice.ts`, the `voice.transcribe` branch in `src/data/index.ts`, `src/renderer/ui/voice.ts`
and the mic button, and the helper steps in `scripts/package.mjs`. Nothing on disk outside the repo needs cleaning up; the
Cue model file is not Flagship's.

## Microphone permission

The packaged app declares `NSMicrophoneUsageDescription` (`extendInfo` in `scripts/package.mjs`). macOS asks the first time
the mic is used. A signed build with the hardened runtime also needs the `com.apple.security.device.audio-input`
entitlement; signing is not set up yet.

## State

Implemented and tested without a real microphone: helper, lookup, typed error, packaging, and the whole dictation interface
against a fake microphone. The macOS permission prompt and a real microphone are not covered.
