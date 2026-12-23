import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from './Icon'
import Modal from './Modal'
import {
  connectGoogle,
  defaultDeviceName,
  disconnectGoogle,
  driveTrees,
  googleAccount,
  googleDriveAvailable,
  joinDriveTree,
  joinFolderTree,
  type DriveTree,
  type GoogleAccount,
} from '../lib/sync'

/** Compte Google connecté (Google Drive), et ce qu'il faut pour se connecter ou se déconnecter. */
export function useGoogleAccount() {
  const [available, setAvailable] = useState(false)
  const [account, setAccount] = useState<GoogleAccount | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    googleDriveAvailable()
      .then(async (ok) => {
        setAvailable(ok)
        if (ok) setAccount(await googleAccount())
      })
      .catch(() => setAvailable(false))
  }, [])

  const connect = useCallback(async () => {
    setConnecting(true)
    setError(null)
    try {
      const a = await connectGoogle()
      setAccount(a)
      return a
    } catch (e) {
      setError((e as Error).message)
      return null
    } finally {
      setConnecting(false)
    }
  }, [])

  const disconnect = useCallback(async () => {
    await disconnectGoogle()
    setAccount(null)
  }, [])

  return { available, account, connecting, error, connect, disconnect }
}

/** Texte et bouton de connexion à Google, avec l'explication de ce que l'application pourra voir. */
export function GoogleConnect({ connecting, onConnect }: { connecting: boolean; onConnect: () => void }) {
  return (
    <>
      <p className="supporting-text">
        Une page de Google s’ouvre dans votre navigateur : choisissez votre compte et acceptez. L’application ne voit que les
        fichiers qu’elle range elle-même dans votre Google Drive (un dossier « Arbre de famille »), rien d’autre.
      </p>
      <button className="tonal" disabled={connecting} onClick={onConnect}>
        <Icon name="login" />
        {connecting ? 'En attente de Google… (terminez dans le navigateur)' : 'Se connecter à Google…'}
      </button>
    </>
  )
}

/** Écran des arbres : ajouter sur cet ordinateur un arbre partagé (Google Drive ou dossier). */
export function JoinTreeDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const google = useGoogleAccount()
  const [deviceName, setDeviceName] = useState('')
  const [trees, setTrees] = useState<DriveTree[] | null>(null)
  const [working, setWorking] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    defaultDeviceName().then(setDeviceName).catch(() => {})
  }, [])

  useEffect(() => {
    if (!google.account) return
    setTrees(null)
    driveTrees()
      .then(setTrees)
      .catch((e) => setError((e as Error).message))
  }, [google.account])

  async function run(label: string, f: () => Promise<{ id: string } | null>) {
    setWorking(label)
    setError(null)
    try {
      const t = await f()
      if (t) {
        onClose()
        navigate(`/arbre/${t.id}`)
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setWorking(null)
    }
  }

  const busy = working !== null
  return (
    <Modal title="Rejoindre un arbre partagé" onClose={onClose} wide busy={busy}>
      <p className="dialog-text">
        Pour retrouver ici un arbre partagé depuis un autre ordinateur et recevoir ses modifications. Chaque modification
        reçue vous sera montrée avant d’être enregistrée.
      </p>
      <label className="field">
        <span>Nom de cet ordinateur</span>
        <input value={deviceName} onChange={(e) => setDeviceName(e.target.value)} placeholder="ex. Ordinateur de Robin" />
      </label>

      {google.available && (
        <>
          <h3 className="section-title flush">Sur Google Drive</h3>
          {!google.account ? (
            <GoogleConnect connecting={google.connecting} onConnect={google.connect} />
          ) : (
            <>
              <p className="supporting-text">
                Arbres partagés avec le compte <strong>{google.account.email}</strong>
                {trees?.length === 0 && ' : aucun pour l’instant. Partagez d’abord l’arbre sur l’autre ordinateur (Réglages › Sauvegarde et partage).'}
              </p>
              {trees === null && !error && <p className="supporting-text">Recherche…</p>}
              {trees && trees.length > 0 && (
                <ul className="list">
                  {trees.map((t) => (
                    <li key={t.folder_id}>
                      <button
                        className="list-item ripple"
                        disabled={busy || !deviceName.trim()}
                        onClick={() => run(t.folder_id, () => joinDriveTree(t, deviceName))}
                      >
                        <span className="list-icon"><Icon name="tree" /></span>
                        <span className="text">
                          <span className="headline">{t.name}</span>
                          <span className="supporting">
                            {working === t.folder_id ? 'Téléchargement de l’arbre et de ses documents…' : 'Rejoindre cet arbre'}
                          </span>
                        </span>
                        <Icon name="chevron-right" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          {google.error && <p className="error-text" role="alert">{google.error}</p>}
        </>
      )}

      <h3 className="section-title flush">Dans un dossier partagé</h3>
      <p className="supporting-text">
        Dropbox, OneDrive, dossier réseau, clé USB… : choisissez le dossier de l’arbre, créé par « Partager dans un dossier ».
      </p>
      <button className="tonal" disabled={busy || !deviceName.trim()} onClick={() => run('dossier', () => joinFolderTree(deviceName))}>
        <Icon name="folder" />
        {working === 'dossier' ? 'Ouverture…' : 'Choisir le dossier…'}
      </button>

      {error && <p className="error-text" role="alert">{error}</p>}
    </Modal>
  )
}
