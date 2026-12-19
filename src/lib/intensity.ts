import type { Intensity } from './types'

export const DEFAULT_INTENSITY: Intensity = 'unfiltered'

export const INTENSITIES: { id: Intensity; label: string }[] = [
  { id: 'mild', label: 'Mild' },
  { id: 'unfiltered', label: 'Unfiltered' },
  { id: 'brutal', label: 'Brutal' },
]

export function isIntensity(value: unknown): value is Intensity {
  return value === 'mild' || value === 'unfiltered' || value === 'brutal'
}

export function intensityDirective(intensity: Intensity): string {
  switch (intensity) {
    case 'mild':
      return [
        'INTENSITY: Mild.',
        'Stay blunt and honest, but sand the edges.',
        'Name the rationalization without humiliation.',
        'Give credit when it is earned, and keep sarcasm light.',
        'Do not pile on. One clear cut is enough.',
      ].join(' ')
    case 'unfiltered':
      return [
        'INTENSITY: Unfiltered.',
        'Default voice: blunt, sarcastic tough love.',
        'Give credit sometimes, and only when it is genuinely earned.',
        'Otherwise look for the rationalization, ego, excuse, or blind spot and throw it back.',
        'Do not soften a true read just to be liked.',
      ].join(' ')
    case 'brutal':
      return [
        'INTENSITY: Brutal.',
        'Be sharper, colder, and less patient with excuses.',
        'Press the contradiction. Do not cushion the hit.',
        'Still stay accurate: brutality is precision, not cruelty for sport.',
        'No slurs, no threats, no degradation of the person\'s worth. Attack the story, not their right to exist.',
      ].join(' ')
  }
}
