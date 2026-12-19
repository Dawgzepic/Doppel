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

const RECEIPT_COOLDOWN_USER_MESSAGES = 8
const RECEIPT_COOLDOWN_MS = 24 * 60 * 60 * 1000

export function resolveReceipt(
  parsed: ParsedTurn,
  dossier: Dossier,
  justCompletedIntake: boolean,
  messages: ChatMessage[] = [],
  currentUserText: string | null = null,
  now: Date = new Date(),
): Receipt | null {
  const proposed = parsed.receipt
    ? groundReceipt(parsed.receipt, messages)
    : null

  if (proposed?.kind === 'baseline') {
    if (!justCompletedIntake || threadHasBaseline(messages)) return null
    return proposed
  }

  if (proposed?.kind === 'revised') {
    const revised = dossier.traits.some((trait) => trait.status === 'revised')
    return revised ? proposed : null
  }

  if (proposed && (proposed.kind === 'contradiction' || proposed.kind === 'proof')) {
    if (receiptOnCooldown(messages, now)) return null
    if (proposed.quote && currentUserText && quotesMatch(proposed.quote.text, currentUserText)) return null
    if (proposed.quote && !findUserMessage(proposed.quote.text, earlierUserMessages(messages, currentUserText))) return null
    return proposed
  }

  if (proposed) return null
  if (!justCompletedIntake || threadHasBaseline(messages)) return null
  const lines = dossier.traits.slice(0, 4).map((trait) => `${trait.label}: ${trait.summary}`)
  return groundReceipt({
    kind: 'baseline',
    title: 'Baseline Read',
    body: lines.length
      ? lines.join(' ')
      : 'The intake is on record. The mirror will use what you said. It will not hand you the file.',
    quote: dossier.quotes[0] ?? null,
  }, messages)
}

export function groundDossierTimestamps(dossier: Dossier, messages: ChatMessage[]): Dossier {
  return {
    ...dossier,
    quotes: dossier.quotes.map((quote) => groundQuote(quote, messages)),
    traits: dossier.traits.map((trait) => ({
      ...trait,
      quotes: trait.quotes.map((quote) => groundQuote(quote, messages)),
    })),
  }
}

export function groundReceipt(receipt: Receipt, messages: ChatMessage[]): Receipt {
  if (!receipt.quote) return receipt
  return { ...receipt, quote: groundQuote(receipt.quote, messages) }
}

function groundQuote(quote: Quote, messages: ChatMessage[]): Quote {
  const match = findUserMessage(quote.text, messages.filter((message) => message.role === 'user'))
  return { text: quote.text, at: match?.createdAt ?? '' }
}

function threadHasBaseline(messages: ChatMessage[]): boolean {
  return messages.some((message) => message.receipt?.kind === 'baseline')
}

function receiptOnCooldown(messages: ChatMessage[], now: Date): boolean {
  let userMessagesAfter = 0
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message.role === 'user') userMessagesAfter += 1
    if (!message.receipt) continue
    const shownAt = new Date(message.createdAt).getTime()
    const withinDay = Number.isFinite(shownAt) && now.getTime() - shownAt < RECEIPT_COOLDOWN_MS
    const withinRecentTurns = userMessagesAfter <= RECEIPT_COOLDOWN_USER_MESSAGES
    return withinDay || withinRecentTurns
  }
  return false
}

function earlierUserMessages(messages: ChatMessage[], currentUserText: string | null): ChatMessage[] {
  const users = messages.filter((message) => message.role === 'user')
  if (!currentUserText || users.length === 0) return users
  const last = users[users.length - 1]
  if (last && quotesMatch(last.text, currentUserText)) return users.slice(0, -1)
  return users
}

function findUserMessage(quote: string, messages: ChatMessage[]): ChatMessage | null {
  const needle = normalizeQuote(quote)
  if (!needle) return null
  const exact = [...messages].reverse().find((message) => message.text === quote || normalizeQuote(message.text) === needle)
  if (exact) return exact
  return [...messages].reverse().find((message) => {
    const haystack = normalizeQuote(message.text)
    return haystack.includes(needle) || needle.includes(haystack)
  }) ?? null
}

function quotesMatch(left: string, right: string): boolean {
  const a = normalizeQuote(left)
  const b = normalizeQuote(right)
  if (!a || !b) return false
  return a === b || a.includes(b) || b.includes(a)
}

function normalizeQuote(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase()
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
