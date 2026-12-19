import {
  buildChatRequest,
  buildGeminiExpressRequest,
  explainNetworkError,
  explainProviderError,
  extractAssistantText,
  shouldRetryGeminiExpress,
} from './providers'
import type { BrainSettings, ChatTurn, ProviderRequest } from './types'

export async function completeTurn(
  settings: BrainSettings,
  system: string,
  messages: ChatTurn[],
): Promise<string> {
  const request = buildChatRequest(settings, system, messages)
  const primary = await sendProviderRequest(settings, request)
  if (primary.ok) return extractAssistantText(settings.provider, primary.raw)

  if (shouldRetryGeminiExpress(settings, primary.status)) {
    const fallback = await sendProviderRequest(settings, buildGeminiExpressRequest(settings, system, messages))
    if (fallback.ok) return extractAssistantText(settings.provider, fallback.raw)
    throw new Error(explainProviderError(settings.provider, fallback.status, fallback.raw))
  }

  throw new Error(explainProviderError(settings.provider, primary.status, primary.raw))
}

async function sendProviderRequest(
  settings: BrainSettings,
  request: ProviderRequest,
): Promise<{ ok: boolean; status: number; raw: string }> {
  let response: Response
  try {
    response = await fetch(request.url, {
      method: 'POST',
      headers: request.headers,
      body: JSON.stringify(request.body),
    })
  } catch (error) {
    throw new Error(explainNetworkError(settings.provider, error))
  }

  return {
    ok: response.ok,
    status: response.status,
    raw: await response.text(),
  }
}

export async function testConnection(settings: BrainSettings): Promise<string> {
  const text = await completeTurn(
    settings,
    'You are a connection check. Reply with JSON only: {"message":"MIRROR"}',
    [{ role: 'user', content: 'Reply with the single word MIRROR inside the JSON message field.' }],
  )
  if (!text.trim()) throw new Error('The provider answered, but the reply was empty.')
  return 'Connection works. The mirror can hear this brain.'
}
