import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { t } from '../../platform/i18n'
import { addVoice } from '../../library/library'
import { currentOutput, useReel } from '../../canvas/store'
import { cloneSample } from '../voiceClone'
import { blankSpec, specReady } from '../voiceDesign'
import { IconBack, IconClose, IconPause, IconPlay } from '../../ui/icons'
import { toast } from '../../ui/Toast'
import { voiceMeta, VoiceFields } from './VoiceDesign'
import { VoiceRecorder, type Sample } from './VoiceRecorder'

function CanvasClips({ onPick }: { onPick: (s: Sample) => void }) {
  const clips = useReel((s) => s.nodes).filter((n) => n.type === 'audio' && currentOutput(n))
  if (!clips.length) return null
  return (
    <label className="cr-vrec-clip">
      {t('vrec.fromCanvas')}
      <select value="" onChange={(e) => { const n = clips.find((c) => c.id === e.target.value)!; onPick({ url: currentOutput(n)!, name: n.data.name }) }}>
        <option value="" disabled>{t('vrec.pickClip')}</option>
        {clips.map((n) => <option key={n.id} value={n.id}>{n.data.name}</option>)}
      </select>
    </label>
  )
}

export function CloneVoiceDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [step, setStep] = useState<'record' | 'register'>('record')
  const [sample, setSample] = useState<Sample | null>(null)
  const [denoise, setDenoise] = useState(true)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ audio: string; demo: string } | null>(null)
  const [name, setName] = useState('')
  const [spec, setSpec] = useState(blankSpec)
  const [playing, setPlaying] = useState(false)
  const audio = useRef<HTMLAudioElement>(null)
  const generate = async () => {
    if (busy) return
    if (!sample) return toast(t('vrec.recordFirst'))
    setBusy(true)
    try {
      setResult(await cloneSample(sample.url, denoise, t('vrec.demoLine')))
      setStep('register')
    } catch (e) {
      toast(`${t('vrec.cloneFailed')} ${(e as Error).message}`, true)
    }
    setBusy(false)
  }
  const create = async () => {
    setBusy(true)
    await addVoice(name.trim(), result!.audio, voiceMeta(spec))
    onSaved()
  }
  const play = () => {
    const el = audio.current!
    if (playing) { el.pause(); return setPlaying(false) }
    void el.play()
    setPlaying(true)
  }
  const back = () => {
    audio.current?.pause()
    setPlaying(false)
    setStep('record')
  }
  return createPortal(
    <div className="cr-dialog-mask" onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') onClose() }}>
      <div className="cr-dialog cr-vrec-dialog" tabIndex={-1}>
        <header>
          {step === 'register' && <button aria-label={t('vrec.back')} onClick={back}><IconBack /></button>}
          <span>{t(step === 'register' ? 'vrec.register' : 'vrec.title')}</span>
          <button aria-label={t('vrec.close')} onClick={onClose}><IconClose size={16} /></button>
        </header>
        {step === 'record' ? (
          <>
            <VoiceRecorder sample={sample} onSample={setSample} denoise={denoise} onDenoise={setDenoise} />
            <CanvasClips onPick={setSample} />
          </>
        ) : (
          <div className="cr-vrec-register">
            <h5>{t('vrec.result')}</h5>
            <div className="cr-vrec-sample">
              <button className="cr-vrec-play" aria-label={t(playing ? 'vrec.pause' : 'vrec.play')} onClick={play}>{playing ? <IconPause size={10} /> : <IconPlay size={10} />}</button>
              <div><b>{t('vrec.preview')}</b></div>
            </div>
            <audio ref={audio} src={result!.demo} onEnded={() => setPlaying(false)} />
            <h5>{t('vrec.name')}<i>*</i></h5>
            <input autoFocus placeholder={t('vrec.namePlaceholder')} value={name} onChange={(e) => setName(e.target.value)} />
            <VoiceFields spec={spec} onChange={setSpec} />
          </div>
        )}
        <footer className="cr-vrec-foot">
          {step === 'record'
            ? <button className="cr-vrec-go" aria-disabled={!sample || busy} onClick={() => void generate()}>{t(busy ? 'vrec.generating' : 'vrec.generate')}</button>
            : <button className="cr-vrec-go" disabled={!name.trim() || !specReady(spec) || busy} onClick={() => void create()}>{t(busy ? 'vrec.creating' : 'vrec.create')}</button>}
        </footer>
      </div>
    </div>,
    document.body,
  )
}
