import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import Icon from '../components/Icon'
import TextSizePicker from '../components/TextSizePicker'
import TopAppBar from '../components/TopAppBar'
import { useUi } from '../components/ui'
import { appInfo, isMobile, isSite, openDataFolder } from '../lib/api'
import { siteBundle } from '../lib/site'
import { useUpdates } from '../lib/updates'
import { getStrongContrast, getTheme, setStrongContrast, setTheme, type Theme } from '../lib/preferences'

const THEMES: Array<{ value: Theme; label: string }> = [
  { value: 'light', label: 'Clair' },
  { value: 'dark', label: 'Sombre' },
  { value: 'system', label: 'Appareil' },
]

export default function SettingsPage() {
  const { treeId } = useParams()
  const { snackbar } = useUi()
  const updates = useUpdates()
  const checking = updates.state.step === 'checking'
  async function searchUpdate() {
    try {
      const version = await updates.checkNow()
      snackbar(version ? `La version ${version} est disponible : utilisez le bandeau pour ${isMobile ? 'la télécharger' : 'l’installer'}.` : 'L’application est à jour.')
    } catch {
      snackbar('Impossible de vérifier les mises à jour. Vérifiez la connexion à Internet.')
    }
  }
  const [info, setInfo] = useState<{ data_dir: string; version: string } | null>(null)
  useEffect(() => {
    if (!isSite) appInfo().then(setInfo).catch(() => {})
  }, [])
  const [contrast, setContrast] = useState(getStrongContrast)
  const [theme, setThemeState] = useState(getTheme)

  return (
    <>
      <TopAppBar title={isSite ? 'Affichage' : 'Réglages'} backTo={treeId ? undefined : '/'} />
      <main className="page narrow">
        <h2 className="section-title">Affichage</h2>
        <div className="settings-block stretch">
          <p>Taille</p>
          <TextSizePicker />
          <p className="supporting-text">
            Textes, boutons, icônes et arbre changent ensemble.
            {!isMobile && !isSite && ' Au clavier : Ctrl et «\u00a0+\u00a0», ou Ctrl et «\u00a0−\u00a0».'}
          </p>
          <p>Couleurs</p>
          <div className="segmented" role="radiogroup" aria-label="Couleurs">
            {THEMES.map((t) => (
              <button key={t.value} role="radio" aria-checked={theme === t.value} className={theme === t.value ? 'on' : ''} onClick={() => { setTheme(t.value); setThemeState(t.value) }}>
                {theme === t.value && <Icon name="check" size={18} />}
                {t.label}
              </button>
            ))}
          </div>
          <label className="switch-row">
            <span>
              Contraste renforcé
              <span className="supporting-text switch-help">Textes et contours plus marqués</span>
            </span>
            <input type="checkbox" role="switch" className="switch" checked={contrast} onChange={(e) => { setStrongContrast(e.target.checked); setContrast(e.target.checked) }} />
          </label>
        </div>

        {treeId && !isSite && (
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
        {isSite ? (
          <SiteAbout />
        ) : (
        <>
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
            <li>
              <button className="list-item ripple" onClick={() => openDataFolder().catch((e: Error) => snackbar(e.message))}>
                <span className="list-icon"><Icon name="folder" /></span>
                <span className="text">
                  <span className="headline">Dossier des données</span>
                  <span className="supporting">{info?.data_dir ?? 'Là où l’arbre et les documents sont enregistrés'}</span>
                </span>
              </button>
            </li>
          )}
          <li>
            <button className="list-item ripple" onClick={searchUpdate} disabled={checking}>
              <span className="list-icon"><Icon name="download" /></span>
              <span className="text">
                <span className="headline">Rechercher une mise à jour</span>
                <span className="supporting">{checking ? 'Recherche en cours…' : 'L’application vérifie aussi toute seule à chaque ouverture'}</span>
              </span>
            </button>
          </li>
        </ul>
        {info && <p className="supporting-text padded">Arbre de famille, version {info.version}</p>}
        </>
        )}
      </main>
    </>
  )
}

/** Site familial : d'où vient ce site et ce qu'il montre. */
function SiteAbout() {
  const b = siteBundle()
  const [y, m, d] = b.generated_at.split('-')
  const living =
    b.living === 'tout'
      ? 'Les personnes vivantes y sont montrées avec toutes leurs informations.'
      : b.living === 'anonyme'
        ? 'Les personnes vivantes y apparaissent sans leur nom ni aucune information, pour protéger leur vie privée.'
        : 'Pour protéger leur vie privée, les personnes vivantes n’y apparaissent que par leur nom : ni dates, ni lieux, ni photos, ni documents.'
  return (
    <>
      <h2 className="section-title">À propos de ce site</h2>
      <div className="settings-block">
        <p>
          Ce site présente l’arbre « {b.tree.tree.name} » tel qu’il était le {d && m ? `${Number(d)}/${m}/${y}` : b.generated_at}. Il se consulte
          seulement : pour corriger ou compléter l’arbre, adressez-vous à la personne qui vous l’a envoyé.
        </p>
        <p>{living}</p>
        <p className="supporting-text">
          Il fonctionne sans Internet, sur ordinateur, tablette ou téléphone. Seul le fond détaillé de la carte vient d’Internet
          (OpenStreetMap). Créé avec l’application « Arbre de famille ».
        </p>
      </div>
    </>
  )
}
