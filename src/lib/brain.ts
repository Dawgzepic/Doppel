import {
  buildChatRequest,
  buildGeminiExpressRequest,
  explainNetworkError,
  explainProviderError,
  extractAssistantText,
  shouldRetryGeminiExpress,
} from './providers'
import type { BrainSettings, ChatTurn, ProviderRequest } from './types'

export const CHAT_TIMEOUT_MS = 35000
export const TEST_TIMEOUT_MS = 15000

const TIMEOUT_MESSAGE =
  'The provider took too long to answer (timed out). That model may be overloaded right now—try gemini-3.5-flash-lite or another model.'

export async function completeTurn(
  settings: BrainSettings,
  system: string,
  messages: ChatTurn[],
  timeoutMs = CHAT_TIMEOUT_MS,
): Promise<string> {
  const request = buildChatRequest(settings, system, messages)
  const primary = await sendProviderRequest(settings, request, timeoutMs)
  if (primary.ok) return extractAssistantText(settings.provider, primary.raw)

  if (shouldRetryGeminiExpress(settings, primary.status)) {
    const fallback = await sendProviderRequest(
      settings,
      buildGeminiExpressRequest(settings, system, messages),
      timeoutMs,
    )
    if (fallback.ok) return extractAssistantText(settings.provider, fallback.raw)
    if (fallback.status === 403 && vertexApiDisabled(fallback.raw)) {
      throw new Error(explainProviderError(settings.provider, primary.status, primary.raw))
    }
    throw new Error(explainProviderError(settings.provider, fallback.status, fallback.raw))
  }

  throw new Error(explainProviderError(settings.provider, primary.status, primary.raw))
}

async function sendProviderRequest(
  settings: BrainSettings,
  request: ProviderRequest,
  timeoutMs: number,
): Promise<{ ok: boolean; status: number; raw: string }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(request.url, {
      method: 'POST',
      headers: request.headers,
      body: JSON.stringify(request.body),
      signal: controller.signal,
    })
    const raw = await response.text()
    return {
      ok: response.ok,
      status: response.status,
      raw,
    }
  } catch (error) {
    if (controller.signal.aborted || isAbortError(error)) {
      throw new Error(TIMEOUT_MESSAGE)
    }
    throw new Error(explainNetworkError(settings.provider, error))
  } finally {
    clearTimeout(timer)
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

function vertexApiDisabled(body: string): boolean {
  const text = body.toLowerCase()
  return text.includes('aiplatform.googleapis.com') || text.includes('has not been used in project')
}

export async function testConnection(settings: BrainSettings): Promise<string> {
  const text = await completeTurn(
    settings,
    'You are a connection check. Reply with JSON only: {"message":"MIRROR"}',
    [{ role: 'user', content: 'Reply with the single word MIRROR inside the JSON message field.' }],
    TEST_TIMEOUT_MS,
  )
  if (!text.trim()) throw new Error('The provider answered, but the reply was empty.')
  return 'Connection works. The mirror can hear this brain.'
}
