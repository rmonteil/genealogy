import { Component, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import Icon from './Icon'

/**
 * Écran de secours : une erreur imprévue dans un écran laisse la barre de navigation utilisable, au lieu d'une
 * fenêtre blanche. Changer d'écran suffit à repartir.
 */
export default function ErrorScreen({ children, home }: { children: ReactNode; home: string }) {
  const { key } = useLocation()
  const navigate = useNavigate()
  return (
    <Boundary
      place={key}
      fallback={(retry) => (
        <main className="page narrow">
          <div className="empty-state" role="alert">
            <Icon name="info" size={48} />
            <h2>Cet écran n’a pas pu s’afficher</h2>
            <p>Votre arbre est intact : rien n’a été modifié ni perdu. Réessayez, ou choisissez un autre écran.</p>
            <div className="form-actions">
              <button className="text" onClick={retry}>
                Réessayer
              </button>
              <button onClick={() => navigate(home)}>
                Aller à l’arbre
              </button>
            </div>
          </div>
        </main>
      )}
    >
      {children}
    </Boundary>
  )
}

interface Props {
  /** l'erreur est oubliée quand on change d'endroit */
  place: string
  fallback: (retry: () => void) => ReactNode
  children: ReactNode
}

class Boundary extends Component<Props, { failedAt: string | null }> {
  /** `null` : tout va bien ; `''` : l'erreur vient d'arriver, son endroit n'est pas encore noté */
  state = { failedAt: null as string | null }
  static getDerivedStateFromError() {
    return { failedAt: '' }
  }
  componentDidUpdate(before: Props) {
    if (this.state.failedAt === '') this.setState({ failedAt: this.props.place })
    else if (this.state.failedAt !== null && before.place !== this.props.place) this.setState({ failedAt: null })
  }
  render() {
    const { failedAt } = this.state
    if (failedAt === null) return this.props.children
    return this.props.fallback(() => this.setState({ failedAt: null }))
  }
}
