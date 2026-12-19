import { useEffect, useRef, useState } from 'react'
import { Composer } from './components/Composer'
import { LockScreen } from './components/LockScreen'
import { ReceiptCard } from './components/ReceiptCard'
import { SettingsModal } from './components/SettingsModal'
import { TopBar } from './components/TopBar'
import { completeTurn } from './lib/brain'
import { applyDossierUpdate, applyIntakeReply, baselineFromThread, groundDossierTimestamps, groundReceipt, noteIntakeAnswer, resolveReceipt } from './lib/dossier'
import { parseModelOutput } from './lib/parser'
import { buildSystemPrompt, INTAKE_START } from './lib/prompts'
import { isBrainReady } from './lib/providers'
import {
  loadDossier,
  loadIntensity,
  loadSettings,
  loadThread,
  saveDossier,
  saveIntensity,
  saveSettings,
  saveThread,
} from './lib/storage'
import type { BrainSettings, ChatMessage, ChatTurn, Dossier, Intensity } from './lib/types'
import { observeUserVoice } from './lib/voice'

const HISTORY_LIMIT = 60

let turnLock = false
let bootLock = false

export default function App() {
  const [unlocked, setUnlocked] = useState(false)
  const [settings, setSettings] = useState<BrainSettings>(() => loadSettings())
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadThread())
  const [dossier, setDossier] = useState<Dossier>(() => loadDossier())
  const [intensity, setIntensity] = useState<Intensity>(() => loadIntensity())
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fracture, setFracture] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)

  const settingsRef = useRef(settings)
  const messagesRef = useRef(messages)
  const dossierRef = useRef(dossier)
  const intensityRef = useRef(intensity)

  useEffect(() => {
    settingsRef.current = settings
    messagesRef.current = messages
    dossierRef.current = dossier
    intensityRef.current = intensity
  }, [settings, messages, dossier, intensity])

  const brainReady = isBrainReady(settings)

  useEffect(() => {
    document.documentElement.style.setProperty('--tension', String(dossier.tension))
  }, [dossier.tension])

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' })
  }, [messages, busy])

  useEffect(() => {
    if (!unlocked || bootLock) return
    bootLock = true
    if (!isBrainReady(settingsRef.current)) {
      setSettingsOpen(true)
      return
    }
    void resumeOrBegin()
  }, [unlocked])

  async function resumeOrBegin() {
    if (!isBrainReady(settingsRef.current)) return
    const currentMessages = messagesRef.current
    const currentDossier = dossierRef.current
    const last = currentMessages[currentMessages.length - 1]
    if (!currentDossier.intake.complete && currentMessages.length === 0) {
      await runTurn({ hidden: INTAKE_START })
      return
    }
    if (last?.role === 'user') {
      await runTurn({ resume: true })
    }
  }

  async function runTurn(options: { userText?: string; hidden?: string; resume?: boolean }) {
    if (turnLock) return
    if (!isBrainReady(settingsRef.current)) {
      setSettingsOpen(true)
      setError('Connect a brain before the mirror will talk.')
      return
    }

    turnLock = true
    setBusy(true)
    setError(null)

    let nextMessages = messagesRef.current
    let nextDossier = dossierRef.current

    try {
      if (options.userText) {
        const userMessage: ChatMessage = {
          id: crypto.randomUUID(),
          role: 'user',
          text: options.userText,
          createdAt: new Date().toISOString(),
        }
        nextMessages = [...nextMessages, userMessage]
        nextDossier = {
          ...nextDossier,
          voiceProfile: observeUserVoice(nextDossier.voiceProfile, options.userText),
        }
        if (!nextDossier.intake.complete) nextDossier = noteIntakeAnswer(nextDossier)
        messagesRef.current = nextMessages
        dossierRef.current = nextDossier
        setMessages(nextMessages)
        setDossier(nextDossier)
        saveThread(nextMessages)
        saveDossier(nextDossier)
      }

      const history: ChatTurn[] = nextMessages.slice(-HISTORY_LIMIT).map((message) => ({
        role: message.role,
        content: message.text,
      }))
      if (options.hidden) history.push({ role: 'user', content: options.hidden })

      const system = buildSystemPrompt(intensityRef.current, nextDossier, new Date(), nextMessages)
      const raw = await completeTurn(settingsRef.current, system, history)
      const parsed = parseModelOutput(raw)
      const wasComplete = nextDossier.intake.complete
      nextDossier = groundDossierTimestamps(applyDossierUpdate(nextDossier, parsed.dossierUpdate), nextMessages)
      if (!wasComplete) nextDossier = applyIntakeReply(nextDossier, parsed.intake)

      const justCompleted = !wasComplete && nextDossier.intake.complete
      const currentUserText = options.userText
        ?? (options.resume ? [...nextMessages].reverse().find((message) => message.role === 'user')?.text ?? null : null)
      let receipt = resolveReceipt(parsed, nextDossier, justCompleted, nextMessages, currentUserText, new Date())
      if (justCompleted && !receipt && !nextMessages.some((message) => message.receipt?.kind === 'baseline')) {
        receipt = groundReceipt(baselineFromThread(nextMessages, nextDossier), nextMessages)
      }

      const assistantMessage: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        text: parsed.message,
        createdAt: new Date().toISOString(),
        receipt,
      }
      nextMessages = [...nextMessages, assistantMessage]
      messagesRef.current = nextMessages
      dossierRef.current = nextDossier
      setMessages(nextMessages)
      setDossier(nextDossier)
      saveThread(nextMessages)
      saveDossier(nextDossier)

      if (receipt?.kind === 'contradiction') {
        setFracture(true)
        window.setTimeout(() => setFracture(false), 780)
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The mirror lost the thread.')
    } finally {
      turnLock = false
      setBusy(false)
    }
  }

  function retryFailedTurn() {
    setError(null)
    if (!dossierRef.current.intake.complete && messagesRef.current.length === 0) {
      void runTurn({ hidden: INTAKE_START })
      return
    }
    if (messagesRef.current[messagesRef.current.length - 1]?.role === 'user') {
      void runTurn({ resume: true })
    }
  }

  function changeIntensity(next: Intensity) {
    intensityRef.current = next
    setIntensity(next)
    saveIntensity(next)
  }

  function saveBrain(next: BrainSettings) {
    settingsRef.current = next
    setSettings(next)
    saveSettings(next)
    setSettingsOpen(false)
    setError(null)
    if (!dossierRef.current.intake.complete && messagesRef.current.length === 0) {
      void runTurn({ hidden: INTAKE_START })
    } else if (messagesRef.current[messagesRef.current.length - 1]?.role === 'user') {
      void runTurn({ resume: true })
    }
  }

  if (!unlocked) {
    return <LockScreen onUnlock={() => setUnlocked(true)} />
  }

  const placeholder = !brainReady
    ? 'Connect a brain to wake the mirror.'
    : !dossier.intake.complete
      ? 'Answer the mirror.'
      : 'Say it plainly.'

  return (
    <div className={`app ${fracture ? 'is-fractured' : ''}`}>
      <div className="ambient" aria-hidden="true" />
      <TopBar
        intensity={intensity}
        dossier={dossier}
        onIntensity={changeIntensity}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <div className="thread" ref={scroller}>
        {messages.length === 0 && !busy ? (
          <div className="empty">
            <p className="eyebrow">Waiting</p>
            <h2>{brainReady ? 'The mirror is waking.' : 'No brain connected yet.'}</h2>
            <p>
              {brainReady
                ? 'Intake starts as soon as the connection answers.'
                : 'Open the brain button and save a provider key on this PC. Nothing is uploaded to Doppel itself.'}
            </p>
          </div>
        ) : null}

        {messages.map((message) => (
          <div key={message.id} className={`row ${message.role}`}>
            <article className={`bubble ${message.role}`}>
              <p>{message.text}</p>
              <time dateTime={message.createdAt}>{formatTime(message.createdAt)}</time>
            </article>
            {message.receipt ? <ReceiptCard receipt={message.receipt} /> : null}
          </div>
        ))}

        {busy ? <p className="thinking">The mirror is reading you.</p> : null}
        {error ? (
          <div className="thread-error" role="alert">
            <p>{error}</p>
            <button type="button" onClick={retryFailedTurn} disabled={busy}>Retry</button>
          </div>
        ) : null}
      </div>

      <Composer
        disabled={busy || !brainReady}
        placeholder={placeholder}
        onSend={(text) => void runTurn({ userText: text })}
      />

      {settingsOpen ? (
        <SettingsModal settings={settings} onClose={() => setSettingsOpen(false)} onSave={saveBrain} />
      ) : null}
    </div>
  )
}

function formatTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}
