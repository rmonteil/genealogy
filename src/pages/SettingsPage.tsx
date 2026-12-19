import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { signOut, useAuth } from '../auth/AuthProvider'
import Icon from '../components/Icon'
import TopAppBar from '../components/TopAppBar'
import { getTextSize, getTheme, setTextSize, setTheme, TEXT_SIZES, type Theme } from '../lib/preferences'

const THEMES: Array<{ value: Theme; label: string }> = [
  { value: 'light', label: 'Clair' },
  { value: 'dark', label: 'Sombre' },
  { value: 'system', label: 'Appareil' },
]

export default function SettingsPage() {
  const { treeId } = useParams()
  const navigate = useNavigate()
  const { session } = useAuth()
  const [size, setSize] = useState(getTextSize)
  const [theme, setThemeState] = useState(getTheme)

  return (
    <>
      <TopAppBar title="Réglages" onBack={treeId ? undefined : () => navigate('/')} />
      <main className="page">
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

        <h2 className="section-title">Compte</h2>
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
          <li>
            <button className="list-item" onClick={() => void signOut()}>
              <span className="list-icon"><Icon name="logout" /></span>
              <span className="text">
                <span className="headline">Se déconnecter</span>
                <span className="supporting">{session?.user.email}</span>
              </span>
            </button>
          </li>
        </ul>
      </main>
    </>
  )
}
