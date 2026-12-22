import { useMemo, useState } from 'react'
import type { Mosaic } from '../../lib/mosaic'
import Icon from '../Icon'

const toUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

/**
 * Aperçu avant impression : l'arbre une fois assemblé, avec le bord des feuilles, ou chaque feuille
 * telle qu'elle sortira de l'imprimante. Toucher une feuille l'ouvre en grand.
 */
export default function MosaicPreview({ mosaic }: { mosaic: Mosaic }) {
  /** feuille ouverte : 0 = le plan d'assemblage, `null` = l'arbre assemblé */
  const [opened, setOpened] = useState<number | null>(null)
  const first = mosaic.plan ? 0 : 1
  const page = opened === null ? null : Math.min(Math.max(opened, first), mosaic.count)
  const poster = useMemo(() => toUrl(mosaic.poster), [mosaic])
  const sheetUrl = useMemo(() => (page === null ? '' : toUrl(page === 0 ? mosaic.plan! : mosaic.sheet(page))), [mosaic, page])
  const { cols, rows } = mosaic.size
  const percent = (part: number, whole: number) => `${(part / whole) * 100}%`

  return (
    <div className="mosaic-preview">
      <div className="segmented" role="radiogroup" aria-label="Aperçu">
        {[
          { label: 'Arbre assemblé', on: page === null, pick: () => setOpened(null) },
          { label: 'Feuille par feuille', on: page !== null, pick: () => setOpened(page ?? first) },
        ].map((t) => (
          <button key={t.label} role="radio" aria-checked={t.on} className={t.on ? 'on' : ''} onClick={t.pick}>
            {t.on && <Icon name="check" size={18} />}
            {t.label}
          </button>
        ))}
      </div>

      {page === null ? (
        <>
          <div className="mosaic-scroll">
            <div className="mosaic-poster" style={{ aspectRatio: `${mosaic.width} / ${mosaic.height}`, '--cols': cols } as React.CSSProperties}>
              <img src={poster} alt="Arbre assemblé" />
              {mosaic.sheets.map((s) => {
                const style = {
                  left: percent(s.col * mosaic.stepX, mosaic.width),
                  top: percent(s.row * mosaic.stepY, mosaic.height),
                  right: s.col === cols - 1 ? 0 : percent(mosaic.width - (s.col + 1) * mosaic.stepX, mosaic.width),
                  bottom: s.row === rows - 1 ? 0 : percent(mosaic.height - (s.row + 1) * mosaic.stepY, mosaic.height),
                }
                return s.number === null ? (
                  <span key={`${s.row}-${s.col}`} className="mosaic-cell is-blank" style={style} title="Feuille vide : elle ne sera pas imprimée" />
                ) : (
                  <button
                    key={`${s.row}-${s.col}`}
                    className="mosaic-cell"
                    style={style}
                    onClick={() => setOpened(s.number)}
                    aria-label={`Voir la feuille ${s.number} (rangée ${s.row + 1}, colonne ${s.col + 1})`}
                  >
                    <span>{s.number}</span>
                  </button>
                )
              })}
            </div>
          </div>
          <p className="supporting-text">
            Touchez une feuille pour la voir en grand.
            {mosaic.sheets.length > mosaic.count && ' Les cases grises sont vides : elles ne seront pas imprimées.'}
          </p>
        </>
      ) : (
        <>
          <div className="mosaic-pager">
            <button className="icon-button" onClick={() => setOpened(page - 1)} disabled={page <= first} aria-label="Feuille précédente" title="Feuille précédente">
              <Icon name="back" />
            </button>
            <strong aria-live="polite">{page === 0 ? 'Plan d’assemblage' : `Feuille ${page} sur ${mosaic.count}`}</strong>
            <button className="icon-button" onClick={() => setOpened(page + 1)} disabled={page >= mosaic.count} aria-label="Feuille suivante" title="Feuille suivante">
              <Icon name="chevron-right" />
            </button>
          </div>
          <img
            className="mosaic-sheet"
            src={sheetUrl}
            alt={page === 0 ? 'Plan d’assemblage' : `Feuille ${page}`}
            style={{ aspectRatio: `${mosaic.sheetWidth} / ${mosaic.sheetHeight}` }}
          />
        </>
      )}
    </div>
  )
}
