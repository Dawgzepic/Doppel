import { describe, expect, it } from 'vitest'
import { applyDossierUpdate, applyIntakeReply, emptyDossier, groundDossierTimestamps, noteIntakeAnswer, resolveReceipt } from './dossier'
import type { ChatMessage, ParsedTurn, Receipt } from './types'
import { parseModelOutput } from './parser'
import { PIN_DIGEST, hashPin, verifyEnteredPin, verifyPinDigest } from './pin'
import { BASELINE_PERSONA, buildSystemPrompt, GEAR_PROTOCOL } from './prompts'
import { completeTurn } from './brain'
import {
  buildChatRequest,
  buildGeminiExpressRequest,
  explainProviderError,
  extractAssistantText,
  providerInfo,
  settingsForProvider,
  shouldRetryGeminiExpress,
} from './providers'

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

  it('extracts the chat message from truncated JSON and never leaks the raw object', () => {
    const truncated = '{"message":"You keep moving the start.\\nSay the real date.","receipt":null,"dossierUpdate":{"tension":40,"traits":[{"id":"monday"'
    const parsed = parseModelOutput(truncated)
    expect(parsed.message).toBe('You keep moving the start.\nSay the real date.')
    expect(parsed.message.startsWith('{')).toBe(false)
    expect(parsed.message).not.toContain('dossierUpdate')
    expect(parsed.dossierUpdate).toBeNull()

    expect(() => parseModelOutput('{"message":')).toThrow('The mirror\'s reply got cut off. Tap Retry to try again.')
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

describe('baseline persona and emotional gears', () => {
  it('uses one blunt tough-love voice and the three validation gears', () => {
    const dossier = emptyDossier()
    const prompt = buildSystemPrompt(dossier)

    expect(prompt).toContain(BASELINE_PERSONA)
    expect(prompt).toContain('blunt, sarcastic tough love')
    expect(prompt).toContain('There is no intensity mode.')
    expect(prompt).not.toContain('INTENSITY: Mild.')
    expect(prompt).not.toContain('INTENSITY: Brutal.')
    expect(prompt).not.toContain('INTENSITY: Unfiltered.')

    expect(prompt).toContain(GEAR_PROTOCOL)
    expect(prompt).toContain('GEAR 1 — CHALLENGE')
    expect(prompt).toContain('GEAR 2 — FAIR & GROUNDED')
    expect(prompt).toContain('GEAR 3 — FULL STEP-BACK')
    expect(prompt).toContain('NEVER dismiss depression, exhaustion, or a real life crisis')
    expect(prompt).toContain('call or text 988')
    expect(prompt).toContain('AUTOMATIC DE-ESCALATION')
    expect(prompt).toContain('shift down from Challenge to Fair & Grounded')
    expect(prompt).toContain('dossierUpdate is a delta only')
    expect(prompt).toContain('Never re-copy the entire existing dossier')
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
    const gemini = buildChatRequest({ provider: 'gemini', model: 'gemini-3.8-flash', apiKey: 'AQ.gem-key' }, 'sys', messages)
    expect(gemini.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent')
    expect(gemini.url).not.toContain('key=')
    expect(gemini.headers['x-goog-api-key']).toBe('AQ.gem-key')
    expect(gemini.headers['Content-Type']).toBe('application/json')
    expect((gemini.body as { generationConfig: { maxOutputTokens: number } }).generationConfig.maxOutputTokens).toBe(2048)

    const express = buildGeminiExpressRequest({ provider: 'gemini', model: 'gemini-3.8-flash', apiKey: 'AQ.gem-key' }, 'sys', messages)
    expect(express.url).toBe('https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-3.8-flash:generateContent')
    expect(express.headers['x-goog-api-key']).toBe('AQ.gem-key')
    expect(express.body).toEqual(gemini.body)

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

  it('defaults Gemini to gemini-3.5-flash-lite and resets the model when the provider changes', () => {
    const gemini = providerInfo('gemini')
    expect(gemini.defaultModel).toBe('gemini-3.5-flash-lite')
    expect(gemini.models).toEqual([
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash',
      'gemini-flash-latest',
      'gemini-3.6-flash',
      'gemini-3.8-flash',
    ])
    expect(gemini.models).not.toContain('gemini-2.5-flash')
    expect(gemini.keyHint).toBe('Google AI Studio or Vertex Express key (AIza... or AQ....)')

    const switched = settingsForProvider(
      { provider: 'openai', model: 'gpt-4.1', apiKey: 'AQ.gem-key' },
      'gemini',
    )
    expect(switched.provider).toBe('gemini')
    expect(switched.model).toBe('gemini-3.5-flash-lite')
    expect(switched.apiKey).toBe('AQ.gem-key')
  })

  it('retries AQ. Gemini keys against Vertex Express after 401, 403, or 404', async () => {
    expect(shouldRetryGeminiExpress({ provider: 'gemini', model: 'gemini-3.8-flash', apiKey: 'AQ.gem-key' }, 403)).toBe(true)
    expect(shouldRetryGeminiExpress({ provider: 'gemini', model: 'gemini-3.8-flash', apiKey: 'AIza-gem-key' }, 403)).toBe(false)
    expect(shouldRetryGeminiExpress({ provider: 'gemini', model: 'gemini-3.8-flash', apiKey: 'AQ.gem-key' }, 500)).toBe(false)

    const calls: { url: string; key: string | undefined }[] = []
    const originalFetch = globalThis.fetch
    globalThis.fetch = (async (input, init) => {
      const headers = new Headers(init?.headers)
      calls.push({ url: String(input), key: headers.get('x-goog-api-key') ?? undefined })
      if (String(input).includes('generativelanguage.googleapis.com')) {
        return new Response(JSON.stringify({ error: { message: 'API key not valid. Please pass a valid API key.' } }), { status: 403 })
      }
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: '{"message":"MIRROR"}' }] } }],
      }), { status: 200 })
    }) as typeof fetch

    try {
      const text = await completeTurn(
        { provider: 'gemini', model: 'gemini-3.8-flash', apiKey: 'AQ.gem-key' },
        'sys',
        messages,
      )
      expect(text).toBe('{"message":"MIRROR"}')
      expect(calls).toHaveLength(2)
      expect(calls[0]?.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent')
      expect(calls[1]?.url).toBe('https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-3.8-flash:generateContent')
      expect(calls[0]?.key).toBe('AQ.gem-key')
      expect(calls[1]?.key).toBe('AQ.gem-key')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('aborts a hung provider request with a plain-English timeout', async () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = ((_input, init) => new Promise((_resolve, reject) => {
      const signal = init?.signal
      if (!signal) {
        reject(new Error('missing abort signal'))
        return
      }
      signal.addEventListener('abort', () => {
        reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
      })
    })) as typeof fetch

    try {
      await expect(completeTurn(
        { provider: 'gemini', model: 'gemini-3.5-flash-lite', apiKey: 'AIza-gem-key' },
        'sys',
        messages,
        25,
      )).rejects.toThrow('The provider took too long to answer (timed out). That model may be overloaded right now—try gemini-3.5-flash-lite or another model.')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('keeps the primary Gemini 404 when Vertex Express is disabled', async () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = (async (input) => {
      if (String(input).includes('generativelanguage.googleapis.com')) {
        return new Response(JSON.stringify({
          error: { message: 'models/gemini-2.5-flash is no longer available to new users. Please update your code to use models/gemini-3.5-flash-lite' },
        }), { status: 404 })
      }
      return new Response(JSON.stringify({
        error: { message: 'aiplatform.googleapis.com has not been used in project 123 before or it is disabled.' },
      }), { status: 403 })
    }) as typeof fetch

    try {
      await expect(completeTurn(
        { provider: 'gemini', model: 'gemini-3.5-flash-lite', apiKey: 'AQ.gem-key' },
        'sys',
        messages,
      )).rejects.toThrow('models/gemini-2.5-flash is no longer available to new users')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('keeps the plain-English error and appends the provider message', () => {
    const message = explainProviderError(
      'gemini',
      404,
      JSON.stringify({ error: { message: 'models/gpt-4.1 is not found' } }),
    )
    expect(message).toContain('That model or endpoint was not found.')
    expect(message).toContain('models/gpt-4.1 is not found')
  })
})

describe('receipt guardrails and quote timestamps', () => {
  const earlier = 'I was going to start Monday.'
  const current = 'You tell me what I should do.'

  function turn(receipt: Receipt | null): ParsedTurn {
    return {
      message: 'Look at the earlier line.',
      receipt,
      dossierUpdate: null,
      intake: null,
      fallback: false,
    }
  }

  function thread(options: { baseline?: boolean; receiptAt?: string; laterUsers?: number }): ChatMessage[] {
    const messages: ChatMessage[] = [
      { id: 'u1', role: 'user', text: earlier, createdAt: '2026-12-01T18:14:00.000Z' },
      {
        id: 'a1',
        role: 'assistant',
        text: 'Noted.',
        createdAt: options.receiptAt ?? '2026-12-01T18:14:20.000Z',
        receipt: options.baseline
          ? { kind: 'baseline', title: 'Baseline Read', body: 'First read.', quote: null }
          : { kind: 'proof', title: 'On record', body: 'Earlier line.', quote: { text: earlier, at: '2026-12-01T18:14:00.000Z' } },
      },
    ]
    const later = options.laterUsers ?? 0
    for (let index = 0; index < later; index += 1) {
      messages.push({
        id: `u-later-${index}`,
        role: 'user',
        text: `Later message ${index}`,
        createdAt: '2026-12-10T12:00:00.000Z',
      })
    }
    messages.push({ id: 'u-now', role: 'user', text: current, createdAt: '2026-12-12T21:02:00.000Z' })
    return messages
  }

  it('blocks a repeated baseline receipt after intake', () => {
    const dossier = emptyDossier()
    dossier.intake.complete = true
    const receipt = resolveReceipt(
      turn({ kind: 'baseline', title: 'Baseline Read', body: 'Again.', quote: null }),
      dossier,
      false,
      thread({ baseline: true }),
      current,
      new Date('2026-12-12T21:02:05.000Z'),
    )
    expect(receipt).toBeNull()
  })

  it('blocks back-to-back proof receipts and receipts that quote the current turn', () => {
    const dossier = emptyDossier()
    dossier.intake.complete = true
    const now = new Date('2026-12-12T21:02:05.000Z')

    const cooled = resolveReceipt(
      turn({
        kind: 'proof',
        title: 'Again',
        body: 'Same point.',
        quote: { text: earlier, at: '2023-10-24T00:00:00.000Z' },
      }),
      dossier,
      false,
      thread({ receiptAt: '2026-12-12T20:00:00.000Z', laterUsers: 1 }),
      current,
      now,
    )
    expect(cooled).toBeNull()

    const currentQuote = resolveReceipt(
      turn({
        kind: 'contradiction',
        title: 'Just said it',
        body: 'You just said this.',
        quote: { text: current, at: '2023-10-24T00:00:00.000Z' },
      }),
      dossier,
      false,
      thread({ receiptAt: '2026-12-01T18:14:20.000Z', laterUsers: 9 }),
      current,
      now,
    )
    expect(currentQuote).toBeNull()
  })

  it('allows a revised receipt and an earlier-quote receipt outside cooldown', () => {
    const dossier = emptyDossier()
    dossier.intake.complete = true
    dossier.traits.push({
      id: 'monday',
      label: 'Monday myth',
      summary: 'The delay was a real constraint.',
      confidence: 0.6,
      status: 'revised',
      quotes: [],
      debateNotes: ['User fought this trait and the mirror revised it.'],
    })
    const messages = thread({ receiptAt: '2026-12-01T18:14:20.000Z', laterUsers: 9 })
    const now = new Date('2026-12-12T21:02:05.000Z')

    const revised = resolveReceipt(
      turn({ kind: 'revised', title: 'Revised read', body: 'You fought it and it landed.', quote: null }),
      dossier,
      false,
      messages,
      current,
      now,
    )
    expect(revised?.kind).toBe('revised')

    const proof = resolveReceipt(
      turn({
        kind: 'contradiction',
        title: 'Monday, again',
        body: 'The earlier line is still on the record.',
        quote: { text: earlier, at: '2023-10-24T09:00:00.000Z' },
      }),
      dossier,
      false,
      messages,
      current,
      now,
    )
    expect(proof?.kind).toBe('contradiction')
    expect(proof?.quote?.at).toBe('2026-12-01T18:14:00.000Z')
  })

  it('replaces hallucinated quote timestamps with the real user message time', () => {
    const messages: ChatMessage[] = [
      { id: 'u1', role: 'user', text: earlier, createdAt: '2026-12-01T18:14:00.000Z' },
    ]
    let dossier = emptyDossier()
    dossier = applyDossierUpdate(dossier, {
      quotes: [{ text: earlier, at: '2023-10-24T09:00:00.000Z' }],
      traits: [{
        id: 'monday',
        label: 'Monday myth',
        summary: 'Starts get postponed.',
        quotes: [{ text: earlier, at: '2023-10-24T09:00:00.000Z' }],
      }],
    })
    dossier = groundDossierTimestamps(dossier, messages)
    expect(dossier.quotes[0]?.at).toBe('2026-12-01T18:14:00.000Z')
    expect(dossier.traits[0]?.quotes[0]?.at).toBe('2026-12-01T18:14:00.000Z')
  })
})

