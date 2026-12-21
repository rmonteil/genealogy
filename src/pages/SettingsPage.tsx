import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import Icon from '../components/Icon'
import TopAppBar from '../components/TopAppBar'
import { useUi } from '../components/ui'
import { appInfo, isMobile, openDataFolder } from '../lib/api'
import { useUpdates } from '../lib/updates'
import { getTextSize, getTheme, setTextSize, setTheme, TEXT_SIZES, type Theme } from '../lib/preferences'

const THEMES: Array<{ value: Theme; label: string }> = [
  { value: 'light', label: 'Clair' },
  { value: 'dark', label: 'Sombre' },
  { value: 'system', label: 'Appareil' },
]

export default function SettingsPage() {
  const { treeId } = useParams()
  const navigate = useNavigate()
  const { snackbar } = useUi()
  const updates = useUpdates()
  const checking = updates.state.step === 'checking'
  async function searchUpdate() {
    try {
      const version = await updates.checkNow()
      snackbar(version ? `La version ${version} est disponible : utilisez le bandeau pour l’installer.` : 'L’application est à jour.')
    } catch {
      snackbar('Impossible de vérifier les mises à jour. Vérifiez la connexion à Internet.')
    }
  }
  const [info, setInfo] = useState<{ data_dir: string; version: string } | null>(null)
  useEffect(() => {
    appInfo().then(setInfo).catch(() => {})
  }, [])
  const [size, setSize] = useState(getTextSize)
  const [theme, setThemeState] = useState(getTheme)

  return (
    <>
      <TopAppBar title="Réglages" onBack={treeId ? undefined : () => navigate('/')} />
      <main className="page narrow">
        {treeId && (
          <>
            <h2 className="section-title">Cet arbre</h2>
            <ul className="list">
              <li>
                <Link to={`/arbre/${treeId}/sauvegarde`} className="list-item ripple">
                  <span className="list-icon"><Icon name="save" /></span>
                  <span className="text">
                    <span className="headline">Sauvegarde et partage</span>
                    <span className="supporting">Copie sur clé USB, GEDCOM, site familial, synchronisation entre ordinateurs</span>
                  </span>
                  <Icon name="chevron-right" />
                </Link>
              </li>
              <li>
                <Link to={`/arbre/${treeId}/historique`} className="list-item ripple">
                  <span className="list-icon"><Icon name="history" /></span>
                  <span className="text">
                    <span className="headline">Historique des modifications</span>
                    <span className="supporting">Revoir et annuler les changements faits dans l’arbre</span>
                  </span>
                  <Icon name="chevron-right" />
                </Link>
              </li>
            </ul>
          </>
        )}
        <h2 className="section-title">Affichage</h2>
        <div className="settings-block">
          <p className="supporting-text">Taille du texte</p>
          <div className="segmented" role="radiogroup" aria-label="Taille du texte">
            {TEXT_SIZES.map((s, i) => (
              <button key={s.px} role="radio" aria-checked={size === i} className={size === i ? 'on' : ''} onClick={() => { setTextSize(i); setSize(i) }}>
                {size === i && <Icon name="check" size={18} />}
                {s.label}
              </button>
            ))}
          </div>
          <p className="supporting-text">Thème</p>
          <div className="segmented" role="radiogroup" aria-label="Thème">
            {THEMES.map((t) => (
              <button key={t.value} role="radio" aria-checked={theme === t.value} className={theme === t.value ? 'on' : ''} onClick={() => { setTheme(t.value); setThemeState(t.value) }}>
                {theme === t.value && <Icon name="check" size={18} />}
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <h2 className="section-title">Application</h2>
        <ul className="list">
          <li>
            <Link to="/" className="list-item ripple">
              <span className="list-icon"><Icon name="tree" /></span>
              <span className="text">
                <span className="headline">Mes arbres</span>
                <span className="supporting">Changer d’arbre ou en créer un autre</span>
              </span>
            </Link>
          </li>
          {!isMobile && (
            <>
              <li>
                <button className="list-item ripple" onClick={() => openDataFolder().catch((e: Error) => snackbar(e.message))}>
                  <span className="list-icon"><Icon name="folder" /></span>
                  <span className="text">
                    <span className="headline">Dossier des données</span>
                    <span className="supporting">{info?.data_dir ?? 'Là où l’arbre et les documents sont enregistrés'}</span>
                  </span>
                </button>
              </li>
              <li>
                <button className="list-item ripple" onClick={searchUpdate} disabled={checking}>
                  <span className="list-icon"><Icon name="download" /></span>
                  <span className="text">
                    <span className="headline">Rechercher une mise à jour</span>
                    <span className="supporting">{checking ? 'Recherche en cours…' : 'L’application vérifie aussi toute seule à chaque ouverture'}</span>
                  </span>
                </button>
              </li>
            </>
          )}
        </ul>
        {info && <p className="supporting-text padded">Arbre de famille, version {info.version}</p>}
      </main>
    </>
  )
}
