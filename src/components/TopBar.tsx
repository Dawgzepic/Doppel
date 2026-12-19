import { INTENSITIES } from '../lib/intensity'
import type { Dossier, Intensity } from '../lib/types'

interface TopBarProps {
  intensity: Intensity
  dossier: Dossier
  onIntensity: (intensity: Intensity) => void
  onOpenSettings: () => void
}

export function TopBar({ intensity, dossier, onIntensity, onOpenSettings }: TopBarProps) {
  const calibrating = !dossier.intake.complete && dossier.intake.started

  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true" />
        <div>
          <p className="brand-name">Doppel</p>
          <p className="brand-sub">Dark mirror</p>
        </div>
      </div>

      {calibrating ? (
        <p className="status-pill" role="status">
          CALIBRATING MIRROR · {Math.max(dossier.intake.step, 1)} / {dossier.intake.total}
        </p>
      ) : (
        <p className="status-pill status-quiet">ONE THREAD</p>
      )}

      <div className="top-actions">
        <div className="intensity" role="radiogroup" aria-label="Intensity">
          {INTENSITIES.map((item) => (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={intensity === item.id}
              className={intensity === item.id ? 'active' : ''}
              onClick={() => onIntensity(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <button type="button" className="brain-button" onClick={onOpenSettings} aria-label="Brain and API key settings">
          <BrainIcon />
        </button>
      </div>
    </header>
  )
}

function BrainIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path
        d="M9.2 4.4c-1.7.2-3 1.6-3.1 3.3A3.2 3.2 0 0 0 4 10.8c0 1 .4 1.8 1.1 2.4A3.3 3.3 0 0 0 8.4 18c.4 1.2 1.5 2 2.8 2V4.6c-.6-.2-1.3-.3-2-.2Zm5.6 0c1.7.2 3 1.6 3.1 3.3A3.2 3.2 0 0 1 20 10.8c0 1-.4 1.8-1.1 2.4A3.3 3.3 0 0 1 15.6 18c-.4 1.2-1.5 2-2.8 2V4.6c.6-.2 1.3-.3 2-.2Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path d="M12 8.2v7.2M9.4 11.2h5.2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}
