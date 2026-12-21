import Icon from './Icon'
import { isMobile } from '../lib/api'
import { useUpdates } from '../lib/updates'

/**
 * Bandeau affiché quand une nouvelle version est disponible.
 * Un clic sur le bandeau télécharge et installe la mise à jour, puis relance l'application.
 * Sur téléphone, il ouvre le fichier de la nouvelle version (APK) dans le navigateur, qui le télécharge.
 */
export default function UpdateBanner() {
  const { state, dismissed, dismiss, install } = useUpdates()
  if (state.step === 'idle' || state.step === 'checking') return null
  if ((state.step === 'available' || state.step === 'error') && dismissed) return null

  if (state.step === 'downloading' || state.step === 'installing') {
    const percent = state.step === 'installing' ? 100 : state.percent
    const text =
      state.step === 'installing'
        ? 'Installation de la nouvelle version… L’application va redémarrer.'
        : `Téléchargement de la nouvelle version…${percent === null ? '' : ` ${percent} %`}`
    return (
      <div className="update-banner busy" role="status" aria-live="polite">
        <span className="update-icon"><Icon name="download" /></span>
        <span className="update-text">
          <span className="update-title">{text}</span>
          <span className="update-progress" aria-hidden="true">
            <span style={{ width: `${percent ?? 30}%` }} className={percent === null ? 'indeterminate' : undefined} />
          </span>
        </span>
      </div>
    )
  }

  const error = state.step === 'error'
  return (
    <div className={error ? 'update-banner error' : 'update-banner'} role="status" aria-live="polite">
      <button className="update-main ripple" onClick={() => install()} title={error ? state.message : undefined}>
        <span className="update-icon"><Icon name={error ? 'info' : 'download'} /></span>
        <span className="update-text">
          <span className="update-title">
            {error ? (isMobile ? 'La nouvelle version n’a pas pu être ouverte.' : 'La mise à jour n’a pas pu être installée.') : `Une nouvelle version est disponible (${state.version}).`}
          </span>
          <span className="update-action">
            {isMobile
              ? error
                ? 'Touchez ici pour réessayer'
                : 'Touchez ici pour la télécharger, puis ouvrez le fichier téléchargé pour l’installer'
              : error
                ? 'Cliquez ici pour réessayer'
                : 'Cliquez ici pour l’installer'}
          </span>
        </span>
      </button>
      <button className="text update-later" onClick={dismiss}>
        Plus tard
      </button>
    </div>
  )
}
