import { emptyVoiceProfile } from './voice'
import type {
  ChatMessage,
  Dossier,
  DossierUpdate,
  IntakeUpdate,
  ParsedTurn,
  Quote,
  Receipt,
  TraitUpdate,
} from './types'

export const INTAKE_TOTAL = 7

export function emptyDossier(): Dossier {
  return {
    traits: [],
    patterns: [],
    quotes: [],
    voiceProfile: emptyVoiceProfile(),
    tension: 12,
    intake: {
      complete: false,
      started: false,
      step: 0,
      total: INTAKE_TOTAL,
      answers: 0,
    },
  }
}

export function clampTension(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(100, Math.round(value)))
}

export function applyDossierUpdate(dossier: Dossier, update: DossierUpdate | null): Dossier {
  if (!update) return dossier

  const next: Dossier = {
    ...dossier,
    traits: dossier.traits.map((trait) => ({ ...trait, quotes: [...trait.quotes], debateNotes: [...trait.debateNotes] })),
    patterns: dossier.patterns.map((pattern) => ({ ...pattern })),
    quotes: [...dossier.quotes],
    voiceProfile: { ...dossier.voiceProfile, slang: [...dossier.voiceProfile.slang], crutches: [...dossier.voiceProfile.crutches] },
  }

  for (const incoming of update.traits ?? []) {
    upsertTrait(next, incoming)
  }

  for (const incoming of update.patterns ?? []) {
    const existing = next.patterns.find((pattern) => pattern.id === incoming.id)
    if (existing) {
      if (incoming.label) existing.label = incoming.label
      if (incoming.summary) existing.summary = incoming.summary
      existing.count = typeof incoming.count === 'number' ? Math.max(1, Math.round(incoming.count)) : existing.count + 1
    } else if (incoming.label && incoming.summary) {
      next.patterns.push({
        id: incoming.id,
        label: incoming.label,
        summary: incoming.summary,
        count: typeof incoming.count === 'number' ? Math.max(1, Math.round(incoming.count)) : 1,
      })
    }
  }

  for (const quote of update.quotes ?? []) appendQuote(next.quotes, quote)

  if (update.voiceProfile) {
    const voice = update.voiceProfile
    if (voice.notes) next.voiceProfile.notes = voice.notes
    if (voice.capitalization) next.voiceProfile.capitalization = voice.capitalization
    if (voice.punctuation) next.voiceProfile.punctuation = voice.punctuation
    if (voice.pacing) next.voiceProfile.pacing = voice.pacing
    if (voice.humor) next.voiceProfile.humor = voice.humor
    if (voice.slang?.length) next.voiceProfile.slang = unique([...next.voiceProfile.slang, ...voice.slang]).slice(0, 16)
    if (voice.crutches?.length) next.voiceProfile.crutches = unique([...next.voiceProfile.crutches, ...voice.crutches]).slice(0, 12)
  }

  if (typeof update.tension === 'number') next.tension = clampTension(update.tension)
  return next
}

function upsertTrait(dossier: Dossier, incoming: TraitUpdate): void {
  const existing = dossier.traits.find((trait) => trait.id === incoming.id)
  if (!existing) {
    if (!incoming.label || !incoming.summary) return
    const status = incoming.status === 'revised' && !incoming.debateNote ? 'active' : (incoming.status ?? 'active')
    dossier.traits.push({
      id: incoming.id,
      label: incoming.label,
      summary: incoming.summary,
      confidence: clampConfidence(incoming.confidence ?? 0.55),
      status,
      quotes: incoming.quotes ? [...incoming.quotes] : [],
      debateNotes: incoming.debateNote ? [incoming.debateNote] : [],
    })
    return
  }

  if (incoming.label) existing.label = incoming.label
  if (incoming.summary && incoming.status !== 'revised') existing.summary = incoming.summary
  if (typeof incoming.confidence === 'number') existing.confidence = clampConfidence(incoming.confidence)
  for (const quote of incoming.quotes ?? []) appendQuote(existing.quotes, quote)

  if (incoming.status === 'contested') {
    existing.status = 'contested'
    if (incoming.debateNote) existing.debateNotes.push(incoming.debateNote)
    return
  }

  if (incoming.status === 'revised') {
    // A trait changes only when the user fought it and the mirror was convinced.
    if (!incoming.debateNote?.trim()) return
    existing.status = 'revised'
    if (incoming.summary) existing.summary = incoming.summary
    existing.debateNotes.push(incoming.debateNote.trim())
    return
  }

  if (incoming.status === 'active') existing.status = 'active'
}

export function noteIntakeAnswer(dossier: Dossier): Dossier {
  if (dossier.intake.complete) return dossier
  return {
    ...dossier,
    intake: {
      ...dossier.intake,
      started: true,
      answers: dossier.intake.answers + 1,
    },
  }
}

export function applyIntakeReply(dossier: Dossier, intake: IntakeUpdate | null): Dossier {
  if (dossier.intake.complete) return dossier
  const answers = dossier.intake.answers
  const suggested = typeof intake?.step === 'number' ? Math.round(intake.step) : answers + 1
  const step = Math.max(dossier.intake.step, 1, Math.min(INTAKE_TOTAL, suggested))
  const complete = (intake?.complete === true && answers >= 6) || answers >= INTAKE_TOTAL

  return {
    ...dossier,
    intake: {
      ...dossier.intake,
      started: true,
      answers,
      step: complete ? INTAKE_TOTAL : step,
      total: INTAKE_TOTAL,
      complete,
    },
  }
}

export function resolveReceipt(parsed: ParsedTurn, dossier: Dossier, justCompletedIntake: boolean): Receipt | null {
  if (parsed.receipt) return parsed.receipt
  if (!justCompletedIntake) return null
  const lines = dossier.traits.slice(0, 4).map((trait) => `${trait.label}: ${trait.summary}`)
  return {
    kind: 'baseline',
    title: 'Baseline Read',
    body: lines.length
      ? lines.join(' ')
      : 'The intake is on record. The mirror will use what you said. It will not hand you the file.',
    quote: dossier.quotes[0] ?? null,
  }
}

export function baselineFromThread(messages: ChatMessage[], dossier: Dossier): Receipt {
  const quote = [...messages].reverse().find((message) => message.role === 'user')
  return {
    kind: 'baseline',
    title: 'Baseline Read',
    body: dossier.traits.length
      ? dossier.traits.slice(0, 3).map((trait) => trait.summary).join(' ')
      : 'Seven answers are on record. The mirror has a first read, and it will spend the rest of the conversation testing it.',
    quote: quote ? { text: quote.text, at: quote.createdAt } : null,
  }
}

function appendQuote(list: Quote[], quote: Quote): void {
  const text = quote.text.trim()
  if (!text) return
  if (list.some((item) => item.text === text)) return
  list.push({ text, at: quote.at })
}

function clampConfidence(value: number): number {
  if (!Number.isFinite(value)) return 0.5
  return Math.max(0, Math.min(1, value))
}

function unique(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))]
}

export function summarizeDossier(dossier: Dossier): string {
  return JSON.stringify({
    tension: dossier.tension,
    intake: dossier.intake,
    traits: dossier.traits.map((trait) => ({
      id: trait.id,
      label: trait.label,
      summary: trait.summary,
      confidence: trait.confidence,
      status: trait.status,
      quotes: trait.quotes.slice(-3),
      debateNotes: trait.debateNotes.slice(-3),
    })),
    patterns: dossier.patterns.slice(-8),
    quotes: dossier.quotes.slice(-12),
    voiceProfile: {
      notes: dossier.voiceProfile.notes,
      slang: dossier.voiceProfile.slang,
      capitalization: dossier.voiceProfile.capitalization,
      punctuation: dossier.voiceProfile.punctuation,
      pacing: dossier.voiceProfile.pacing,
      humor: dossier.voiceProfile.humor,
      crutches: dossier.voiceProfile.crutches,
    },
  })
}
