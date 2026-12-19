import type { DossierUpdate, IntakeUpdate, ParsedTurn, Quote, Receipt, ReceiptKind, TraitStatus } from './types'

const RECEIPT_KINDS: ReceiptKind[] = ['baseline', 'contradiction', 'proof', 'revised']
const TRAIT_STATUSES: TraitStatus[] = ['active', 'contested', 'revised']

const CUT_OFF_REPLY = 'The mirror\'s reply got cut off. Tap Retry to try again.'

export function parseModelOutput(raw: string): ParsedTurn {
  const text = raw.trim()
  const jsonText = findJsonObject(text)
  if (jsonText) {
    try {
      const parsed = JSON.parse(jsonText) as unknown
      const normalized = normalizeTurn(parsed)
      if (normalized) return normalized
    } catch {
      // Fall through to truncated-JSON recovery.
    }
  }

  const recovered = recoverTurn(text)
  if (recovered) return recovered

  const stripped = stripFences(text)
  if (looksLikeRawJson(stripped) || looksLikeRawJson(text)) {
    throw new Error(CUT_OFF_REPLY)
  }

  return {
    message: stripped || '…',
    receipt: null,
    dossierUpdate: null,
    intake: null,
    fallback: true,
  }
}

function recoverTurn(text: string): ParsedTurn | null {
  const message = extractJsonStringField(text, 'message')
    ?? extractJsonStringField(text, 'reply')
    ?? extractJsonStringField(text, 'text')
  if (!message) return null
  if (looksLikeRawJson(message)) return null
  return {
    message,
    receipt: null,
    dossierUpdate: null,
    intake: null,
    fallback: true,
  }
}

function looksLikeRawJson(text: string): boolean {
  const trimmed = text.trim()
  return trimmed.startsWith('{') && trimmed.includes('"message"')
}

function extractJsonStringField(text: string, field: string): string | null {
  const key = `"${field}"`
  let searchFrom = 0
  while (searchFrom < text.length) {
    const keyIndex = text.indexOf(key, searchFrom)
    if (keyIndex < 0) return null
    let index = keyIndex + key.length
    while (index < text.length && /\s/.test(text[index] ?? '')) index += 1
    if (text[index] !== ':') {
      searchFrom = keyIndex + key.length
      continue
    }
    index += 1
    while (index < text.length && /\s/.test(text[index] ?? '')) index += 1
    if (text[index] !== '"') {
      searchFrom = keyIndex + key.length
      continue
    }
    const value = readJsonString(text, index + 1)
    return value?.trim() ? value : null
  }
  return null
}

function readJsonString(text: string, start: number): string | null {
  let out = ''
  for (let index = start; index < text.length; index += 1) {
    const char = text[index]
    if (char === '"') return out
    if (char !== '\\') {
      out += char
      continue
    }
    const next = text[index + 1]
    if (next === undefined) return out || null
    if (next === 'n') out += '\n'
    else if (next === 't') out += '\t'
    else if (next === 'r') out += '\r'
    else if (next === '"' || next === '\\' || next === '/') out += next
    else if (next === 'u') {
      const hex = text.slice(index + 2, index + 6)
      if (/^[0-9a-fA-F]{4}$/.test(hex)) {
        out += String.fromCharCode(Number.parseInt(hex, 16))
        index += 4
      } else {
        out += next
      }
    } else {
      out += next
    }
    index += 1
  }
  return out || null
}

function normalizeTurn(value: unknown): ParsedTurn | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const message = firstString(record.message, record.reply, record.text)
  if (!message) return null

  return {
    message,
    receipt: normalizeReceipt(record.receipt),
    dossierUpdate: normalizeDossierUpdate(record.dossierUpdate ?? record.dossier),
    intake: normalizeIntake(record.intake),
    fallback: false,
  }
}

function normalizeReceipt(value: unknown): Receipt | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const kind = RECEIPT_KINDS.includes(record.kind as ReceiptKind) ? (record.kind as ReceiptKind) : null
  const title = firstString(record.title)
  const body = firstString(record.body, record.summary)
  if (!kind || !title || !body) return null
  return {
    kind,
    title,
    body,
    quote: normalizeQuote(record.quote),
    traitId: firstString(record.traitId) ?? undefined,
  }
}

function normalizeDossierUpdate(value: unknown): DossierUpdate | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const update: DossierUpdate = {}

  if (Array.isArray(record.traits)) {
    update.traits = record.traits.flatMap((item) => {
      if (!item || typeof item !== 'object') return []
      const trait = item as Record<string, unknown>
      const id = firstString(trait.id)
      if (!id) return []
      const status = TRAIT_STATUSES.includes(trait.status as TraitStatus) ? (trait.status as TraitStatus) : undefined
      return [{
        id,
        label: firstString(trait.label) ?? undefined,
        summary: firstString(trait.summary) ?? undefined,
        confidence: typeof trait.confidence === 'number' ? trait.confidence : undefined,
        status,
        quotes: normalizeQuotes(trait.quotes),
        debateNote: firstString(trait.debateNote, trait.debateNotes) ?? undefined,
      }]
    })
  }

  if (Array.isArray(record.patterns)) {
    update.patterns = record.patterns.flatMap((item) => {
      if (!item || typeof item !== 'object') return []
      const pattern = item as Record<string, unknown>
      const id = firstString(pattern.id)
      if (!id) return []
      return [{
        id,
        label: firstString(pattern.label) ?? undefined,
        summary: firstString(pattern.summary) ?? undefined,
        count: typeof pattern.count === 'number' ? pattern.count : undefined,
      }]
    })
  }

  if (Array.isArray(record.quotes)) update.quotes = normalizeQuotes(record.quotes)

  if (record.voiceProfile && typeof record.voiceProfile === 'object') {
    const voice = record.voiceProfile as Record<string, unknown>
    update.voiceProfile = {
      notes: firstString(voice.notes) ?? undefined,
      slang: stringList(voice.slang),
      capitalization: firstString(voice.capitalization) ?? undefined,
      punctuation: firstString(voice.punctuation) ?? undefined,
      pacing: firstString(voice.pacing) ?? undefined,
      humor: firstString(voice.humor) ?? undefined,
      crutches: stringList(voice.crutches),
    }
  }

  if (typeof record.tension === 'number') update.tension = record.tension
  return update
}

function normalizeIntake(value: unknown): IntakeUpdate | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  return {
    complete: typeof record.complete === 'boolean' ? record.complete : undefined,
    step: typeof record.step === 'number' ? record.step : undefined,
    total: typeof record.total === 'number' ? record.total : undefined,
  }
}

function normalizeQuotes(value: unknown): Quote[] | undefined {
  if (!Array.isArray(value)) return undefined
  const quotes = value.flatMap((item) => {
    const quote = normalizeQuote(item)
    return quote ? [quote] : []
  })
  return quotes
}

function normalizeQuote(value: unknown): Quote | null {
  if (typeof value === 'string' && value.trim()) {
    return { text: value.trim(), at: '' }
  }
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const text = firstString(record.text, record.quote)
  if (!text) return null
  return { text, at: firstString(record.at, record.date, record.createdAt) ?? '' }
}

function findJsonObject(text: string): string | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const sources = fenced ? [fenced[1], text] : [text]
  for (const source of sources) {
    const extracted = extractBalancedObject(source)
    if (extracted) return extracted
  }
  return null
}

function extractBalancedObject(text: string): string | null {
  const start = text.indexOf('{')
  if (start < 0) return null
  let depth = 0
  let inString = false
  let escape = false
  for (let i = start; i < text.length; i += 1) {
    const char = text[i]
    if (inString) {
      if (escape) escape = false
      else if (char === '\\') escape = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') inString = true
    else if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) return text.slice(start, i + 1)
    }
  }
  return null
}

function stripFences(text: string): string {
  return text.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim()
}

function firstString(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return null
}

function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const items = value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map((item) => item.trim())
  return items
}
