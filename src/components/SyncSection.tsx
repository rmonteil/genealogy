import { useEffect, useState } from 'react'
import Icon from './Icon'
import { useUi } from './ui'
import { defaultDeviceName, renameDevice, shareTree, syncAvailable, unlinkSync, useSync } from '../lib/sync'
import { useTree } from '../lib/TreeContext'

/** Écran Sauvegarde et partage : synchroniser l'arbre entre plusieurs ordinateurs. */
export default function SyncSection() {
  const { data } = useTree()
  const { status, busy, refresh, syncNow } = useSync()
  const { confirm, snackbar } = useUi()
  const [deviceName, setDeviceName] = useState('')
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const link = status?.link

  useEffect(() => {
    if (link) setDeviceName(link.device_name)
    else defaultDeviceName().then(setDeviceName).catch(() => {})
  }, [link])

  if (!syncAvailable) return null

  async function share() {
    setWorking(true)
    setError(null)
    try {
      const l = await shareTree(data.tree.id, deviceName)
      if (l) {
        await refresh()
        snackbar('Arbre partagé. Sur l’autre ordinateur : « Rejoindre un arbre partagé » sur l’écran des arbres.')
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setWorking(false)
    }
  }

  return (
    <>
      <h2 className="section-title">Synchroniser entre ordinateurs</h2>
      <div className="settings-block stretch">
        {!link ? (
          <>
            <p>
              Pour travailler sur le même arbre depuis plusieurs ordinateurs (le vôtre, celui d’un frère, d’une cousine…), choisissez
              un dossier partagé entre eux : Dropbox, Google Drive, OneDrive, ou un dossier réseau. Chaque modification y est déposée
              ; sur les autres ordinateurs, elle est montrée avant d’être enregistrée, et peut être annulée. Aucun compte ni serveur
              n’est nécessaire.
            </p>
            <label className="field">
              <span>Nom de cet ordinateur</span>
              <input value={deviceName} onChange={(e) => setDeviceName(e.target.value)} placeholder="ex. Ordinateur de Robin" />
            </label>
            <button className="tonal" disabled={working || !deviceName.trim()} onClick={share}>
              <Icon name="sync" />
              {working ? 'Partage en cours…' : 'Partager dans un dossier…'}
            </button>
          </>
        ) : (
          <>
            <p>
              Synchronisé avec le dossier <strong>{link.folder}</strong>
              {status.devices.length > 0 ? `, avec ${status.devices.join(', ')}.` : '. Aucun autre ordinateur ne l’a encore rejoint.'}
            </p>
            {!status.reachable && (
              <p className="error-text" role="alert">
                Le dossier partagé est introuvable pour l’instant (disque débranché, Dropbox fermé ?). Vos modifications seront
                envoyées dès qu’il sera de retour.
              </p>
            )}
            <form
              className="inline-form"
              onSubmit={async (e) => {
                e.preventDefault()
                try {
                  await renameDevice(data.tree.id, deviceName)
                  await refresh()
                  snackbar('Nom enregistré.')
                } catch (err) {
                  snackbar((err as Error).message)
                }
              }}
            >
              <label className="field">
                <span>Nom de cet ordinateur</span>
                <input value={deviceName} onChange={(e) => setDeviceName(e.target.value)} />
              </label>
              <button disabled={!deviceName.trim() || deviceName === link.device_name}>Renommer</button>
            </form>
            <div className="form-actions start">
              <button className="tonal" disabled={busy || !status.reachable} onClick={() => syncNow()}>
                <Icon name="sync" />
                {busy ? 'Synchronisation…' : 'Synchroniser maintenant'}
              </button>
              <button
                className="text"
                onClick={async () => {
                  const ok = await confirm({
                    title: 'Arrêter la synchronisation ?',
                    text: 'L’arbre reste sur cet ordinateur, mais il ne recevra plus les modifications des autres et ne leur enverra plus les siennes. Le dossier partagé n’est pas effacé.',
                    confirmLabel: 'Arrêter',
                  })
                  if (!ok) return
                  await unlinkSync(data.tree.id)
                  await refresh()
                }}
              >
                Arrêter la synchronisation
              </button>
            </div>
          </>
        )}
        {error && <p className="error-text" role="alert">{error}</p>}
      </div>
    </>
  )
}
