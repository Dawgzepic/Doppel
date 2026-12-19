import type { BrainSettings, ChatTurn, ProviderId, ProviderRequest } from './types'

export interface ProviderInfo {
  id: ProviderId
  label: string
  defaultModel: string
  models: string[]
  needsKey: boolean
  keyHint: string
}

export const PROVIDERS: ProviderInfo[] = [
  {
    id: 'openai',
    label: 'OpenAI (GPT)',
    defaultModel: 'gpt-4.1',
    models: ['gpt-4.1', 'gpt-4o', 'gpt-4o-mini'],
    needsKey: true,
    keyHint: 'Starts with sk-',
  },
  {
    id: 'xai',
    label: 'xAI (Grok)',
    defaultModel: 'grok-3',
    models: ['grok-3', 'grok-3-mini'],
    needsKey: true,
    keyHint: 'From console.x.ai',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    defaultModel: 'gemini-3.5-flash-lite',
    models: ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-latest', 'gemini-3.6-flash', 'gemini-3.8-flash'],
    needsKey: true,
    keyHint: 'Google AI Studio or Vertex Express key (AIza... or AQ....)',
  },
  {
    id: 'anthropic',
    label: 'Anthropic (Claude)',
    defaultModel: 'claude-sonnet-4-5',
    models: ['claude-sonnet-4-5', 'claude-opus-4-5', 'claude-3-5-haiku-latest'],
    needsKey: true,
    keyHint: 'Starts with sk-ant-',
  },
  {
    id: 'ollama',
    label: 'Local Ollama',
    defaultModel: 'llama3.2',
    models: ['llama3.2', 'llama3.1', 'mistral', 'qwen2.5'],
    needsKey: false,
    keyHint: 'Optional. Ollama usually needs no key.',
  },
]

export function providerInfo(id: ProviderId): ProviderInfo {
  const found = PROVIDERS.find((provider) => provider.id === id)
  if (!found) throw new Error(`Unknown provider: ${id}`)
  return found
}

export function defaultSettings(): BrainSettings {
  return { provider: 'openai', model: 'gpt-4.1', apiKey: '' }
}

export function isBrainReady(settings: BrainSettings): boolean {
  if (!settings.model.trim()) return false
  if (settings.provider === 'ollama') return true
  return settings.apiKey.trim().length > 0
}

function openAiCompatible(
  url: string,
  settings: BrainSettings,
  system: string,
  messages: ChatTurn[],
): ProviderRequest {
  return {
    url,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${settings.apiKey.trim()}`,
    },
    body: {
      model: settings.model.trim(),
      temperature: 0.85,
      response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: system }, ...messages],
    },
  }
}

export function buildChatRequest(
  settings: BrainSettings,
  system: string,
  messages: ChatTurn[],
): ProviderRequest {
  const model = settings.model.trim()

  switch (settings.provider) {
    case 'openai':
      return openAiCompatible('https://api.openai.com/v1/chat/completions', settings, system, messages)
    case 'xai':
      return openAiCompatible('https://api.x.ai/v1/chat/completions', settings, system, messages)
    case 'gemini':
      return buildGeminiRequest(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        settings,
        system,
        messages,
      )
    case 'anthropic':
      return {
        url: 'https://api.anthropic.com/v1/messages',
        headers: {
          'content-type': 'application/json',
          'x-api-key': settings.apiKey.trim(),
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: {
          model,
          max_tokens: 1400,
          temperature: 0.85,
          system,
          messages: normalizeAnthropicMessages(messages),
        },
      }
    case 'ollama': {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (settings.apiKey.trim()) headers.Authorization = `Bearer ${settings.apiKey.trim()}`
      return {
        url: 'http://localhost:11434/api/chat',
        headers,
        body: {
          model,
          stream: false,
          format: 'json',
          messages: [{ role: 'system', content: system }, ...messages],
        },
      }
    }
  }
}

export function buildGeminiExpressRequest(
  settings: BrainSettings,
  system: string,
  messages: ChatTurn[],
): ProviderRequest {
  const model = settings.model.trim()
  return buildGeminiRequest(
    `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(model)}:generateContent`,
    settings,
    system,
    messages,
  )
}

export function shouldRetryGeminiExpress(settings: BrainSettings, status: number): boolean {
  return settings.provider === 'gemini'
    && settings.apiKey.trim().startsWith('AQ.')
    && (status === 401 || status === 403 || status === 404)
}

export function settingsForProvider(current: BrainSettings, provider: ProviderId): BrainSettings {
  return {
    ...current,
    provider,
    model: providerInfo(provider).defaultModel,
  }
}

function buildGeminiRequest(
  url: string,
  settings: BrainSettings,
  system: string,
  messages: ChatTurn[],
): ProviderRequest {
  return {
    url,
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': settings.apiKey.trim(),
    },
    body: {
      systemInstruction: { parts: [{ text: system }] },
      contents: messages.map((message) => ({
        role: message.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: message.content }],
      })),
      generationConfig: {
        temperature: 0.85,
        responseMimeType: 'application/json',
        maxOutputTokens: 2048,
      },
    },
  }
}

function normalizeAnthropicMessages(messages: ChatTurn[]): ChatTurn[] {
  const cleaned: ChatTurn[] = []
  for (const message of messages) {
    const last = cleaned[cleaned.length - 1]
    if (last && last.role === message.role) {
      last.content = `${last.content}\n\n${message.content}`
    } else {
      cleaned.push({ ...message })
    }
  }
  if (cleaned[0]?.role === 'assistant') {
    cleaned.unshift({ role: 'user', content: 'Continue.' })
  }
  return cleaned
}

export function extractAssistantText(provider: ProviderId, raw: string): string {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    throw new Error('The provider replied with something that was not JSON.')
  }

  if (!data || typeof data !== 'object') {
    throw new Error('The provider reply was empty.')
  }

  const record = data as Record<string, unknown>

  if (provider === 'openai' || provider === 'xai') {
    const choices = record.choices
    if (Array.isArray(choices) && choices[0] && typeof choices[0] === 'object') {
      const message = (choices[0] as { message?: { content?: unknown } }).message
      if (typeof message?.content === 'string' && message.content.trim()) return message.content
    }
  }

  if (provider === 'gemini') {
    const candidates = record.candidates
    if (Array.isArray(candidates) && candidates[0] && typeof candidates[0] === 'object') {
      const content = (candidates[0] as { content?: { parts?: { text?: string }[] } }).content
      const text = content?.parts?.map((part) => part.text ?? '').join('') ?? ''
      if (text.trim()) return text
    }
  }

  if (provider === 'anthropic') {
    const content = record.content
    if (Array.isArray(content)) {
      const text = content
        .map((part) => (part && typeof part === 'object' && 'text' in part ? String((part as { text?: unknown }).text ?? '') : ''))
        .join('')
      if (text.trim()) return text
    }
  }

  if (provider === 'ollama') {
    const message = record.message
    if (message && typeof message === 'object' && typeof (message as { content?: unknown }).content === 'string') {
      const text = (message as { content: string }).content
      if (text.trim()) return text
    }
  }

  throw new Error('The provider returned no usable reply text.')
}

export function explainProviderError(provider: ProviderId, status: number, body: string): string {
  const snippet = providerErrorSnippet(body)
  if (status === 401 || status === 403) {
    return withSnippet(
      'That key was rejected. Check that you pasted the full key for this provider, with no extra spaces.',
      snippet,
    )
  }
  if (status === 404) {
    return withSnippet(
      'That model or endpoint was not found. Check the model name for this provider.',
      snippet,
    )
  }
  if (status === 429) {
    return 'The provider rate-limited this key. Wait a moment and try again.'
  }
  if (status >= 500) {
    return 'The provider had a server error. Try again in a moment.'
  }
  if (provider === 'ollama' && status === 0) {
    return 'Could not reach Ollama on this PC. Start Ollama and allow this site to call http://localhost:11434.'
  }
  if (snippet) return `The provider refused the request (${status}). ${snippet}`
  return `The provider refused the request (${status}).`
}

export function explainNetworkError(provider: ProviderId, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (provider === 'ollama') {
    return 'Could not reach Ollama on this PC. Start it, and if the browser blocks the call, set OLLAMA_ORIGINS to allow this site.'
  }
  if (/failed to fetch|networkerror|load failed|cors/i.test(message)) {
    return 'The browser could not complete the call. This is often a network block or a CORS refusal. Gemini, Anthropic, and a local Ollama are the most likely to work directly from this page. OpenAI and xAI may refuse browser calls.'
  }
  return message || 'The connection failed.'
}

function withSnippet(message: string, snippet: string): string {
  return snippet ? `${message} ${snippet}` : message
}

function providerErrorSnippet(body: string): string {
  const cleaned = body.replace(/\s+/g, ' ').trim()
  if (!cleaned) return ''
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>
    const nested = parsed.error
    if (typeof nested === 'string' && nested.trim()) return nested.replace(/\s+/g, ' ').trim().slice(0, 180)
    if (nested && typeof nested === 'object' && typeof (nested as { message?: unknown }).message === 'string') {
      return (nested as { message: string }).message.replace(/\s+/g, ' ').trim().slice(0, 180)
    }
    if (typeof parsed.message === 'string' && parsed.message.trim()) {
      return parsed.message.replace(/\s+/g, ' ').trim().slice(0, 180)
    }
  } catch {
    // Fall through to the cleaned raw body.
  }
  return cleaned.slice(0, 180)
}
