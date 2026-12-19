import { useEffect, useId, useState } from 'react'
import { testConnection } from '../lib/brain'
import { PROVIDERS, providerInfo } from '../lib/providers'
import type { BrainSettings, ProviderId } from '../lib/types'

interface SettingsModalProps {
  settings: BrainSettings
  onClose: () => void
  onSave: (settings: BrainSettings) => void
}

export function SettingsModal({ settings, onClose, onSave }: SettingsModalProps) {
  const titleId = useId()
  const [draft, setDraft] = useState(settings)
  const [testing, setTesting] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const info = providerInfo(draft.provider)
  const customModel = !info.models.includes(draft.model)

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  function chooseProvider(provider: ProviderId) {
    const next = providerInfo(provider)
    setDraft((current) => ({
      ...current,
      provider,
      model: next.defaultModel,
    }))
    setNotice(null)
  }

  async function onTest() {
    setTesting(true)
    setNotice(null)
    try {
      const message = await testConnection(draft)
      setNotice(message)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'The connection failed.')
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="modal-head">
          <div>
            <p className="eyebrow">Cloud brain</p>
            <h2 id={titleId}>API key stays on this PC</h2>
          </div>
          <button type="button" className="icon-close" onClick={onClose} aria-label="Close settings">×</button>
        </header>

        <p className="modal-copy">
          Doppel calls the provider directly from this browser. The key, provider, and model are saved only in local storage on this computer.
        </p>

        <div className="provider-grid" role="radiogroup" aria-label="Provider">
          {PROVIDERS.map((provider) => (
            <button
              key={provider.id}
              type="button"
              role="radio"
              aria-checked={draft.provider === provider.id}
              className={draft.provider === provider.id ? 'active' : ''}
              onClick={() => chooseProvider(provider.id)}
            >
              {provider.label}
            </button>
          ))}
        </div>

        <label className="field">
          <span>Model</span>
          <select
            value={customModel ? '__custom' : draft.model}
            onChange={(event) => {
              const value = event.target.value
              setDraft((current) => ({ ...current, model: value === '__custom' ? '' : value }))
            }}
          >
            {info.models.map((model) => (
              <option key={model} value={model}>{model}</option>
            ))}
            <option value="__custom">Custom model</option>
          </select>
        </label>

        {customModel || draft.model === '' ? (
          <label className="field">
            <span>Custom model name</span>
            <input
              value={draft.model}
              onChange={(event) => setDraft((current) => ({ ...current, model: event.target.value }))}
              placeholder={info.defaultModel}
            />
          </label>
        ) : null}

        <label className="field">
          <span>API key {info.needsKey ? '' : '(optional)'}</span>
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={draft.apiKey}
            placeholder={info.keyHint}
            onChange={(event) => setDraft((current) => ({ ...current, apiKey: event.target.value }))}
          />
        </label>

        {notice ? <p className="notice" role="status">{notice}</p> : null}

        <div className="modal-actions">
          <button type="button" className="ghost" onClick={() => void onTest()} disabled={testing || !draft.model.trim()}>
            {testing ? 'Testing…' : 'Test Connection'}
          </button>
          <button
            type="button"
            className="solid"
            onClick={() => onSave({ ...draft, model: draft.model.trim(), apiKey: draft.apiKey.trim() })}
            disabled={!draft.model.trim() || (info.needsKey && !draft.apiKey.trim())}
          >
            Save on this PC
          </button>
        </div>
      </section>
    </div>
  )
}
