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
   --language <language>` with an argument array and a 60 second timeout, parses its one JSON line, deletes the temporary
   folder and returns the text. Recordings over 300 seconds are refused. The language is the Language row in Settings
   (`auto`, `en`, `ru` or `uk`, stored as `settings.voiceLanguage` in app state); `FLAGSHIP_ASR_LANGUAGE`, when set to
   one of those values, wins over the row. One-language speech is recognised more accurately than with `auto`.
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

Voice uses the model that the Cue app already keeps on this Mac when there is one. Flagship reads Cue's file in place: it
never copies, moves or changes it. Without Cue, the Voice section of Settings downloads the model into
`<userData>/models/` (next section), or `FLAGSHIP_ASR_MODEL` can point at a file. Dictation looks the file up on every
recording, so a new download works at once, with no restart. The model is not bundled in the app; the helper is (about 9.5 MB, added by
`scripts/package.mjs`, which runs `cargo build --release` and copies the binary into the app's `Resources/voice/`).
Building the helper needs `cargo` and `cmake` (both in `/opt/homebrew/bin`): `npm run build:asr`.

## Settings: the Voice section

The section sits below Links on the Settings screen. It shows the model name (Nemotron unified ASR 0.6B), where it was
found (From the Cue app, In Flagship, Set by FLAGSHIP_ASR_MODEL) with its size on disk, the line "Dictation runs on this
Mac, nothing is uploaded.", a "Dictation helper" row when `flagship-asr` is missing, and a Language row (Auto, English,
Russian, Ukrainian). The state is `settings.voice` in the snapshot: `{state: 'ready' | 'missing' | 'downloading' |
'failed', source: 'cue' | 'flagship' | 'env' | 'none', bytes, total, error?, helperMissing?}`.

| State | Row |
|---|---|
| `ready` | where it was found and the size. A Remove button only when the file is in `<userData>/models/` |
| `missing` | "Not downloaded, 740 MB" and a Download button; "Resume download" when a `.part` file is there |
| `downloading` | a thin bar, "312 of 740 MB" and Cancel |
| `failed` | the reason and Try again |

The commands `voice.download`, `voice.cancelDownload` and `voice.removeModel` take no arguments and are refused in
read-only mode. They run in the data process (`src/data/voice-model.ts`) and are handled before the source, so the fake
and the real source behave the same; the fake source only simulates progress and never touches disk or network.

Download rules (all in `downloadFile`):

- The address is the constant `MODEL_URL`, pinned to one revision of the model on Hugging Face (the revision the Cue app
  uses). Nothing in a command, a setting or the environment changes it. Redirects are followed only to https addresses.
- The file streams to `<userData>/models/<name>.part`, hashed while it streams. Only when the SHA-256 matches the constant
  is the `.part` renamed to the final name. A mismatch deletes the `.part` and shows "The download was damaged, try again".
- An existing `.part` resumes with a `Range` request (a server that ignores it restarts the file). Quitting the app
  mid-download leaves the `.part`; the next start shows `missing` with "Resume download".
- No bytes for 30 seconds, a dropped connection or no network show "The download stopped, check the network" and keep
  the `.part`. Cancel aborts and keeps the `.part`.
- Before starting, the free space must cover what the `.part` still lacks plus 200 MB; otherwise the command is refused
  with "Not enough free disk space. Free up N MB and try again." and nothing is requested.
- One download at a time. Progress is patched at most 4 times a second. Nothing is read or written with synchronous disk
  calls while bytes arrive, and the file is never held in memory.
- Remove deletes only `<userData>/models/<model name>`, and only when that is where the model was found. Cue's file and a
  path from `FLAGSHIP_ASR_MODEL` are never touched.

Tests (`tests/unit/voice-download.test.ts`) use a local http server on 127.0.0.1 with a small fake file and its own hash,
passed as function arguments (`url`, `sha256`, `expectedBytes`, `allowHttp`, `freeBytes`, `stallMs`); the shipped app has
no such switch. The real 740 MB download has not been run. Boards: `Settings+voice*` in `areas/rest/boards.ts`; screenshots
of each state: `node scripts/shots-settings.mjs` writes `out/settings2/`.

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

Delete `native/asr/`, `src/data/voice.ts`, `src/data/voice-model.ts`, the Voice section of Settings, the `voice.*` branches in `src/data/index.ts`, `src/renderer/ui/voice.ts`
and the mic button, and the helper steps in `scripts/package.mjs`. Nothing on disk outside the repo needs cleaning up except a downloaded `<userData>/models/` folder; the
Cue model file is not Flagship's.

## Microphone permission

The packaged app declares `NSMicrophoneUsageDescription` (`extendInfo` in `scripts/package.mjs`). macOS asks the first time
the mic is used. A signed build with the hardened runtime also needs the `com.apple.security.device.audio-input`
entitlement; signing is not set up yet.

## State

Implemented and tested without a real microphone: helper, lookup, typed error, packaging, and the whole dictation interface
against a fake microphone. The macOS permission prompt and a real microphone are not covered.
