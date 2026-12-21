import { PROBABLE_HELP } from '../lib/proof'

/** Légende des dessins : trait plein = confirmé ou non classé, pointillés = probable. */
export default function ProbableLegend({ count }: { count: number }) {
  if (count === 0) return null
  return (
    <div className="probable-legend" aria-label="Légende">
      <p className="probable-legend-row">
        <span className="legend-swatch solid" aria-hidden />
        <span>Confirmé ou donné par la famille</span>
      </p>
      <p className="probable-legend-row">
        <span className="legend-swatch dashed" aria-hidden />
        <span title={PROBABLE_HELP}>
          <span className="probable-tag">Probable</span> pas encore vu sur un acte
        </span>
      </p>
      <p className="supporting-text">
        {count.toLocaleString('fr-FR')} probable{count > 1 ? 's' : ''} dans l’arbre
      </p>
    </div>
  )
}
