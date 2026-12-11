import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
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

const root = path.resolve(import.meta.dirname, '..')
const shots = path.join(root, 'out', 'voice')

const surfaces = [
  { name: 'chat', route: '#/chat/lead-ai-core', scenario: 'chat', prefix: 'composer' },
  { name: 'chief', route: '#/projects/ai-core?tab=plan&o=chief-chat&c=friday-release', scenario: 'ask-open', prefix: 'chief-composer' },
]

test.describe('dictation feedback', () => {
  let app: ElectronApplication
  let page: Page
  let mode: string

  test.beforeAll(async () => {
    fs.mkdirSync(shots, { recursive: true })
    const aiff = path.join(dir, 'fake.aiff')
    const wav = path.join(dir, 'fake.wav')
    execFileSync('say', ['-o', aiff, '[[slnc 2500]] Move card four one two to the front of the queue. Then ship the release notes today. Then check the invoices for Poland.'])
    execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@48000', '-c', '1', aiff, wav])
    mode = path.join(dir, 'stub-mode')
    const stub = path.join(dir, 'flagship-asr')
    fs.writeFileSync(stub, `#!/bin/sh\nsleep 1.5\ncase "$(cat '${mode}' 2>/dev/null)" in\nempty) echo '{"text":""}';;\nfail) echo '{"error":"helper crashed"}'; exit 1;;\n*) echo '{"text":"hello from the helper"}';;\nesac\n`, { mode: 0o755 })
    fs.writeFileSync(path.join(dir, 'model.gguf'), 'x')
    app = await electron.launch({
      args: [root, '--no-sandbox', `--user-data-dir=${path.join(dir, 'ud')}`, `--use-file-for-fake-audio-capture=${wav}`],
      cwd: dir,
      env: { ...process.env, FLAGSHIP_E2E: '1', FLAGSHIP_SOURCE: 'fake', FLAGSHIP_ASR_BIN: stub, FLAGSHIP_ASR_MODEL: path.join(dir, 'model.gguf') },
    })
    page = await app.firstWindow()
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.waitForSelector('[data-testid=app]')
    await page.waitForFunction(() => (window as any).__flagship?.store.getState().connected === true)
    await page.evaluate(() => {
      const md = navigator.mediaDevices
      const orig = md.getUserMedia.bind(md)
      ;(window as any).__micDelay = 700
      ;(window as any).__micError = null
      md.getUserMedia = async (c) => {
        await new Promise((r) => setTimeout(r, (window as any).__micDelay))
        const err = (window as any).__micError
        if (err) throw new DOMException('x', err)
        return orig(c)
      }
    })
  })

  test.afterAll(async () => {
    await app?.close()
  })

  const open = async (route: string, scenario: string) => {
    await page.evaluate((n) => (window as any).__flagship.send({ name: 'test.setScenario', args: { name: n } }), scenario)
    await page.evaluate(() => (location.hash = '#/'))
    await page.evaluate((h) => (location.hash = h), route)
    await page.waitForSelector('[data-testid=app]')
    await page.waitForTimeout(300)
  }

  const reads = async (prefix: string) => {
    const mic = page.getByTestId(`${prefix}-mic`)
    const input = page.getByTestId(`${prefix}-input`)
    const composer = page.getByTestId(prefix)
    return { mic, input, composer }
  }

  const toasts = () => page.locator('.toasts').innerText()

  for (const s of surfaces) {
    test(`${s.name}: every state is visible, level follows the audio, text lands`, async () => {
      await page.evaluate(() => ((window as any).__micError = null))
      fs.writeFileSync(mode, '')
      await open(s.route, s.scenario)
      const { mic, input, composer } = await reads(s.prefix)
      const rest = (await input.getAttribute('placeholder'))!
      const box = await composer.boundingBox()
      const micBox = await mic.boundingBox()
      await expect(mic).toHaveAttribute('data-voice-state', 'idle')
      await composer.screenshot({ path: path.join(shots, `${s.name}-1-idle.png`) })

      await mic.click()
      await expect(mic).toHaveAttribute('data-voice-state', 'starting')
      await expect(input).toHaveAttribute('placeholder', 'Starting the microphone')
      await composer.screenshot({ path: path.join(shots, `${s.name}-2-starting.png`) })

      await expect(mic).toHaveAttribute('data-voice-state', 'listening')
      await expect(input).toHaveAttribute('placeholder', /^Listening 0:0\d$/)
      await page.waitForTimeout(1200)
      await expect(input).toHaveAttribute('placeholder', /^Listening 0:0[1-9]$/)
      const quiet = Number(await mic.getAttribute('data-voice-level'))
      expect(quiet).toBeLessThan(0.12)
      const seen = new Set<string>()
      let peak = 0
      for (let i = 0; i < 40; i++) {
        const v = await mic.getAttribute('data-voice-level')
        seen.add(v!)
        peak = Math.max(peak, Number(v))
        if (peak > 0.3 && i % 4 === 0) await composer.screenshot({ path: path.join(shots, `${s.name}-3-listening.png`) })
        await page.waitForTimeout(100)
      }
      console.log(`${s.name} level values seen: ${[...seen].join(' ')}`)
      expect(seen.size).toBeGreaterThan(3)
      expect(peak).toBeGreaterThan(0.12)
      const scales = await mic.locator('.voice-bars i').evaluateAll((els) => els.map((e) => getComputedStyle(e).transform))
      expect(scales).toHaveLength(4)
      expect(['rgb(24, 24, 27)', 'rgb(63, 63, 70)']).toContain(await mic.evaluate((e) => getComputedStyle(e).backgroundColor))
      expect(await composer.boundingBox()).toEqual(box)
      expect(await mic.boundingBox()).toEqual(micBox)

      await mic.click()
      await expect(mic).toHaveAttribute('data-voice-state', 'recognising')
      await expect(input).toHaveAttribute('placeholder', 'Recognising')
      expect(await input.isDisabled()).toBe(false)
      expect(await input.evaluate((e) => (e as HTMLTextAreaElement).readOnly)).toBe(false)
      await composer.screenshot({ path: path.join(shots, `${s.name}-4-recognising.png`) })
      await expect(input).toHaveValue('hello from the helper', { timeout: 15000 })
      await expect(mic).toHaveAttribute('data-voice-state', 'idle')
      await expect(input).toHaveAttribute('placeholder', rest)
      expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('TEXTAREA')
      expect(await composer.boundingBox()).toEqual(box)
      expect(await mic.boundingBox()).toEqual(micBox)
      await composer.screenshot({ path: path.join(shots, `${s.name}-5-done.png`) })
    })

    test(`${s.name}: Escape before speech cancels without text and does not close the drawer`, async () => {
      fs.writeFileSync(mode, '')
      await open(s.route, s.scenario)
      const { mic, input } = await reads(s.prefix)
      await mic.click()
      await expect(mic).toHaveAttribute('data-voice-state', 'listening')
      await page.keyboard.press('Escape')
      await expect(mic).toHaveAttribute('data-voice-state', 'idle')
      await page.waitForTimeout(2500)
      await expect(input).toHaveValue('')
      expect(await toasts()).toBe('')
      await expect(page.getByTestId(s.prefix)).toBeVisible()
    })

    test(`${s.name}: Escape after speech stops and recognises`, async () => {
      fs.writeFileSync(mode, '')
      await open(s.route, s.scenario)
      const { mic, input } = await reads(s.prefix)
      await mic.click()
      await expect(mic).toHaveAttribute('data-voice-state', 'listening')
      await expect.poll(async () => Number(await mic.getAttribute('data-voice-level')), { timeout: 8000 }).toBeGreaterThan(0.15)
      await page.keyboard.press('Escape')
      await expect(mic).toHaveAttribute('data-voice-state', 'recognising')
      await expect(input).toHaveValue('hello from the helper', { timeout: 15000 })
    })
  }

  test('errors show a toast and the button returns to rest', async () => {
    const { prefix, route, scenario } = surfaces[0]
    await open(route, scenario)
    const { mic, input } = await reads(prefix)

    await page.evaluate(() => ((window as any).__micError = 'NotAllowedError'))
    await mic.click()
    await expect(page.locator('.toasts')).toContainText('Allow the microphone in System Settings')
    await expect(mic).toHaveAttribute('data-voice-state', 'idle')
    await page.evaluate(() => ((window as any).__micError = null))

    await page.waitForTimeout(3800)
    fs.writeFileSync(mode, 'empty')
    await mic.click()
    await expect(mic).toHaveAttribute('data-voice-state', 'listening')
    await mic.click()
    await expect(page.locator('.toasts')).toContainText('Nothing heard', { timeout: 15000 })
    await expect(mic).toHaveAttribute('data-voice-state', 'idle')
    await expect(input).toHaveValue('')

    await page.waitForTimeout(3800)
    fs.writeFileSync(mode, 'fail')
    await mic.click()
    await expect(mic).toHaveAttribute('data-voice-state', 'listening')
    await mic.click()
    await expect(page.locator('.toasts')).toContainText('Voice input failed', { timeout: 15000 })
    await expect(mic).toHaveAttribute('data-voice-state', 'idle')
    await page.screenshot({ path: path.join(shots, 'error-toast.png') })
  })

  test('reduced motion gives a static busy state', async () => {
    const { prefix, route, scenario } = surfaces[0]
    fs.writeFileSync(mode, '')
    await open(route, scenario)
    const { mic } = await reads(prefix)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await mic.click()
    await expect(mic).toHaveAttribute('data-voice-state', 'starting')
    expect(await mic.locator('.voice-spin').evaluate((e) => getComputedStyle(e).animationName)).toBe('none')
    await expect(mic).toHaveAttribute('data-voice-state', 'listening')
    expect(await mic.locator('.voice-bars i').first().evaluate((e) => getComputedStyle(e).transform)).toBe('matrix(1, 0, 0, 0.7, 0, 0)')
    await mic.click()
    await expect(mic).toHaveAttribute('data-voice-state', 'idle', { timeout: 15000 })
    await page.emulateMedia({ reducedMotion: 'no-preference' })
  })
})
