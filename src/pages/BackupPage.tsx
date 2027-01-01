import { useState } from 'react'
import Icon from '../components/Icon'
import TopAppBar from '../components/TopAppBar'
import UpdateFromBackup from '../components/UpdateFromBackup'
import { useUi } from '../components/ui'
import { exportArchive, isMobile, openDataFolder } from '../lib/api'
import { useSync } from '../lib/sync'
import { useTree } from '../lib/TreeContext'

/** Écran « Sauvegarde » : une copie complète pour soi, et reprendre une copie. Ce qui part chez d'autres est dans BranchPage. */
export default function BackupPage() {
  const { data } = useTree()
  const { snackbar } = useUi()
  const { status: sync } = useSync()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function backup() {
    setBusy(true)
    setError(null)
    try {
      if (await exportArchive(data.tree)) snackbar('Sauvegarde enregistrée.')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <TopAppBar title="Sauvegarde" backTo={`/arbre/${data.tree.id}/reglages`} />
      <main className="page narrow">
        <h2 className="section-title">Garder une copie</h2>
        <div className="settings-block">
          <p>
            {sync?.link
              ? `Votre arbre est déjà synchronisé. Une copie de temps en temps, ${isMobile ? 'gardée ailleurs que sur ce téléphone' : 'sur une clé USB ou un disque externe'}, le protège aussi d’une erreur recopiée partout.`
              : isMobile
                ? 'Votre arbre est enregistré uniquement sur cet appareil. Faites régulièrement une sauvegarde et gardez-la ailleurs, ou synchronisez-le par Google Drive.'
                : 'Votre arbre est enregistré uniquement sur cet ordinateur. Faites régulièrement une copie sur une clé USB ou un disque externe.'}
          </p>
          <button className="primary" disabled={busy} onClick={backup}>
            <Icon name="save" />
            {busy ? 'Sauvegarde en cours…' : 'Enregistrer une sauvegarde…'}
          </button>
          <p className="supporting-text">
            Un seul fichier .zip avec tout : personnes, photos, documents, et même vos notes personnelles. Gardez-le pour vous.
            Pour un proche, passez par «{'\u00a0'}Exporter ou partager{'\u00a0'}».
          </p>
          {error && <p className="error-text" role="alert">{error}</p>}
        </div>

        <UpdateFromBackup />

        {!isMobile && (
          <>
            <h2 className="section-title">Où est mon arbre ?</h2>
            <div className="settings-block">
              <p className="supporting-text">
                Dans un dossier de cet ordinateur, que l’application gère seule{sync?.link ? '\u00a0; la synchronisation envoie les changements à partir de là' : ''}.
                Vous n’avez pas besoin d’y toucher : il ne sert qu’en cas de dépannage.
              </p>
              <button className="text" onClick={() => openDataFolder().catch((e: Error) => snackbar(e.message))}>
                <Icon name="folder" />
                Ouvrir ce dossier
              </button>
            </div>
          </>
        )}
      </main>
    </>
  )
}
