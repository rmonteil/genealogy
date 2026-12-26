import { useEffect, useState, type ReactNode } from 'react'
import { useGoBack } from '../lib/navigation'
import Icon from './Icon'

/**
 * Barre d'application M3 (« small top app bar ») comme dans Robliv : 64 px, collée en haut,
 * teinte surface-container quand le contenu défile dessous.
 */
export default function TopAppBar({
  title,
  scrolledTitle,
  backTo,
  actions,
  children,
}: {
  title?: string
  /** écrit à la place du titre dès que le haut de la page n'est plus visible (nom de la personne) */
  scrolledTitle?: string
  /** montre la flèche « Retour » : elle ramène à l'écran d'où l'on vient, ou ici si l'on n'en a pas quitté d'autre */
  backTo?: string
  actions?: ReactNode
  /** contenu libre à la place du titre (barre de recherche) ; le titre reste alors pour les lecteurs d'écran */
  children?: ReactNode
}) {
  const goBack = useGoBack(backTo ?? '/')
  const [scrolled, setScrolled] = useState(false)
  const [passed, setPassed] = useState(false)
  useEffect(() => {
    const update = () => {
      setScrolled(scrollY > 4)
      setPassed(scrollY > 160)
    }
    update()
    addEventListener('scroll', update, { passive: true })
    return () => removeEventListener('scroll', update)
  }, [])
  return (
    // recherche + boutons : sur téléphone, la recherche passe sur une seconde ligne et le titre réapparaît
    <header className={['app-bar', scrolled && 'scrolled', children && actions && 'split'].filter(Boolean).join(' ')}>
      <div className="app-bar-row">
        {backTo !== undefined && (
          <button className="icon-button nav-icon" onClick={goBack} aria-label="Retour" title="Retour">
            <Icon name="back" />
          </button>
        )}
        {children ? (
          <>
            {/* écran sans titre visible (barre de recherche) : titre lu par les lecteurs d'écran */}
            {title && <h1 className="app-bar-hidden-title">{title}</h1>}
            <div className="app-bar-slot">{children}</div>
          </>
        ) : (
          <h1>{passed && scrolledTitle ? scrolledTitle : title}</h1>
        )}
        {actions && <div className="app-bar-actions">{actions}</div>}
      </div>
    </header>
  )
}
