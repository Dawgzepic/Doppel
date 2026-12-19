import { useEffect, useRef } from 'react'

interface ComposerProps {
  disabled: boolean
  placeholder: string
  onSend: (text: string) => void
}

export function Composer({ disabled, placeholder, onSend }: ComposerProps) {
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    resize(ref.current)
  }, [])

  function resize(node: HTMLTextAreaElement | null) {
    if (!node) return
    node.style.height = 'auto'
    node.style.height = `${Math.min(node.scrollHeight, 168)}px`
  }

  function send() {
    const node = ref.current
    if (!node || disabled) return
    const text = node.value.trim()
    if (!text) return
    node.value = ''
    resize(node)
    onSend(text)
  }

  return (
    <form
      className="composer"
      onSubmit={(event) => {
        event.preventDefault()
        send()
      }}
    >
      <label className="sr-only" htmlFor="composer">Message Doppel</label>
      <textarea
        ref={ref}
        id="composer"
        rows={1}
        disabled={disabled}
        placeholder={placeholder}
        onInput={(event) => resize(event.currentTarget)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            send()
          }
        }}
      />
      <button type="submit" disabled={disabled}>Send</button>
    </form>
  )
}
