import type { Receipt } from '../lib/types'

interface ReceiptCardProps {
  receipt: Receipt
}

const KIND_LABEL: Record<Receipt['kind'], string> = {
  baseline: 'Baseline read',
  contradiction: 'Contradiction',
  proof: 'On the record',
  revised: 'Revised read',
}

export function ReceiptCard({ receipt }: ReceiptCardProps) {
  return (
    <article className={`receipt receipt-${receipt.kind}`}>
      <header>
        <span className="receipt-kicker">Receipt · Dossier</span>
        <span className="receipt-kind">{KIND_LABEL[receipt.kind]}</span>
      </header>
      <h2>{receipt.title}</h2>
      <p>{receipt.body}</p>
      {receipt.quote ? (
        <blockquote>
          <p>“{receipt.quote.text}”</p>
          {receipt.quote.at ? <time dateTime={receipt.quote.at}>{formatStamp(receipt.quote.at)}</time> : null}
        </blockquote>
      ) : null}
    </article>
  )
}

function formatStamp(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}
