import { Fragment, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { MOIS } from '../lib/dates'
import { fullName } from '../lib/family'
import { dateGrid, datedEvents, DAYS_IN_MONTH, gridLevel, type DateEvent } from '../lib/stats'
import { personTarget } from '../lib/personShortcuts'
import { useTree } from '../lib/TreeContext'
import type { TreeData } from '../lib/types'
import Icon from './Icon'

type Filter = 'tout' | DateEvent

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'tout', label: 'Tout' },
  { id: 'naissance', label: 'Naissances' },
  { id: 'mariage', label: 'Mariages' },
  { id: 'deces', label: 'Décès' },
]

/** « 3 naissances », « 1 mariage », « 2 événements » */
const NOUNS: Record<Filter, [string, string]> = {
  tout: ['événement', 'événements'],
  naissance: ['naissance', 'naissances'],
  mariage: ['mariage', 'mariages'],
  deces: ['décès', 'décès'],
}
const count = (n: number, f: Filter) => `${n.toLocaleString('fr-FR')} ${NOUNS[f][n > 1 ? 1 : 0]}`
const EVENT_WORD: Record<DateEvent, string> = { naissance: 'Naissance', mariage: 'Mariage', deces: 'Décès' }
const dayName = (day: number, month: number) => `${day === 1 ? '1er' : day} ${MOIS[month - 1]}`
const SHORT_MONTHS = ['janv.', 'févr.', 'mars', 'avril', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']
const shortMonth = (m: number) => SHORT_MONTHS[m - 1]
const DAY_LABELS = new Set([1, 5, 10, 15, 20, 25, 30])

/**
 * Grille « à la GitHub » : un carré par jour de l'année (12 mois × 31 jours), d'autant plus foncé
 * que des naissances, mariages ou décès de l'arbre tombent ce jour-là.
 */
export default function DateHeatmap({ data }: { data: TreeData }) {
  const { index } = useTree()
  const navigate = useNavigate()
  const [filter, setFilter] = useState<Filter>('tout')
  const [picked, setPicked] = useState<{ month: number; day: number } | null>(null)

  const all = useMemo(() => datedEvents(data), [data])
  const events = useMemo(() => (filter === 'tout' ? all : all.filter((e) => e.event === filter)), [all, filter])
  const grid = useMemo(() => dateGrid(events), [events])

  const top = useMemo(() => {
    const cells: Array<{ month: number; day: number; n: number }> = []
    grid.counts.forEach((row, m) => row.forEach((n, d) => n > 0 && cells.push({ month: m + 1, day: d + 1, n })))
    return cells.sort((a, b) => b.n - a.n || a.month - b.month || a.day - b.day).slice(0, 3)
  }, [grid])
  const topMonth = grid.months.indexOf(Math.max(...grid.months)) + 1

  const pickedEvents = picked ? events.filter((e) => e.month === picked.month && e.day === picked.day) : []

  return (
    <section className="stats-card card wide date-heatmap">
      <h3 className="section-title flush">Les dates qui reviennent</h3>
      <p className="supporting-text">
        Chaque carré est un jour de l’année. Plus il est foncé, plus il y a de {filter === 'tout' ? 'naissances, mariages et décès' : NOUNS[filter][1]} ce
        jour-là, toutes années confondues. Touchez un carré pour voir qui.
      </p>

      <div className="segmented heatmap-filter" role="radiogroup" aria-label="Événements comptés">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            role="radio"
            aria-checked={filter === f.id}
            className={filter === f.id ? 'on' : ''}
            onClick={() => {
              setFilter(f.id)
              setPicked(null)
            }}
          >
            {filter === f.id && <Icon name="check" size={18} />}
            {f.label}
          </button>
        ))}
      </div>

      {grid.total === 0 ? (
        <p className="supporting-text">Aucune date complète (jour, mois et année) pour l’instant.</p>
      ) : (
        <>
          <div className="heatmap-scroll">
            <div className="heatmap" role="grid" aria-label={`Nombre de ${NOUNS[filter][1]} par jour de l’année`}>
              <div className="heatmap-row" aria-hidden>
                <span className="heatmap-corner" />
                {Array.from({ length: 31 }, (_, d) => (
                  <span key={d} className="heatmap-day">
                    {DAY_LABELS.has(d + 1) ? d + 1 : ''}
                  </span>
                ))}
                <span className="heatmap-total-head">Total</span>
              </div>
              {grid.counts.map((row, m) => (
                <div key={m} className="heatmap-row" role="row">
                  <span className="heatmap-month" role="rowheader" title={MOIS[m]}>
                    {shortMonth(m + 1)}
                  </span>
                  {Array.from({ length: 31 }, (_, d) => {
                    if (d >= DAYS_IN_MONTH[m]) return <span key={d} className="heatmap-none" aria-hidden />
                    const n = row[d]
                    const label = `${dayName(d + 1, m + 1)} : ${n ? count(n, filter) : `aucun${filter === 'naissance' ? 'e' : ''} ${NOUNS[filter][0]}`}`
                    const on = picked?.month === m + 1 && picked.day === d + 1
                    return (
                      <button
                        key={d}
                        role="gridcell"
                        className={`heatmap-cell level-${gridLevel(n, grid.thresholds)}${on ? ' on' : ''}`}
                        aria-label={label}
                        aria-selected={on}
                        title={label}
                        onClick={() => setPicked(on ? null : { month: m + 1, day: d + 1 })}
                      />
                    )
                  })}
                  <span className="heatmap-total" title={`${MOIS[m]} : ${count(grid.months[m], filter)}`}>
                    {grid.months[m]}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="heatmap-legend" aria-hidden>
            <span>Moins</span>
            {[0, 1, 2, 3, 4].map((l) => (
              <span key={l} className={`heatmap-cell level-${l}`} />
            ))}
            <span>Plus</span>
          </div>

          {picked ? (
            <div className="heatmap-detail" aria-live="polite">
              <h4 className="title">
                {dayName(picked.day, picked.month)} : {pickedEvents.length ? count(pickedEvents.length, filter) : 'aucun événement connu'}
              </h4>
              {pickedEvents.length > 0 && (
                <ul className="list">
                  {pickedEvents
                    .sort((a, b) => (a.year ?? 0) - (b.year ?? 0))
                    .map((e, i) => (
                      <li key={i}>
                        <button className="list-item" {...personTarget(e.personIds[0])} onClick={() => navigate(`/arbre/${data.tree.id}/personne/${e.personIds[0]}`)}>
                          <span className="text">
                            <span className="headline">
                              {e.personIds.map((id, n) => (
                                <Fragment key={id}>
                                  {n > 0 && ' et '}
                                  <span {...personTarget(id)}>{fullName(index.byId.get(id))}</span>
                                </Fragment>
                              ))}
                            </span>
                            <span className="supporting">
                              {EVENT_WORD[e.event]}
                              {e.year ? ` en ${e.year}` : ''}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                </ul>
              )}
            </div>
          ) : (
            <ul className="heatmap-summary">
              <li>
                <strong>{count(grid.total, filter)}</strong> avec une date complète.
              </li>
              {top.length > 0 && (
                <li>
                  Jours les plus fréquents : {top.map((t) => `${dayName(t.day, t.month)} (${t.n})`).join(', ')}.
                </li>
              )}
              <li>
                Mois le plus fréquent : {MOIS[topMonth - 1]} ({count(grid.months[topMonth - 1], filter)}).
              </li>
            </ul>
          )}
        </>
      )}
    </section>
  )
}
