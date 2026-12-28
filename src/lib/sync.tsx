// Synchronisation entre appareils : par Google Drive (ordinateur et téléphone) ou par un dossier partagé
// (Dropbox, clé USB…, ordinateur seulement).
// Le cœur est dans src-tauri/src/sync.rs (et gdrive.rs) ; principe et format dans docs/PARTAGE.md.
// Envoyer ne change rien à l'arbre local : c'est automatique. Recevoir passe toujours par
// l'aperçu (useChangePreview) et crée une entrée annulable dans l'historique.
import { Channel, invoke } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useChangePreview } from '../components/ChangePreview'
import { useUi } from '../components/ui'
import { isDesktop, isMobile } from './api'
import { describeRows, type ChangeSummary, type RowChange } from './changes'
import { useTree } from './TreeContext'
import type { Tree } from './types'

export interface SyncLink {
  tree_id: string
  folder: string
  device_id: string
  device_name: string
  linked_at: string
  /** « gdrive:<id> » quand l'arbre est synchronisé par Google Drive */
  remote: string | null
}

export interface SyncStatus {
  link: SyncLink | null
  reachable: boolean
  pending_out: number
  pending_in: number
  devices: string[]
  /** pourquoi le dossier n'est pas accessible, quand on le sait (Google Drive) */
  problem: string | null
}

export interface GoogleAccount {
  email: string
  name: string
}

export interface DriveTree {
  folder_id: string
  tree_id: string
  name: string
}

/** Premier envoi ou premier téléchargement, en octets. */
export interface DriveProgress {
  done: number
  total: number
}

/** « 45 % (130 Mo sur 290 Mo) » */
export function progressText({ done, total }: DriveProgress): string {
  const mo = (n: number) => `${Math.max(1, Math.round(n / 1e6)).toLocaleString('fr-FR')} Mo`
  const percent = total > 0 ? Math.min(100, Math.floor((done * 100) / total)) : 0
  return total < 2e6 ? `${percent} %` : `${percent} % (${mo(done)} sur ${mo(total)})`
}

export interface Incoming {
  entries: Array<{ uid: string; label: string; created_at: string; device_name: string }>
  rows: RowChange[]
  conflicts: RowChange[]
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args)
  } catch (e) {
    throw new Error(typeof e === 'string' ? e : (e as Error)?.message ?? String(e))
  }
}

export const syncStatus = (treeId: string) => call<SyncStatus>('sync_status', { tree_id: treeId })
export const defaultDeviceName = () => call<string>('sync_default_device_name')
export const syncSend = (treeId: string) => call<number>('sync_send', { tree_id: treeId })
export const syncIncoming = (treeId: string) => call<Incoming>('sync_incoming', { tree_id: treeId })
export const syncReceive = (treeId: string, uids: string[]) => call<ChangeSummary | null>('sync_receive', { tree_id: treeId, uids })
export const renameDevice = (treeId: string, name: string) => call<void>('sync_rename_device', { tree_id: treeId, name })
export const unlinkSync = (treeId: string) => call<void>('sync_unlink', { tree_id: treeId })

// ---------- Google Drive (voir src-tauri/src/gdrive.rs) ----------
export const isDriveLink = (l: SyncLink | null | undefined) => !!l?.remote?.startsWith('gdrive:')
export const googleDriveAvailable = () => call<boolean>('google_drive_available')
export const googleAccount = () => call<GoogleAccount | null>('google_drive_account')
/** Ouvre la page de connexion de Google dans le navigateur et attend que la personne ait accepté. */
export const connectGoogle = () => call<GoogleAccount>('google_drive_connect')
export const disconnectGoogle = () => call<void>('google_drive_disconnect')
export const shareTreeOnDrive = (treeId: string, deviceName: string, onProgress: (p: DriveProgress) => void) =>
  call<SyncLink>('sync_share_drive', { tree_id: treeId, device_name: deviceName, on_progress: new Channel<DriveProgress>(onProgress) })
export const driveTrees = () => call<DriveTree[]>('google_drive_trees')
export const joinDriveTree = (t: DriveTree, deviceName: string, onProgress: (p: DriveProgress) => void) =>
  call<Tree>('sync_join_drive', {
    folder_id: t.folder_id,
    tree_id: t.tree_id,
    device_name: deviceName,
    on_progress: new Channel<DriveProgress>(onProgress),
  })
/** Arrête ce téléchargement ; `joinDriveTree` échoue alors avec un message qui le dit. */
export const stopJoining = () => call<void>('sync_join_stop')
/** Arbres synchronisés sur cet appareil (identifiants). */
export const syncedTrees = () => call<string[]>('synced_trees')

/** Copies du même arbre déjà présentes ici (sauvegarde importée avant de rejoindre) : l'import ajoute « (2) » au besoin. */
export function copiesOf<T extends { id: string; name: string }>(joined: { id: string; name: string }, trees: T[], synced: string[]): T[] {
  const plain = (name: string) => name.replace(/ \(\d+\)$/, '').trim().toLocaleLowerCase('fr')
  return trees.filter((t) => t.id !== joined.id && !synced.includes(t.id) && plain(t.name) === plain(joined.name))
}

/** Synchronisation dans l'application, ordinateur ou téléphone (pas dans le site familial). */
export const syncAvailable = isDesktop
/** Le partage par dossier n'existe que sur ordinateur (Android ne donne pas accès à un dossier libre). */
export const folderSyncAvailable = isDesktop && !isMobile

async function pickFolder(title: string): Promise<string | null> {
  const dir = await open({ title, directory: true, multiple: false })
  return typeof dir === 'string' ? dir : null
}

/** Partage l'arbre dans un sous-dossier du dossier choisi. Renvoie null si on a annulé. */
export async function shareTree(treeId: string, deviceName: string): Promise<SyncLink | null> {
  const folder = await pickFolder('Choisir le dossier partagé (Dropbox, Google Drive…)')
  if (!folder) return null
  return call('sync_share', { tree_id: treeId, folder, device_name: deviceName })
}

/** Ajoute ici un arbre partagé par un autre. Renvoie null si on a annulé. */
export async function joinFolderTree(deviceName: string): Promise<Tree | null> {
  const folder = await pickFolder('Choisir le dossier de l’arbre partagé')
  if (!folder) return null
  return call('sync_join', { folder, device_name: deviceName })
}

// ---------- État partagé par les écrans d'un arbre ----------

type SyncApi = {
  status: SyncStatus | null
  busy: boolean
  refresh: () => Promise<void>
  /** Envoie, puis montre l'aperçu de ce qui a été reçu. */
  syncNow: () => Promise<void>
}

const Ctx = createContext<SyncApi>({ status: null, busy: false, refresh: async () => {}, syncNow: async () => {} })
export const useSync = () => useContext(Ctx)

/** Intervalle des vérifications automatiques (envoi et nouvelles modifications reçues). */
const POLL_MS = (isMobile ? 10 : 2) * 60 * 1000 // téléphone : données mobiles et batterie

export function SyncProvider({ children }: { children: ReactNode }) {
  const { data } = useTree()
  const treeId = data.tree.id
  const { confirmChange } = useChangePreview()
  const { snackbar } = useUi()
  const [status, setStatus] = useState<SyncStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const running = useRef(false)

  const refresh = useCallback(async () => {
    if (!syncAvailable) return
    let s = await syncStatus(treeId)
    // envoyer ne change rien ici : on le fait sans demander
    if (s.link && s.reachable && s.pending_out > 0) {
      await syncSend(treeId)
      s = await syncStatus(treeId)
    }
    setStatus(s)
  }, [treeId])

  const syncNow = useCallback(async () => {
    if (running.current) return
    running.current = true
    setBusy(true)
    try {
      const sent = await syncSend(treeId)
      const inc = await syncIncoming(treeId)
      const uids = inc.entries.map((e) => e.uid)
      if (uids.length === 0) {
        snackbar(sent ? `${sent} modification${sent > 1 ? 's' : ''} envoyée${sent > 1 ? 's' : ''}. Rien de nouveau à recevoir.` : 'Tout est à jour.')
      } else if (inc.rows.length === 0) {
        // déjà identiques ici (ou votre version, plus récente, est gardée) : rien à montrer
        await syncReceive(treeId, uids)
        snackbar('Tout est à jour.')
      } else {
        const devices = [...new Set(inc.entries.map((e) => e.device_name))].join(', ')
        const n = inc.entries.length
        const titles = describeRows(inc.conflicts, data).map((l) => l.title)
        const both = titles.length > 6 ? [...titles.slice(0, 5), `et ${titles.length - 5} autres`] : titles
        const intro =
          `${n} modification${n > 1 ? 's' : ''} faite${n > 1 ? 's' : ''} sur ${devices}. Vérifiez-les avant de les enregistrer ; vous pourrez les annuler depuis l’historique.` +
          (both.length
            ? ` Modifié aussi sur cet appareil : ${both.join(', ')}. Pour chacun, c’est la modification la plus récente qui est gardée.`
            : '')
        await confirmChange({
          title: `Modifications reçues (${devices})`,
          intro,
          confirmLabel: 'Recevoir',
          doneText: 'Modifications reçues.',
          preview: async () => inc.rows,
          apply: async () => ({ change: await syncReceive(treeId, uids) }),
        })
      }
      await refresh()
    } catch (e) {
      snackbar((e as Error).message)
    } finally {
      running.current = false
      setBusy(false)
    }
  }, [treeId, data, confirmChange, snackbar, refresh])

  useEffect(() => {
    if (!syncAvailable) return
    const tick = () => refresh().catch(() => {}) // dossier momentanément inaccessible : on réessaiera
    tick()
    const timer = window.setInterval(tick, POLL_MS)
    // au retour dans l'application : la fenêtre reprend la main (ordinateur) ou redevient visible (téléphone)
    const visible = () => document.visibilityState === 'visible' && tick()
    const back = isMobile ? 'visibilitychange' : 'focus'
    const target = isMobile ? document : window
    target.addEventListener(back, visible)
    return () => {
      window.clearInterval(timer)
      target.removeEventListener(back, visible)
    }
  }, [refresh])

  // chaque modification locale part dans le dossier partagé quelques secondes après
  const lastData = useRef(data)
  useEffect(() => {
    if (lastData.current === data) return
    lastData.current = data
    if (!status?.link) return
    const timer = window.setTimeout(() => refresh().catch(() => {}), 3000)
    return () => window.clearTimeout(timer)
  }, [data, status?.link, refresh])

  return <Ctx.Provider value={{ status, busy, refresh, syncNow }}>{children}</Ctx.Provider>
}
