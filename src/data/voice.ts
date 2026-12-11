import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { VOICE_LANGUAGES } from '../shared/contract'
import { fail } from './source'

const BINARY = 'flagship-asr'
export const MODEL_FILE = 'nemotron-labs-unified-asr-0.6b-Q8_0.gguf'
const SAMPLE_RATE = 16000
const MAX_SECONDS = 300
const TIMEOUT_MS = 60000

export interface VoiceFiles { binary?: string; model?: string; modelSource?: 'env' | 'flagship' | 'cue'; binaryTried: string[]; modelTried: string[] }

function isExecutable(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK)
    return fs.statSync(file).isFile()
  } catch {
    return false
  }
}

function isFile(file: string): boolean {
  try {
    return fs.statSync(file).isFile()
  } catch {
    return false
  }
}

export function resolveVoiceFiles(userData: string, env: NodeJS.ProcessEnv = process.env, resources: string | undefined = (process as unknown as { resourcesPath?: string }).resourcesPath, home: string = os.homedir()): VoiceFiles {
  const binaryTried = [
    resources && path.join(resources, 'voice', BINARY),
    path.resolve(process.cwd(), 'native', 'asr', 'target', 'release', BINARY),
    env.FLAGSHIP_ASR_BIN,
  ].filter((f): f is string => !!f)
  const candidates: [NonNullable<VoiceFiles['modelSource']>, string | undefined][] = [
    ['env', env.FLAGSHIP_ASR_MODEL],
    ['flagship', userData ? path.join(userData, 'models', MODEL_FILE) : undefined],
    ['cue', path.join(home, 'Library', 'Application Support', 'Cue', 'models', MODEL_FILE)],
  ]
  const modelTried = candidates.map(([, f]) => f).filter((f): f is string => !!f)
  const found = candidates.find(([, f]) => !!f && isFile(f))
  return { binary: binaryTried.find(isExecutable), model: found?.[1], modelSource: found?.[0], binaryTried, modelTried }
}

const isLanguage = (v: unknown): v is string => (VOICE_LANGUAGES as readonly unknown[]).includes(v)

export const spokenLanguage = (fromEnv: unknown, chosen: unknown): string => (isLanguage(fromEnv) ? fromEnv : isLanguage(chosen) ? chosen : 'auto')

export function wavFromPcm(pcm: Int16Array, rate: number): Buffer {
  const data = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength)
  const head = Buffer.alloc(44)
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + data.length, 4)
  head.write('WAVEfmt ', 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(rate, 24)
  head.writeUInt32LE(rate * 2, 28)
  head.writeUInt16LE(2, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36)
  head.writeUInt32LE(data.length, 40)
  return Buffer.concat([head, data])
}

function toPcm(v: unknown): Int16Array {
  if (v instanceof Int16Array) return v
  if (ArrayBuffer.isView(v)) return new Int16Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength - (v.byteLength % 2)))
  if (v instanceof ArrayBuffer) return new Int16Array(v.slice(0, v.byteLength - (v.byteLength % 2)))
  return fail('invalid-command', 'voice.transcribe: pcm must be 16-bit samples', 'voice.transcribe')
}

export async function transcribe(pcmArg: unknown, rate: number, userData: string, chosen?: unknown): Promise<string> {
  const pcm = toPcm(pcmArg)
  if (rate !== SAMPLE_RATE) fail('invalid-command', `voice.transcribe: rate must be ${SAMPLE_RATE}`, 'voice.transcribe')
  if (pcm.length > SAMPLE_RATE * MAX_SECONDS) fail('invalid-command', 'voice.transcribe: recording is too long', 'voice.transcribe')
  const files = resolveVoiceFiles(userData)
  if (!files.binary) fail('voice-model-missing', `Voice input needs the ${BINARY} helper: not found at ${files.binaryTried[0] ?? BINARY} (see docs/voice.md)`, 'voice.transcribe')
  if (!files.model) fail('voice-model-missing', `Voice input needs the speech model ${MODEL_FILE}: not found at ${files.modelTried[0] ?? MODEL_FILE} (see docs/voice.md)`, 'voice.transcribe')
  const language = spokenLanguage(process.env.FLAGSHIP_ASR_LANGUAGE, chosen)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-voice-'))
  const wav = path.join(dir, 'speech.wav')
  try {
    fs.writeFileSync(wav, wavFromPcm(pcm, rate))
    const out = await new Promise<string>((resolve, reject) => {
      execFile(files.binary!, ['--model', files.model!, '--wav', wav, '--language', language], { timeout: TIMEOUT_MS, maxBuffer: 8e6 }, (err, stdout) => {
        let parsed: { text?: string; error?: string } = {}
        try {
          parsed = JSON.parse(stdout.trim().split('\n').pop() ?? '')
        } catch {
          parsed = {}
        }
        if (typeof parsed.text === 'string') resolve(parsed.text)
        else reject(new Error((parsed.error ?? err?.message ?? 'no output from helper').slice(0, 300)))
      })
    })
    return out.replace(/\s+/g, ' ').trim()
  } catch (e) {
    return fail('failed', e instanceof Error ? e.message : String(e), 'voice.transcribe')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
