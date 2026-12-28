import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { isMobile, listTrees } from '../lib/api'
import { useDeleteTree } from '../lib/useDeleteTree'
import type { Tree } from '../lib/types'
import Icon from './Icon'
import Modal from './Modal'
import {
  connectGoogle,
  copiesOf,
  defaultDeviceName,
  disconnectGoogle,
  driveTrees,
  folderSyncAvailable,
  googleAccount,
  googleDriveAvailable,
  joinDriveTree,
  joinFolderTree,
  progressText,
  stopJoining,
  syncedTrees,
  type DriveProgress,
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

export const WAITING_GOOGLE = isMobile ? 'En attente de Google…' : 'En attente de Google… (terminez dans le navigateur)'

/** Premier envoi ou téléchargement : combien est fait, et ce qu'il faut savoir si on doit s'arrêter. */
export function DriveProgressBar({ progress, waiting }: { progress: DriveProgress | null; waiting: string }) {
  const percent = progress && progress.total > 0 ? (progress.done * 100) / progress.total : null
  return (
    <div className="drive-progress">
      <p role="status">{progress ? progressText(progress) : waiting}</p>
      <span className="update-progress" aria-hidden="true">
        <span style={{ width: `${percent ?? 30}%` }} className={percent === null ? 'indeterminate' : undefined} />
      </span>
      <p className="supporting-text">
        {isMobile ? 'De préférence en Wi-Fi. Restez dans l’application, l’écran reste allumé.' : 'Laissez l’application ouverte.'} En cas de
        coupure, ce qui est déjà passé ne sera pas à refaire.
      </p>
    </div>
  )
}

/** Texte et bouton de connexion à Google, avec l'explication de ce que l'application pourra voir. */
export function GoogleConnect({ connecting, onConnect }: { connecting: boolean; onConnect: () => void }) {
  return (
    <>
      <p className="supporting-text">
        {isMobile
          ? 'Google vous demande quel compte utiliser : choisissez le même que sur l’ordinateur et acceptez.'
          : 'Une page de Google s’ouvre dans votre navigateur : choisissez votre compte et acceptez.'}{' '}
        L’application ne voit que les
        fichiers qu’elle range elle-même dans votre Google Drive (un dossier « Arbre de famille »), rien d’autre.
      </p>
      <button className="tonal" disabled={connecting} onClick={onConnect}>
        <Icon name="login" />
        {connecting ? WAITING_GOOGLE : 'Se connecter à Google…'}
      </button>
    </>
  )
}

/** Sur un petit écran, un message en bas de la fenêtre passerait inaperçu. */
const showIt = (p: HTMLElement | null) => p?.scrollIntoView({ block: 'nearest' })

/** Écran des arbres : ajouter ici un arbre partagé (Google Drive, ou dossier sur ordinateur). */
export function JoinTreeDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const google = useGoogleAccount()
  const [deviceName, setDeviceName] = useState('')
  const [trees, setTrees] = useState<DriveTree[] | null>(null)
  const [progress, setProgress] = useState<DriveProgress | null>(null)
  /** arbre rejoint alors qu'une copie du même arbre, importée avant, est déjà ici */
  const [joined, setJoined] = useState<{ tree: Tree; copies: Tree[] } | null>(null)
  const removeTree = useDeleteTree()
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

  function open(t: Tree) {
    onClose()
    navigate(`/arbre/${t.id}`)
  }

  async function removeCopy(copy: Tree) {
    if (!joined) return
    try {
      if (!(await removeTree(copy))) return
      const copies = joined.copies.filter((c) => c.id !== copy.id)
      if (copies.length > 0) setJoined({ ...joined, copies })
      else open(joined.tree)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function run(label: string, f: () => Promise<Tree | null>) {
    setWorking(label)
    setError(null)
    setProgress(null)
    try {
      const t = await f()
      if (!t) return
      const copies = await Promise.all([listTrees(), syncedTrees()])
        .then(([trees, synced]) => copiesOf(t, trees, synced))
        .catch(() => [])
      if (copies.length > 0) setJoined({ tree: t, copies })
      else open(t)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setWorking(null)
    }
  }

  const busy = working !== null

  if (joined) {
    return (
      <Modal title="Arbre rejoint" onClose={() => open(joined.tree)}>
        <p className="dialog-text">
          « {joined.tree.name} » est maintenant synchronisé ici. Une autre copie du même arbre, importée avant, est aussi sur cet appareil :
          elle ne recevra aucune modification.
        </p>
        <ul className="list">
          {joined.copies.map((c) => (
            <li key={c.id}>
              <button className="list-item ripple" onClick={() => void removeCopy(c)}>
                <span className="list-icon"><Icon name="delete" /></span>
                <span className="text">
                  <span className="headline">Supprimer la copie « {c.name} »</span>
                  <span className="supporting">Ce que vous y avez changé depuis l’import serait perdu</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {error && <p className="error-text" role="alert">{error}</p>}
        <div className="form-actions">
          <button className="primary" onClick={() => open(joined.tree)}>Ouvrir l’arbre synchronisé</button>
        </div>
      </Modal>
    )
  }

  const downloading = busy && working !== 'dossier' ? trees?.find((t) => t.folder_id === working) : undefined
  if (downloading) {
    return (
      <Modal title="Rejoindre un arbre partagé" onClose={() => void stopJoining()} wide busy>
        <p className="dialog-text">
          Téléchargement de l’arbre « {downloading.name} », de ses photos et de ses documents.
        </p>
        <DriveProgressBar progress={progress} waiting="Recherche des fichiers sur Google Drive…" />
        <div className="form-actions">
          <button className="text" onClick={() => void stopJoining()}>Arrêter le téléchargement</button>
        </div>
      </Modal>
    )
  }

  return (
    <Modal title="Rejoindre un arbre partagé" onClose={() => !busy && onClose()} wide busy={busy}>
      <p className="dialog-text">
        Pour retrouver ici un arbre partagé depuis un autre appareil et recevoir ses modifications. Chaque modification
        reçue vous sera montrée avant d’être enregistrée.
      </p>
      <label className="field">
        <span>Nom de cet appareil</span>
        <input value={deviceName} onChange={(e) => setDeviceName(e.target.value)} placeholder={isMobile ? 'ex. Téléphone de Robin' : 'ex. Ordinateur de Robin'} />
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
                {trees?.length === 0 && ' : aucun pour l’instant. Partagez d’abord l’arbre depuis l’autre appareil (Réglages › Synchronisation), avec le même compte Google.'}
              </p>
              {trees === null && !error && <p className="supporting-text">Recherche…</p>}
              {trees && trees.length > 0 && (
                <ul className="list">
                  {trees.map((t) => (
                    <li key={t.folder_id}>
                      <button
                        className="list-item ripple"
                        disabled={busy || !deviceName.trim()}
                        onClick={() => run(t.folder_id, () => joinDriveTree(t, deviceName, setProgress))}
                      >
                        <span className="list-icon"><Icon name="tree" /></span>
                        <span className="text">
                          <span className="headline">{t.name}</span>
                          <span className="supporting">Rejoindre cet arbre</span>
                        </span>
                        <Icon name="chevron-right" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {!busy && (
                <button
                  className="text"
                  onClick={async () => {
                    setError(null)
                    await google.disconnect()
                  }}
                >
                  Changer de compte
                </button>
              )}
            </>
          )}
          {google.error && <p className="error-text" role="alert" ref={showIt}>{google.error}</p>}
        </>
      )}

      {folderSyncAvailable && <>
      <h3 className="section-title flush">Dans un dossier partagé</h3>
      <p className="supporting-text">
        Dropbox, OneDrive, dossier réseau, clé USB… : choisissez le dossier de l’arbre, créé par « Partager dans un dossier ».
      </p>
      <button className="tonal" disabled={busy || !deviceName.trim()} onClick={() => run('dossier', () => joinFolderTree(deviceName))}>
        <Icon name="folder" />
        {working === 'dossier' ? 'Ouverture…' : 'Choisir le dossier…'}
      </button>
      </>}

      {error && <p className="error-text" role="alert" ref={showIt}>{error}</p>}
    </Modal>
  )
}
