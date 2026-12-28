import { useEffect, useState } from 'react'
import { isMobile } from '../lib/api'
import Icon from './Icon'
import { useUi } from './ui'
import { DriveProgressBar, GoogleConnect, WAITING_GOOGLE, useGoogleAccount } from './GoogleDrive'
import {
  defaultDeviceName,
  folderSyncAvailable,
  isDriveLink,
  renameDevice,
  shareTree,
  shareTreeOnDrive,
  syncAvailable,
  unlinkSync,
  useSync,
  type DriveProgress,
} from '../lib/sync'
import { useTree } from '../lib/TreeContext'

/** Écran Synchronisation : partager l'arbre entre plusieurs appareils (Google Drive, ou dossier partagé entre ordinateurs). */
export default function SyncSection() {
  const { data } = useTree()
  const { status, busy, refresh, syncNow } = useSync()
  const { confirm, snackbar } = useUi()
  const google = useGoogleAccount()
  const [deviceName, setDeviceName] = useState('')
  const [working, setWorking] = useState<'drive' | 'dossier' | null>(null)
  const [progress, setProgress] = useState<DriveProgress | null>(null)
  const [error, setError] = useState<string | null>(null)
  const link = status?.link
  const onDrive = isDriveLink(link)

  useEffect(() => {
    if (link) setDeviceName(link.device_name)
    else defaultDeviceName().then(setDeviceName).catch(() => {})
  }, [link])

  if (!syncAvailable) return null

  async function share(how: 'drive' | 'dossier') {
    setWorking(how)
    setError(null)
    setProgress(null)
    try {
      const l = how === 'drive' ? await shareTreeOnDrive(data.tree.id, deviceName, setProgress) : await shareTree(data.tree.id, deviceName)
      if (l) {
        await refresh()
        snackbar('Arbre partagé. Sur l’autre appareil : « Rejoindre un arbre partagé » sur l’écran des arbres.')
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setWorking(null)
    }
  }

  async function reconnect() {
    if (await google.connect()) await refresh()
  }

  return (
      <div className="settings-block stretch">
        {!link ? (
          <>
            <p>
              Pour retrouver le même arbre sur plusieurs appareils : ordinateur et téléphone. Vos modifications partent toutes seules ;
              sur les autres appareils, elles sont montrées avant d’être enregistrées, et peuvent être annulées.
            </p>
            <label className="field">
              <span>Nom de cet appareil</span>
              <input value={deviceName} onChange={(e) => setDeviceName(e.target.value)} placeholder={isMobile ? 'ex. Téléphone de Robin' : 'ex. Ordinateur de Robin'} />
            </label>

            {google.available && (
              <>
                <h3 className="section-title flush">Avec Google Drive</h3>
                <p className="supporting-text">
                  Le plus simple si vous avez un compte Google (Gmail) : connectez le même compte sur chaque appareil.
                  Vos notes personnelles suivent aussi.
                </p>
                {!google.account ? (
                  <GoogleConnect connecting={google.connecting} onConnect={google.connect} />
                ) : (
                  <>
                    <p className="supporting-text">
                      Connecté au compte <strong>{google.account.email}</strong>.
                    </p>
                    <div className="form-actions start">
                      <button className="primary" disabled={working !== null || !deviceName.trim()} onClick={() => share('drive')}>
                        <Icon name="sync" />
                        {working === 'drive' ? 'Envoi de l’arbre sur Google Drive…' : 'Partager sur Google Drive'}
                      </button>
                      <button className="text" disabled={working !== null} onClick={google.disconnect}>
                        Changer de compte
                      </button>
                    </div>
                    {working === 'drive' && <DriveProgressBar progress={progress} waiting="Préparation de l’envoi…" />}
                  </>
                )}
                {google.error && <p className="error-text" role="alert">{google.error}</p>}
              </>
            )}
            {folderSyncAvailable && <>
            {google.available && <h3 className="section-title flush">Avec un dossier partagé</h3>}
            <p className="supporting-text">
              Entre ordinateurs. Dropbox, OneDrive, Google Drive pour ordinateur, dossier réseau ou clé USB : utile aussi pour partager avec quelqu’un
              qui a un autre compte. Aucun compte n’est nécessaire. Vos notes personnelles n’y vont pas.
            </p>
            <button className="tonal" disabled={working !== null || !deviceName.trim()} onClick={() => share('dossier')}>
              <Icon name="folder" />
              {working === 'dossier' ? 'Partage en cours…' : 'Partager dans un dossier…'}
            </button>
            </>}
          </>
        ) : (
          <>
            {onDrive ? (
              <p>
                Synchronisé par <strong>Google Drive</strong>
                {google.account ? ` (compte ${google.account.email})` : ''}, dans le dossier « Arbre de famille »
                {status.devices.length > 0 ? `, avec ${status.devices.join(', ')}.` : '. Aucun autre appareil ne l’a encore rejoint.'}
              </p>
            ) : (
              <p>
                Synchronisé avec le dossier <strong>{link.folder}</strong>
                {status.devices.length > 0 ? `, avec ${status.devices.join(', ')}.` : '. Aucun autre appareil ne l’a encore rejoint.'}
              </p>
            )}
            {!status.reachable && (
              <div role="alert">
                <p className="error-text">
                  {status.problem ??
                    (onDrive
                      ? 'Google Drive est injoignable pour l’instant.'
                      : 'Le dossier partagé est introuvable pour l’instant (disque débranché, Dropbox fermé ?).')}{' '}
                  Vos modifications seront envoyées dès que ce sera réglé.
                </p>
                {onDrive && google.available && (!google.account || status.problem?.includes('reconnectez')) && (
                  <div className="form-actions start">
                    <button className="primary" disabled={google.connecting} onClick={reconnect}>
                      <Icon name="login" />
                      {google.connecting ? WAITING_GOOGLE : 'Se reconnecter à Google…'}
                    </button>
                  </div>
                )}
              </div>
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
                <span>Nom de cet appareil</span>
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
                    text: `L’arbre reste sur cet appareil, mais il ne recevra plus les modifications des autres et ne leur enverra plus les siennes. ${
                      onDrive ? 'Le dossier sur Google Drive n’est pas effacé.' : 'Le dossier partagé n’est pas effacé.'
                    }`,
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
  )
}
