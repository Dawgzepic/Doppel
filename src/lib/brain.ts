import { buildChatRequest, explainNetworkError, explainProviderError, extractAssistantText } from './providers'
import type { BrainSettings, ChatTurn } from './types'

export async function completeTurn(
  settings: BrainSettings,
  system: string,
  messages: ChatTurn[],
): Promise<string> {
  const request = buildChatRequest(settings, system, messages)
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

  const raw = await response.text()
  if (!response.ok) {
    throw new Error(explainProviderError(settings.provider, response.status, raw))
  }
  return extractAssistantText(settings.provider, raw)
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
