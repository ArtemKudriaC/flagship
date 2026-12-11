import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fail } from './source'

const BINARY = 'whisper-cli'
const MODEL_FILE = /^ggml-.+\.bin$/
const PREFERRED = ['ggml-small.en.bin', 'ggml-base.en.bin', 'ggml-small.bin', 'ggml-base.bin', 'ggml-tiny.en.bin', 'ggml-tiny.bin']
const SAMPLE_RATE = 16000
const MAX_SECONDS = 300

export interface VoiceFiles { binary?: string; model?: string; searched: string[] }

function isExecutable(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK)
    return fs.statSync(file).isFile()
  } catch {
    return false
  }
}

export function voiceDirs(userData: string): string[] {
  const resources = (process as unknown as { resourcesPath?: string }).resourcesPath
  return [resources && path.join(resources, 'voice'), userData && path.join(userData, 'models')].filter((d): d is string => !!d)
}

export function resolveVoiceFiles(userData: string, env: NodeJS.ProcessEnv = process.env): VoiceFiles {
  const dirs = voiceDirs(userData)
  const searched = [...dirs]
  let binary = env.FLAGSHIP_WHISPER_BIN && isExecutable(env.FLAGSHIP_WHISPER_BIN) ? env.FLAGSHIP_WHISPER_BIN : undefined
  for (const d of dirs) if (!binary && isExecutable(path.join(d, BINARY))) binary = path.join(d, BINARY)
  const onPath = (env.PATH ?? '').split(path.delimiter).filter(Boolean)
  searched.push('PATH')
  for (const d of onPath) if (!binary && isExecutable(path.join(d, BINARY))) binary = path.join(d, BINARY)
  let model = env.FLAGSHIP_WHISPER_MODEL && fs.existsSync(env.FLAGSHIP_WHISPER_MODEL) ? env.FLAGSHIP_WHISPER_MODEL : undefined
  for (const d of dirs) {
    if (model) break
    let names: string[] = []
    try {
      names = fs.readdirSync(d).filter((n) => MODEL_FILE.test(n))
    } catch {
      names = []
    }
    names.sort((a, b) => (PREFERRED.indexOf(a) + 1 || 99) - (PREFERRED.indexOf(b) + 1 || 99) || a.localeCompare(b))
    if (names[0]) model = path.join(d, names[0])
  }
  return { binary, model, searched }
}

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

export async function transcribe(pcmArg: unknown, rate: number, userData: string): Promise<string> {
  const pcm = toPcm(pcmArg)
  if (rate !== SAMPLE_RATE) fail('invalid-command', `voice.transcribe: rate must be ${SAMPLE_RATE}`, 'voice.transcribe')
  if (pcm.length > SAMPLE_RATE * MAX_SECONDS) fail('invalid-command', 'voice.transcribe: recording is too long', 'voice.transcribe')
  const files = resolveVoiceFiles(userData)
  if (!files.binary || !files.model) {
    const missing = [!files.binary && `${BINARY} binary`, !files.model && 'ggml model file'].filter(Boolean).join(' and ')
    fail('voice-model-missing', `Voice input needs a local speech model: ${missing} not found (see docs/voice.md)`, 'voice.transcribe')
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-voice-'))
  const wav = path.join(dir, 'speech.wav')
  try {
    fs.writeFileSync(wav, wavFromPcm(pcm, rate))
    const out = await new Promise<string>((resolve, reject) => {
      execFile(files.binary!, ['-m', files.model!, '-f', wav, '-nt', '-np', '-l', 'auto'], { timeout: 120000, maxBuffer: 8e6 }, (err, stdout, stderr) => {
        if (err) reject(new Error((stderr || err.message).trim().slice(0, 300)))
        else resolve(stdout)
      })
    })
    return out.replace(/\s+/g, ' ').trim()
  } catch (e) {
    return fail('failed', e instanceof Error ? e.message : String(e), 'voice.transcribe')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
