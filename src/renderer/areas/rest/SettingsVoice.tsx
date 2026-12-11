import { useState } from 'react'
import type { VoiceModel } from '../../../shared/contract'
import { dispatch, set, useStore } from '../../store'
import { Button, ConfirmModal, Segmented } from '../../ui'

const NAME = 'Nemotron unified ASR 0.6B'

const LANGUAGES = [
  { id: 'auto', label: 'Auto', testid: 'voice-language-auto' },
  { id: 'en', label: 'English', testid: 'voice-language-en' },
  { id: 'ru', label: 'Russian', testid: 'voice-language-ru' },
  { id: 'uk', label: 'Ukrainian', testid: 'voice-language-uk' },
]

const WHERE: Record<VoiceModel['source'], string> = {
  cue: 'From the Cue app',
  flagship: 'In Flagship',
  env: 'Set by FLAGSHIP_ASR_MODEL',
  none: '',
}

const mb = (n: number): string => `${Math.round(n / 1e6)} MB`

function Model({ voice }: { voice: VoiceModel }) {
  const [confirming, setConfirming] = useState(false)
  const { state, bytes, total } = voice
  const patch = (next: Partial<VoiceModel>) => () => [set(['settings', 'voice'], { ...voice, error: undefined, ...next })]
  const start = () => void dispatch('voice.download', {}, patch({ state: 'downloading' }))
  const pct = total > 0 ? Math.min(100, (bytes / total) * 100) : 0
  return (
    <div className="rrow rrow--56" data-testid="voice-row" data-state={state}>
      <span className="rtext">
        <span className="rtext__title">{NAME}</span>
        <br />
        {state === 'downloading' ? (
          <>
            <span className="rlimit__bar" data-testid="voice-progress"><span className="rlimit__fill" style={{ width: `${pct}%` }} /></span>
            <span className="rsub" data-testid="voice-bytes">{Math.round(bytes / 1e6)} of {mb(total)}</span>
          </>
        ) : (
          <span className="rsub" data-testid="voice-sub">
            {state === 'ready' ? `${WHERE[voice.source]}, ${mb(bytes)}` : state === 'failed' ? voice.error : `Not downloaded, ${mb(total)}`}
          </span>
        )}
      </span>
      {state === 'downloading' && (
        <Button data-testid="voice-cancel" onClick={() => void dispatch('voice.cancelDownload', {}, patch({ state: 'missing' }))}>Cancel</Button>
      )}
      {state === 'missing' && <Button variant="primary" data-testid="voice-download" onClick={start}>{bytes > 0 ? 'Resume download' : 'Download'}</Button>}
      {state === 'failed' && <Button variant="primary" data-testid="voice-download" onClick={start}>Try again</Button>}
      {state === 'ready' && voice.source === 'flagship' && <Button data-testid="voice-remove" onClick={() => setConfirming(true)}>Remove</Button>}
      {confirming && (
        <ConfirmModal
          title="Remove the speech model"
          body="Flagship deletes its own copy of the model. Dictation stops working until you download it again."
          confirmLabel="Remove"
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false)
            void dispatch('voice.removeModel', {}, patch({ state: 'missing', source: 'none', bytes: 0 }))
          }}
        />
      )}
    </div>
  )
}

export function VoiceSection() {
  const voice = useStore((s) => s.snap.settings.voice)
  const language = useStore((s) => s.snap.settings.voiceLanguage ?? 'auto')
  if (!voice) return null
  return (
    <section className="surface" data-testid="voice-section">
      <h2 className="rsec__h">Voice</h2>
      <p className="rsec__sub">Dictation runs on this Mac, nothing is uploaded.</p>
      <Model voice={voice} />
      {voice.helperMissing && (
        <div className="rrow rrow--56" data-testid="voice-helper">
          <span className="rtext">
            <span className="rtext__title">Dictation helper</span>
            <br />
            <span className="rsub">flagship-asr was not found, so dictation will not start</span>
          </span>
        </div>
      )}
      <div className="rrow">
        <span className="rrow__label">Language</span>
        <Segmented
          value={language}
          options={LANGUAGES}
          onChange={(id) => void dispatch('settings.set', { key: 'voiceLanguage', value: id }, () => [set(['settings', 'voiceLanguage'], id)])}
        />
      </div>
    </section>
  )
}
