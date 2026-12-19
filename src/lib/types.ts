export type ProviderId = 'openai' | 'xai' | 'gemini' | 'anthropic' | 'ollama'

export type Intensity = 'mild' | 'unfiltered' | 'brutal'

export type TraitStatus = 'active' | 'contested' | 'revised'

export type ReceiptKind = 'baseline' | 'contradiction' | 'proof' | 'revised'

export interface BrainSettings {
  provider: ProviderId
  model: string
  apiKey: string
}

export interface Quote {
  text: string
  at: string
}

export interface Trait {
  id: string
  label: string
  summary: string
  confidence: number
  status: TraitStatus
  quotes: Quote[]
  debateNotes: string[]
}

export interface Pattern {
  id: string
  label: string
  summary: string
  count: number
}

export interface VoiceProfile {
  notes: string
  slang: string[]
  capitalization: string
  punctuation: string
  pacing: string
  humor: string
  crutches: string[]
  samples: number
  avgLength: number
  lowercaseRatio: number
}

export interface IntakeState {
  complete: boolean
  started: boolean
  step: number
  total: number
  answers: number
}

export interface Dossier {
  traits: Trait[]
  patterns: Pattern[]
  quotes: Quote[]
  voiceProfile: VoiceProfile
  tension: number
  intake: IntakeState
}

export interface Receipt {
  kind: ReceiptKind
  title: string
  body: string
  quote: Quote | null
  traitId?: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  createdAt: string
  receipt?: Receipt | null
}

export interface TraitUpdate {
  id: string
  label?: string
  summary?: string
  confidence?: number
  status?: TraitStatus
  quotes?: Quote[]
  debateNote?: string
}

export interface PatternUpdate {
  id: string
  label?: string
  summary?: string
  count?: number
}

export interface VoiceUpdate {
  notes?: string
  slang?: string[]
  capitalization?: string
  punctuation?: string
  pacing?: string
  humor?: string
  crutches?: string[]
}

export interface DossierUpdate {
  traits?: TraitUpdate[]
  patterns?: PatternUpdate[]
  quotes?: Quote[]
  voiceProfile?: VoiceUpdate
  tension?: number
}

export interface IntakeUpdate {
  complete?: boolean
  step?: number
  total?: number
}

export interface ParsedTurn {
  message: string
  receipt: Receipt | null
  dossierUpdate: DossierUpdate | null
  intake: IntakeUpdate | null
  fallback: boolean
}

export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
}

export interface ProviderRequest {
  url: string
  headers: Record<string, string>
  body: unknown
}
