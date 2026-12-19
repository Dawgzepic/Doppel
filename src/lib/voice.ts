import type { VoiceProfile } from './types'

const CRUTCHES = ['like', 'literally', 'honestly', 'basically', 'idk', 'tbh', 'lol', 'lmao', 'kinda', 'sort of', 'i mean', 'you know']
const SLANG = ['gonna', 'wanna', 'gotta', 'nah', 'yeah', 'yep', 'bro', 'dude', 'lowkey', 'highkey', 'sus', 'mid', 'bet', 'fr']

export function emptyVoiceProfile(): VoiceProfile {
  return {
    notes: 'No voice sample yet.',
    slang: [],
    capitalization: 'unknown',
    punctuation: 'unknown',
    pacing: 'unknown',
    humor: 'unknown',
    crutches: [],
    samples: 0,
    avgLength: 0,
    lowercaseRatio: 0,
  }
}

export function observeUserVoice(profile: VoiceProfile, text: string): VoiceProfile {
  const trimmed = text.trim()
  if (!trimmed) return profile

  const samples = profile.samples + 1
  const avgLength = (profile.avgLength * profile.samples + trimmed.length) / samples
  const letters = trimmed.replace(/[^a-zA-Z]/g, '')
  const lower = letters.replace(/[^a-z]/g, '').length
  const sampleLower = letters.length ? lower / letters.length : 0
  const lowercaseRatio = (profile.lowercaseRatio * profile.samples + sampleLower) / samples

  const lowerText = trimmed.toLowerCase()
  const slang = unique([...profile.slang, ...SLANG.filter((word) => hasWord(lowerText, word))]).slice(0, 16)
  const crutches = unique([...profile.crutches, ...CRUTCHES.filter((word) => lowerText.includes(word))]).slice(0, 12)

  const capitalization = lowercaseRatio > 0.92 ? 'mostly lowercase' : lowercaseRatio < 0.55 ? 'heavy capitalization' : 'mixed case'
  const punctuation = describePunctuation(trimmed, profile.punctuation)
  const pacing = avgLength < 40 ? 'short bursts' : avgLength < 140 ? 'medium turns' : 'long turns'
  const humor = /lol|lmao|haha|😂|💀/.test(lowerText) || profile.humor === 'uses laugh markers'
    ? 'uses laugh markers'
    : profile.humor === 'unknown' ? 'dry or unmarked' : profile.humor

  const notes = [
    `Writes in ${capitalization}.`,
    `Punctuation: ${punctuation}.`,
    `Pacing: ${pacing}.`,
    slang.length ? `Slang: ${slang.join(', ')}.` : 'Little slang so far.',
    crutches.length ? `Crutches: ${crutches.join(', ')}.` : 'No strong verbal crutches yet.',
    `Humor: ${humor}.`,
  ].join(' ')

  return {
    notes,
    slang,
    capitalization,
    punctuation,
    pacing,
    humor,
    crutches,
    samples,
    avgLength,
    lowercaseRatio,
  }
}

function describePunctuation(text: string, previous: string): string {
  if (text.includes('...')) return 'uses ellipses'
  if (/[!?]{2,}/.test(text)) return 'stacks punctuation'
  if (!/[.!?]$/.test(text) && text.length > 12) return 'often drops the final stop'
  if (previous !== 'unknown') return previous
  return 'standard stops'
}

function hasWord(text: string, word: string): boolean {
  return new RegExp(`\\b${escapeRegExp(word)}\\b`, 'i').test(text)
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function unique(values: string[]): string[] {
  return [...new Set(values)]
}
