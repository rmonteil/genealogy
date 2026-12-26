import Icon from './Icon'

/** Boutons d'un dessin dans la barre d'app, toujours dans cet ordre (Arbre, Lignées, Carte). « Affichage » vient après. */
export default function ZoomActions({ zoom, onOut, onIn, onAll, onCenter }: {
  /** taille du dessin, écrite en pour cent (la carte n'en a pas) */
  zoom?: number
  onOut: () => void
  onIn: () => void
  onAll: () => void
  onCenter?: () => void
}) {
  return (
    <>
      <button className="icon-button" onClick={onOut} aria-label="Dézoomer" title="Dézoomer (Ctrl + molette)">
        <Icon name="zoom-out" />
      </button>
      <button className="icon-button" onClick={onIn} aria-label="Zoomer" title="Zoomer (Ctrl + molette)">
        <Icon name="zoom-in" />
      </button>
      {zoom !== undefined && <span className="zoom-level" aria-live="polite">{Math.round(zoom * 100)} %</span>}
      <button className="icon-button" onClick={onAll} aria-label="Vue d’ensemble" title="Réduire pour tout voir">
        <Icon name="fit-screen" />
        <span className="bar-label-wide">Vue d’ensemble</span>
      </button>
      {onCenter && (
        <button className="icon-button" onClick={onCenter} aria-label="Recentrer" title="Recentrer">
          <Icon name="focus" />
          <span className="bar-label-wide">Recentrer</span>
        </button>
      )}
    </>
  )
}
