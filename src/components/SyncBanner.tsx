import Icon from './Icon'
import { useSync } from '../lib/sync'

/** Bandeau affiché quand d'autres ordinateurs ont déposé des modifications dans le dossier partagé. */
export default function SyncBanner() {
  const { status, busy, syncNow } = useSync()
  if (!status?.link || status.pending_in === 0) return null
  const n = status.pending_in
  return (
    <div className="update-banner" role="status" aria-live="polite">
      <button className="update-main ripple" onClick={() => syncNow()} disabled={busy}>
        <span className="update-icon"><Icon name="sync" /></span>
        <span className="update-text">
          <span className="update-title">
            {n} modification{n > 1 ? 's' : ''} faite{n > 1 ? 's' : ''} sur un autre ordinateur
          </span>
          <span className="update-action">{busy ? 'Lecture…' : 'Cliquez ici pour les voir avant de les recevoir'}</span>
        </span>
      </button>
    </div>
  )
}
