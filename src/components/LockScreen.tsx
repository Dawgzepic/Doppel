import { useEffect, useState } from 'react'
import { PIN_LENGTH, verifyEnteredPin } from '../lib/pin'

interface LockScreenProps {
  onUnlock: () => void
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫']

export function LockScreen({ onUnlock }: LockScreenProps) {
  const [digits, setDigits] = useState('')
  const [status, setStatus] = useState<'idle' | 'checking' | 'wrong' | 'open'>('idle')

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key >= '0' && event.key <= '9') {
        event.preventDefault()
        pushDigit(event.key)
      } else if (event.key === 'Backspace') {
        event.preventDefault()
        backspace()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  async function attempt(next: string) {
    setStatus('checking')
    const ok = await verifyEnteredPin(next)
    if (ok) {
      setStatus('open')
      window.setTimeout(onUnlock, 720)
      return
    }
    setStatus('wrong')
    window.setTimeout(() => {
      setDigits('')
      setStatus('idle')
    }, 620)
  }

  function pushDigit(digit: string) {
    if (status !== 'idle' || digits.length >= PIN_LENGTH) return
    const next = digits + digit
    setDigits(next)
    if (next.length === PIN_LENGTH) void attempt(next)
  }

  function backspace() {
    if (status !== 'idle') return
    setDigits((current) => current.slice(0, -1))
  }

  return (
    <main className={`lock ${status === 'wrong' ? 'is-wrong' : ''} ${status === 'open' ? 'is-open' : ''}`}>
      <section className="lock-card" aria-labelledby="lock-title">
        <p className="eyebrow">Private mirror</p>
        <h1 id="lock-title">Doppel</h1>
        <p className="lock-copy">Enter the PIN. The glass stays shut until it recognizes you.</p>

        <div className="pin-dots" aria-label={`${digits.length} of ${PIN_LENGTH} digits entered`}>
          {Array.from({ length: PIN_LENGTH }, (_, index) => (
            <span key={index} className={index < digits.length ? 'filled' : ''} />
          ))}
        </div>

        <div className="keypad" role="group" aria-label="PIN keypad">
          {KEYS.map((key, index) => {
            if (!key) return <span key={`gap-${index}`} />
            if (key === '⌫') {
              return (
                <button key={key} type="button" className="key key-muted" onClick={backspace} aria-label="Delete">
                  ⌫
                </button>
              )
            }
            return (
              <button key={key} type="button" className="key" onClick={() => pushDigit(key)}>
                {key}
              </button>
            )
          })}
        </div>

        <p className="lock-status" role="status">
          {status === 'wrong' ? 'That PIN does not open this mirror.' : status === 'checking' ? 'Checking…' : 'Keyboard or keypad.'}
        </p>
      </section>
    </main>
  )
}
