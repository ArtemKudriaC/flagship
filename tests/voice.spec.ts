import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { transcribe } from '../src/data/voice'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-voice-test-'))
const userData = path.join(dir, 'userData')

function speech(name: string, text: string, voice?: string): Int16Array {
  const aiff = path.join(dir, `${name}.aiff`)
  const wav = path.join(dir, `${name}.wav`)
  execFileSync('say', [...(voice ? ['-v', voice] : []), '-o', aiff, text])
  execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', aiff, wav])
  const b = fs.readFileSync(wav)
  const data = b.subarray(b.indexOf('data') + 8)
  return new Int16Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength - (data.byteLength % 2)))
}

const voices = execFileSync('say', ['-v', '?']).toString()

async function timed(pcm: Int16Array): Promise<{ text: string; ms: number }> {
  const t = performance.now()
  const text = await transcribe(pcm, 16000, userData)
  return { text, ms: Math.round(performance.now() - t) }
}

test.afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

test('English sentence is transcribed, cold then warm', async () => {
  const pcm = speech('en', 'Move card four one two to the front of the queue')
  const cold = await timed(pcm)
  const warm = await timed(pcm)
  console.log(`en cold ${cold.ms} ms, warm ${warm.ms} ms: ${cold.text}`)
  for (const t of [cold.text, warm.text]) expect(t.toLowerCase()).toMatch(/move card.*(412|four one two).*front of the queue/)
})

test('Russian sentence is transcribed', async () => {
  test.skip(!/Milena.*ru_RU/.test(voices), 'no Russian voice installed')
  process.env.FLAGSHIP_ASR_LANGUAGE = 'ru'
  const r = await timed(speech('ru', 'Перенеси карточку в начало очереди', 'Milena'))
  delete process.env.FLAGSHIP_ASR_LANGUAGE
  console.log(`ru ${r.ms} ms: ${r.text}`)
  expect(r.text.toLowerCase()).toMatch(/карточк/)
  expect(r.text.toLowerCase()).toMatch(/очеред/)
})

test('missing model rejects with voice-model-missing naming the file', async () => {
  process.env.FLAGSHIP_ASR_MODEL = path.join(dir, 'bogus.gguf')
  const saved = process.env.HOME
  process.env.HOME = dir
  try {
    await expect(transcribe(new Int16Array(16000), 16000, userData)).rejects.toMatchObject({ error: { code: 'voice-model-missing' } })
    await expect(transcribe(new Int16Array(16000), 16000, userData)).rejects.toMatchObject({ error: { message: expect.stringContaining('bogus.gguf') } })
  } finally {
    delete process.env.FLAGSHIP_ASR_MODEL
    process.env.HOME = saved
  }
})
