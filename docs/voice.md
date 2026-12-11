# Voice input

Every composer has a mic button. Speech is turned into text on this Mac by a local model. Nothing is uploaded.

## Pipeline

1. The renderer hook `useVoice(onText)` (`src/renderer/ui/voice.ts`, exported from `src/renderer/ui`) is one call from any
   component. It returns `{ state, toggle }`; `state` is `idle`, `recording` or `transcribing`. The shared `Composer` already
   uses it: the first click on the mic starts recording, the second stops it and inserts the text into the field.
2. Recording uses `getUserMedia` and `MediaRecorder` in the renderer. On stop, the blob is decoded with Web Audio
   (`AudioContext` at 16 kHz), mixed to mono and converted to 16-bit samples. No new dependency.
3. The samples go to the data layer as the command `voice.transcribe` with `{ pcm: Int16Array, rate: 16000 }` over the
   existing message port. The answer carries `data: { text }`.
4. The data layer (`src/data/voice.ts`, handled before the source in `src/data/index.ts`, so the fake and real sources
   behave the same) writes a temporary 16 kHz mono WAV, runs `whisper-cli -m <model> -f <wav> -nt -np -l auto`, deletes the
   temporary folder and returns the trimmed text. Recordings over 300 seconds are refused.
5. If the binary or a model file is missing, the command fails with the error code `voice-model-missing`; the renderer shows
   its message in the base one-line toast.

## Files expected

| What | Name | Looked up in this order |
|---|---|---|
| Binary | `whisper-cli` (whisper.cpp, built for Apple Silicon) | `$FLAGSHIP_WHISPER_BIN`; `<app resources>/voice/`; `<userData>/models/`; every folder on `PATH` |
| Model | a ggml Whisper file named `ggml-*.bin` | `$FLAGSHIP_WHISPER_MODEL`; `<app resources>/voice/`; `<userData>/models/` |

`<userData>` is the app's Electron user data folder (on a Mac, `~/Library/Application Support/Flagship`). When several model
files exist, the order is `small.en`, `base.en`, `small`, `base`, `tiny.en`, `tiny`, then alphabetical.

Nothing is bundled or downloaded by the app. The owner approves the model and its size first.

## Candidate models

Sizes are from memory of the whisper.cpp model list and are **not verified** (nothing was fetched).

| File | Language | Approx. size | Note |
|---|---|---|---|
| `ggml-tiny.en.bin` | English | about 75 MB, not verified | fastest, weakest |
| `ggml-base.en.bin` | English | about 140 MB, not verified | good default for short dictation |
| `ggml-small.en.bin` | English | about 460 MB, not verified | better with names and numbers |
| `ggml-small.bin` | many languages | about 460 MB, not verified | needed for Russian or Polish |
| `ggml-medium.bin` | many languages | about 1.5 GB, not verified | slow for short notes |

## Microphone permission

The packaged app declares `NSMicrophoneUsageDescription` (`extendInfo` in `scripts/package.mjs`). macOS asks the first time
the mic is used. A signed build with the hardened runtime also needs the `com.apple.security.device.audio-input`
entitlement; signing is not set up yet.

## State

Implemented: hook, recording, decoding, command, WAV writer, binary and model lookup, typed error. Not exercised: no
binary or model is installed on this Mac, so a real transcription has not run. The `voice-model-missing` path is the one a
test on this Mac reaches.
