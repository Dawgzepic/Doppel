import { emptyDossier } from './dossier'
import { DEFAULT_INTENSITY, isIntensity } from './intensity'
import { defaultSettings, PROVIDERS } from './providers'
import { emptyVoiceProfile } from './voice'
import type { BrainSettings, ChatMessage, Dossier, Intensity, ProviderId } from './types'

const SETTINGS_KEY = 'doppel.v1.settings'
const THREAD_KEY = 'doppel.v1.thread'
const DOSSIER_KEY = 'doppel.v1.dossier'
const INTENSITY_KEY = 'doppel.v1.intensity'

export function loadSettings(): BrainSettings {
  const fallback = defaultSettings()
  const raw = readJson<Partial<BrainSettings>>(SETTINGS_KEY)
  if (!raw) return fallback
  const provider = PROVIDERS.some((item) => item.id === raw.provider) ? (raw.provider as ProviderId) : fallback.provider
  const info = PROVIDERS.find((item) => item.id === provider)
  return {
    provider,
    model: typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim() : (info?.defaultModel ?? fallback.model),
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey : '',
  }
}

export function saveSettings(settings: BrainSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
}

export function loadThread(): ChatMessage[] {
  const raw = readJson<ChatMessage[]>(THREAD_KEY)
  if (!Array.isArray(raw)) return []
  return raw.filter((message) => message && (message.role === 'user' || message.role === 'assistant') && typeof message.text === 'string')
}

export function saveThread(messages: ChatMessage[]): void {
  localStorage.setItem(THREAD_KEY, JSON.stringify(messages))
}

export function loadDossier(): Dossier {
  const raw = readJson<Partial<Dossier>>(DOSSIER_KEY)
  const base = emptyDossier()
  if (!raw) return base
  return {
    traits: Array.isArray(raw.traits) ? raw.traits : [],
    patterns: Array.isArray(raw.patterns) ? raw.patterns : [],
    quotes: Array.isArray(raw.quotes) ? raw.quotes : [],
    voiceProfile: { ...emptyVoiceProfile(), ...(raw.voiceProfile ?? {}) },
    tension: typeof raw.tension === 'number' ? raw.tension : base.tension,
    intake: { ...base.intake, ...(raw.intake ?? {}) },
  }
}

export function saveDossier(dossier: Dossier): void {
  localStorage.setItem(DOSSIER_KEY, JSON.stringify(dossier))
}

export function loadIntensity(): Intensity {
  const raw = localStorage.getItem(INTENSITY_KEY)
  return isIntensity(raw) ? raw : DEFAULT_INTENSITY
}

export function saveIntensity(intensity: Intensity): void {
  localStorage.setItem(INTENSITY_KEY, intensity)
}

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}
