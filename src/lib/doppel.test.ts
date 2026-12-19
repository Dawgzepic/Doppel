import { describe, expect, it } from 'vitest'
import { applyDossierUpdate, applyIntakeReply, emptyDossier, noteIntakeAnswer } from './dossier'
import { DEFAULT_INTENSITY, intensityDirective } from './intensity'
import { parseModelOutput } from './parser'
import { PIN_DIGEST, hashPin, verifyEnteredPin, verifyPinDigest } from './pin'
import { buildSystemPrompt } from './prompts'
import { buildChatRequest, extractAssistantText } from './providers'

describe('PIN SHA-256 verification', () => {
  it('hashes with SHA-256 and accepts only the matching digest', async () => {
    const sample = '135790'
    const digest = await hashPin(sample)
    expect(digest).toMatch(/^[0-9a-f]{64}$/)
    expect(digest).toBe(await hashPin(sample))
    expect(await verifyPinDigest(sample, digest)).toBe(true)
    expect(await verifyPinDigest('135791', digest)).toBe(false)
  })

  it('stores a SHA-256 digest for the lock and rejects malformed or wrong PINs', async () => {
    expect(PIN_DIGEST).toMatch(/^[0-9a-f]{64}$/)
    expect(PIN_DIGEST).not.toBe(await hashPin('000000'))
    expect(PIN_DIGEST).not.toBe(await hashPin('123456'))
    expect(await verifyEnteredPin('000000')).toBe(false)
    expect(await verifyEnteredPin('12')).toBe(false)
    expect(await verifyEnteredPin('abcdef')).toBe(false)
  })
})

describe('dossier parsing and state updates', () => {
  it('reads a raw JSON contract', () => {
    const parsed = parseModelOutput(JSON.stringify({
      message: 'You said the quiet part.',
      receipt: {
        kind: 'contradiction',
        title: 'Same excuse, new week',
        body: 'You already used this line.',
        quote: { text: 'I was going to start Monday.', at: '2026-12-01T10:00:00.000Z' },
      },
      dossierUpdate: { tension: 64 },
      intake: { complete: false, step: 2, total: 7 },
    }))

    expect(parsed.fallback).toBe(false)
    expect(parsed.message).toBe('You said the quiet part.')
    expect(parsed.receipt?.kind).toBe('contradiction')
    expect(parsed.receipt?.quote?.text).toBe('I was going to start Monday.')
    expect(parsed.dossierUpdate?.tension).toBe(64)
  })

  it('unwraps markdown fences and falls back to plain text', () => {
    const fenced = parseModelOutput('```json\n{"message":"Still here.","receipt":null}\n```')
    expect(fenced.fallback).toBe(false)
    expect(fenced.message).toBe('Still here.')

    const plain = parseModelOutput('No file for you. Just the read.')
    expect(plain.fallback).toBe(true)
    expect(plain.message).toBe('No file for you. Just the read.')
    expect(plain.receipt).toBeNull()
  })

  it('updates traits, quotes, and tension, and revises a trait only after a fight', () => {
    let dossier = emptyDossier()
    dossier = applyDossierUpdate(dossier, {
      traits: [{
        id: 'monday',
        label: 'Monday myth',
        summary: 'Starts are postponed to a cleaner day.',
        confidence: 0.7,
        status: 'active',
        quotes: [{ text: 'I was going to start Monday.', at: '2026-12-01T10:00:00.000Z' }],
      }],
      quotes: [{ text: 'I was going to start Monday.', at: '2026-12-01T10:00:00.000Z' }],
      tension: 140,
    })

    expect(dossier.traits).toHaveLength(1)
    expect(dossier.quotes[0]?.text).toBe('I was going to start Monday.')
    expect(dossier.tension).toBe(100)

    const unconvinced = applyDossierUpdate(dossier, {
      traits: [{ id: 'monday', status: 'revised', summary: 'Maybe not.' }],
    })
    expect(unconvinced.traits[0]?.status).toBe('active')
    expect(unconvinced.traits[0]?.summary).toBe('Starts are postponed to a cleaner day.')

    const revised = applyDossierUpdate(dossier, {
      traits: [{
        id: 'monday',
        status: 'revised',
        summary: 'The delay was a real constraint, not a ritual.',
        debateNote: 'User fought this trait and the mirror revised it.',
      }],
    })
    expect(revised.traits[0]?.status).toBe('revised')
    expect(revised.traits[0]?.debateNotes[0]).toContain('fought')
  })

  it('advances intake and completes only after enough answers', () => {
    let dossier = emptyDossier()
    dossier = applyIntakeReply(dossier, { step: 1, complete: false })
    expect(dossier.intake.step).toBe(1)
    expect(dossier.intake.complete).toBe(false)

    dossier = noteIntakeAnswer(dossier)
    dossier = applyIntakeReply(dossier, { complete: true, step: 2 })
    expect(dossier.intake.complete).toBe(false)

    for (let i = 0; i < 5; i += 1) dossier = noteIntakeAnswer(dossier)
    expect(dossier.intake.answers).toBe(6)
    dossier = applyIntakeReply(dossier, { complete: true, step: 7 })
    expect(dossier.intake.complete).toBe(true)
  })
})

describe('intensity dial', () => {
  it('defaults to Unfiltered and changes the next-reply directive', () => {
    expect(DEFAULT_INTENSITY).toBe('unfiltered')
    const mild = intensityDirective('mild')
    const unfiltered = intensityDirective('unfiltered')
    const brutal = intensityDirective('brutal')
    expect(mild).toContain('Mild')
    expect(unfiltered).toContain('Unfiltered')
    expect(brutal).toContain('Brutal')
    expect(mild).not.toBe(brutal)

    const dossier = emptyDossier()
    expect(buildSystemPrompt('mild', dossier)).toContain('INTENSITY: Mild.')
    expect(buildSystemPrompt('brutal', dossier)).toContain('INTENSITY: Brutal.')
    expect(buildSystemPrompt('unfiltered', dossier)).toContain('INTENSITY: Unfiltered.')
  })
})

describe('provider request formatting', () => {
  const messages = [{ role: 'user' as const, content: 'Look at this.' }]

  it('formats OpenAI and xAI chat completions', () => {
    const openai = buildChatRequest({ provider: 'openai', model: 'gpt-4.1', apiKey: 'test-key' }, 'sys', messages)
    expect(openai.url).toBe('https://api.openai.com/v1/chat/completions')
    expect(openai.headers.Authorization).toBe('Bearer test-key')
    expect(openai.body).toMatchObject({ model: 'gpt-4.1' })

    const xai = buildChatRequest({ provider: 'xai', model: 'grok-3', apiKey: 'xai-key' }, 'sys', messages)
    expect(xai.url).toBe('https://api.x.ai/v1/chat/completions')
    expect(xai.headers.Authorization).toBe('Bearer xai-key')
    expect((xai.body as { model: string }).model).toBe('grok-3')
  })

  it('formats Gemini, Anthropic, and Ollama requests', () => {
    const gemini = buildChatRequest({ provider: 'gemini', model: 'gemini-2.5-flash', apiKey: 'gem-key' }, 'sys', messages)
    expect(gemini.url).toContain('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent')
    expect(gemini.url).toContain('key=gem-key')

    const anthropic = buildChatRequest({ provider: 'anthropic', model: 'claude-sonnet-4-5', apiKey: 'ant-key' }, 'sys', messages)
    expect(anthropic.url).toBe('https://api.anthropic.com/v1/messages')
    expect(anthropic.headers['anthropic-dangerous-direct-browser-access']).toBe('true')
    expect(anthropic.headers['x-api-key']).toBe('ant-key')
    expect(anthropic.headers['anthropic-version']).toBe('2023-06-01')

    const ollama = buildChatRequest({ provider: 'ollama', model: 'llama3.2', apiKey: '' }, 'sys', messages)
    expect(ollama.url).toBe('http://localhost:11434/api/chat')
    expect((ollama.body as { stream: boolean }).stream).toBe(false)
  })

  it('extracts assistant text from each provider shape', () => {
    expect(extractAssistantText('openai', JSON.stringify({ choices: [{ message: { content: 'hi' } }] }))).toBe('hi')
    expect(extractAssistantText('gemini', JSON.stringify({ candidates: [{ content: { parts: [{ text: 'hey' }] } }] }))).toBe('hey')
    expect(extractAssistantText('anthropic', JSON.stringify({ content: [{ text: 'yo' }] }))).toBe('yo')
    expect(extractAssistantText('ollama', JSON.stringify({ message: { content: 'local' } }))).toBe('local')
  })
})
