import { useCallback, useEffect, useRef, useState } from 'react'
import { errorText, send, toast } from '../store'

export type VoiceState = 'idle' | 'recording' | 'transcribing'

const RATE = 16000

async function toPcm(blob: Blob): Promise<Int16Array> {
  const ctx = new AudioContext({ sampleRate: RATE })
  try {
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer())
    const out = new Int16Array(audio.length)
    const channels = Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c))
    for (let i = 0; i < out.length; i++) {
      let v = 0
      for (const ch of channels) v += ch[i]
      out[i] = Math.max(-1, Math.min(1, v / channels.length)) * 0x7fff
    }
    return out
  } finally {
    void ctx.close()
  }
}

export function useVoice(onText: (text: string) => void): { state: VoiceState; toggle: () => void } {
  const [state, setState] = useState<VoiceState>('idle')
  const recorder = useRef<MediaRecorder | null>(null)
  const aborted = useRef(false)
  const cb = useRef(onText)
  cb.current = onText

  const finish = useCallback(async (chunks: Blob[], type: string) => {
    setState('transcribing')
    try {
      const pcm = await toPcm(new Blob(chunks, { type }))
      const r = await send({ name: 'voice.transcribe', args: { pcm, rate: RATE } })
      if (!r.ok) toast(errorText(r.error))
      else {
        const text = (r.data as { text?: string } | undefined)?.text?.trim()
        if (text) cb.current(text)
        else toast('Nothing was heard')
      }
    } catch {
      toast('The recording could not be read')
    }
    setState('idle')
  }, [])

  const toggle = useCallback(() => {
    if (state === 'recording') {
      if (recorder.current) recorder.current.stop()
      else {
        aborted.current = true
        setState('idle')
      }
      return
    }
    if (state !== 'idle') return
    aborted.current = false
    setState('recording')
    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((stream) => {
        if (aborted.current) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        const rec = new MediaRecorder(stream)
        const chunks: Blob[] = []
        rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
        rec.onstop = () => {
          stream.getTracks().forEach((t) => t.stop())
          recorder.current = null
          void finish(chunks, rec.mimeType)
        }
        recorder.current = rec
        rec.start()
      })
      .catch(() => {
        if (aborted.current) return
        setState('idle')
        toast('The microphone is not available')
      })
  }, [state, finish])

  useEffect(
    () => () => {
      aborted.current = true
      const rec = recorder.current
      if (rec && rec.state !== 'inactive') {
        rec.onstop = () => rec.stream.getTracks().forEach((t) => t.stop())
        rec.stop()
      }
    },
    [],
  )

  return { state, toggle }
}
