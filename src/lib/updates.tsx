// Mises à jour de l'application : vérifie au démarrage si une nouvelle version a été publiée
// sur GitHub (fichier latest.json de la dernière version) et l'installe à la demande.
// Les paquets sont signés : l'application refuse tout fichier dont la signature ne correspond pas
// à la clé publique inscrite dans src-tauri/tauri.conf.json.
// Sur Android, le module de mises à jour de Tauri n'existe pas : on demande au cœur Rust la dernière
// version publiée, de télécharger son APK, puis d'ouvrir l'installation d'Android. Le navigateur ne sert qu'en secours.
import { relaunch } from '@tauri-apps/plugin-process'
import { check, type Update } from '@tauri-apps/plugin-updater'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { checkApkUpdate, installApkUpdate, isDesktop, isMobile, openApkUpdate, type ApkUpdate } from './api'

export type UpdateState =
  | { step: 'idle' }
  | { step: 'checking' }
  | { step: 'available'; version: string }
  | { step: 'downloading'; version: string; percent: number | null }
  | { step: 'installing'; version: string }
  | { step: 'error'; version: string; message: string }

type UpdateApi = {
  state: UpdateState
  /** Vrai quand l'utilisateur a choisi « Plus tard » : le bandeau reste caché jusqu'au prochain lancement. */
  dismissed: boolean
  dismiss: () => void
  /** Cherche une nouvelle version. Renvoie le numéro trouvé, ou null si l'application est à jour. */
  checkNow: () => Promise<string | null>
  install: () => Promise<void>
  /** Sur téléphone, si l'application n'y arrive pas : télécharger par le navigateur. */
  openInBrowser: () => Promise<void>
}

const UpdateContext = createContext<UpdateApi>({
  state: { step: 'idle' },
  dismissed: true,
  dismiss: () => {},
  checkNow: async () => null,
  install: async () => {},
  openInBrowser: async () => {},
})

export const useUpdates = () => useContext(UpdateContext)

/** Pourcentage téléchargé, ou null si la taille totale est inconnue. */
export function percentOf(done: number, total: number | undefined): number | null {
  if (!total) return null
  return Math.min(100, Math.round((done / total) * 100))
}

/** Au-delà, la recherche est abandonnée : le bouton des Réglages ne doit jamais rester grisé. */
export const CHECK_TIMEOUT_MS = 20_000
/** Délai de la requête elle-même sur ordinateur (15 s aussi côté Rust pour Android). */
const REQUEST_TIMEOUT_MS = 15_000

class CheckTimeout extends Error {}

/** Attend `promise`, mais échoue après `ms` si elle ne répond pas. */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new CheckTimeout('Délai dépassé')), ms)
    promise.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}

/** Ce qu'on dit quand la recherche échoue. Les messages du module de Tauri, en anglais, ne sont pas montrés. */
export function checkErrorMessage(e: unknown, mobile: boolean): string {
  if (e instanceof CheckTimeout) return 'La recherche n’a pas abouti : pas de réponse. Réessayez dans un moment.'
  const ours = mobile && e instanceof Error ? e.message : ''
  return ours || 'Impossible de vérifier les mises à jour. Vérifiez la connexion à Internet.'
}

/** Une recherche ratée ne fait pas oublier une nouvelle version déjà trouvée. */
const afterFailure = (s: UpdateState): UpdateState => (s.step === 'checking' ? { step: 'idle' } : s)

/** Délai avant la première vérification, pour ne pas ralentir l'ouverture de l'application. */
const FIRST_CHECK_DELAY_MS = 3000

export function UpdateProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<UpdateState>({ step: 'idle' })
  const [dismissed, setDismissed] = useState(false)
  const update = useRef<Update | null>(null)
  const apk = useRef<ApkUpdate | null>(null)
  const busy = useRef(false)

  const checkNow = useCallback(async () => {
    if (!isDesktop || busy.current) return update.current?.version ?? apk.current?.version ?? null
    setState((s) => (s.step === 'idle' ? { step: 'checking' } : s))
    if (isMobile) {
      try {
        const found = await withTimeout(checkApkUpdate(), CHECK_TIMEOUT_MS)
        apk.current = found
        setState(found ? { step: 'available', version: found.version } : { step: 'idle' })
        if (found) setDismissed(false)
        return found?.version ?? null
      } catch (e) {
        setState(afterFailure)
        throw e instanceof Error ? e : new Error(String(e))
      }
    }
    try {
      const found = await withTimeout(check({ timeout: REQUEST_TIMEOUT_MS }), CHECK_TIMEOUT_MS)
      update.current = found
      setState(found ? { step: 'available', version: found.version } : { step: 'idle' })
      if (found) setDismissed(false)
      return found?.version ?? null
    } catch (e) {
      setState(afterFailure)
      throw e instanceof Error ? e : new Error(String(e))
    }
  }, [])

  const install = useCallback(async () => {
    if (isMobile) {
      const found = apk.current
      if (!found || busy.current) return
      busy.current = true
      const { version } = found
      try {
        setState({ step: 'downloading', version, percent: null })
        await installApkUpdate(found, (percent) => setState({ step: 'downloading', version, percent }))
        // Android prend la suite. Si la personne y renonce, le bandeau propose encore d'installer le fichier gardé.
        setState({ step: 'available', version })
      } catch (e) {
        const message = typeof e === 'string' ? e : (e as Error)?.message ?? String(e)
        setState({ step: 'error', version, message })
      } finally {
        busy.current = false
      }
      return
    }
    const found = update.current
    if (!found || busy.current) return
    busy.current = true
    const version = found.version
    let total: number | undefined
    let done = 0
    try {
      setState({ step: 'downloading', version, percent: null })
      await found.downloadAndInstall((event) => {
        if (event.event === 'Started') {
          total = event.data.contentLength
          setState({ step: 'downloading', version, percent: percentOf(0, total) })
        } else if (event.event === 'Progress') {
          done += event.data.chunkLength
          setState({ step: 'downloading', version, percent: percentOf(done, total) })
        } else {
          setState({ step: 'installing', version })
        }
      })
      // Sous Windows, l'installeur ferme lui-même l'application ; ailleurs on la relance.
      await relaunch()
    } catch (e) {
      busy.current = false
      const message = typeof e === 'string' ? e : (e as Error)?.message ?? String(e)
      setState({ step: 'error', version, message })
    }
  }, [])

  const openInBrowser = useCallback(async () => {
    const found = apk.current
    if (!found) return
    try {
      await openApkUpdate(found.url)
      setDismissed(true)
    } catch (e) {
      setState({ step: 'error', version: found.version, message: e instanceof Error ? e.message : String(e) })
    }
  }, [])

  useEffect(() => {
    if (!isDesktop) return
    // Hors connexion ou GitHub injoignable : on se tait, l'application fonctionne normalement.
    const timer = window.setTimeout(() => checkNow().catch(() => {}), FIRST_CHECK_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [checkNow])

  return (
    <UpdateContext.Provider value={{ state, dismissed, dismiss: () => setDismissed(true), checkNow, install, openInBrowser }}>
      {children}
    </UpdateContext.Provider>
  )
}
