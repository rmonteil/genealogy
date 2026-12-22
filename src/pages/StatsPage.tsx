import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import Avatar from '../components/Avatar'
import DateHeatmap from '../components/DateHeatmap'
import Icon from '../components/Icon'
import PersonPicker from '../components/PersonPicker'
import TopAppBar from '../components/TopAppBar'
import { bloodline, restrictTree, SCOPES, type BranchScope } from '../lib/branch'
import { fullName, lifeSpan } from '../lib/family'
import { personTarget } from '../lib/personShortcuts'
import { computeStats, type Count } from '../lib/stats'
import { useTree } from '../lib/TreeContext'
import '../styles/statistiques.css'

const plural = (n: number, word: string) => `${n.toLocaleString('fr-FR')} ${word}${n > 1 ? 's' : ''}`

/** Barres horizontales, une seule série : la valeur est écrite au bout de chaque barre. */
function Bars({ rows, unit = '' }: { rows: Count[]; unit?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.count))
  return (
    <ul className="bars">
      {rows.map((r) => (
        <BarRow key={r.label} row={r} share={r.count / max} unit={unit} />
      ))}
    </ul>
  )
}

/** Une barre ; quand elle regroupe plusieurs façons d'écrire, un appui les montre. */
function BarRow({ row, share, unit }: { row: Count; share: number; unit: string }) {
  const [open, setOpen] = useState(false)
  const bar = (
    <>
      <span className="bar-label">{row.label}</span>
      <span className="bar-track">
        <span className="bar-fill" style={{ width: `${share * 100}%` }} />
      </span>
      <span className="bar-value">
        {row.count}
        {unit}
      </span>
    </>
  )
  if (!row.forms) {
    return (
      <li className="bar-row" title={`${row.label} : ${row.count}${unit}`}>
        {bar}
      </li>
    )
  }
  return (
    <li>
      <button className="bar-row" aria-expanded={open} onClick={() => setOpen(!open)}>
        {bar}
        <Icon name={open ? 'expand-less' : 'expand-more'} size={22} />
      </button>
      {open && (
        <ul className="bar-forms">
          {row.forms.map((f) => (
            <li key={f.label}>
              <span>{f.label}</span>
              <span>{f.count}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

/** Qui est compté : seulement la famille par le sang (`bloodline`), au contraire d'une branche envoyée. */
const BLOOD_HELP: Record<BranchScope, string> = {
  ancetres: 'ses parents, ses grands-parents, et ainsi de suite.',
  famille: 'ses ancêtres et tous leurs descendants (oncles, tantes, cousins, enfants…). Les conjoints ne sont pas comptés.',
  descendants: 'ses enfants, ses petits-enfants, et ainsi de suite. Les conjoints ne sont pas comptés.',
}

const genNames = ['parents', 'grands-parents', 'arrière-grands-parents']

/**
 * Chiffres de l'arbre, ou d'une seule branche (`?p=personne&s=ancetres|famille|descendants`) :
 * prénoms, métiers, lieux, longévité, ancêtres retrouvés.
 */
export default function StatsPage() {
  const { data: tree, index } = useTree()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [picking, setPicking] = useState(false)
  const treeUrl = `/arbre/${tree.tree.id}`
  const branchPerson = index.byId.get(params.get('p') ?? '')
  const branchId = branchPerson?.id
  const scope = (Object.keys(SCOPES) as BranchScope[]).find((s) => s === params.get('s')) ?? 'famille'
  const data = useMemo(
    () => (branchId ? restrictTree(tree, bloodline(index, branchId, scope)) : tree),
    [tree, index, branchId, scope],
  )
  const treeRoot = tree.tree.root_person_id && index.byId.has(tree.tree.root_person_id) ? tree.tree.root_person_id : null
  // les ancêtres retrouvés : ceux de la branche choisie (sans objet pour des descendants)
  const rootId = branchId ? (scope === 'descendants' ? null : branchId) : treeRoot
  const choose = (p: string, s: BranchScope = scope) => setParams({ p, s }, { replace: true })
  const s = useMemo(() => computeStats(data, index, rootId), [data, index, rootId])
  const root = rootId ? index.byId.get(rootId) : undefined

  const section = (title: string, rows: Count[], empty: string, unit = '') => (
    <section className="stats-card card">
      <h2 className="section-title flush">{title}</h2>
      {rows.length ? <Bars rows={rows} unit={unit} /> : <p className="supporting-text">{empty}</p>}
    </section>
  )

  return (
    <>
      <TopAppBar title="Statistiques" backTo={`${treeUrl}/decouvrir`} />
      <main className="page stats-page">
        <section className="stats-scope card" aria-label="Personnes comptées">
          <div className="segmented" role="radiogroup" aria-label="Personnes comptées">
            <button role="radio" aria-checked={!branchPerson} className={branchPerson ? '' : 'on'} onClick={() => setParams({}, { replace: true })}>
              {!branchPerson && <Icon name="check" size={18} />}
              Tout l’arbre
            </button>
            <button
              role="radio"
              aria-checked={Boolean(branchPerson)}
              className={branchPerson ? 'on' : ''}
              onClick={() => !branchPerson && (treeRoot ? choose(treeRoot) : setPicking(true))}
            >
              {branchPerson && <Icon name="check" size={18} />}
              Une branche
            </button>
          </div>
          {branchPerson && (
            <>
              <div className="stats-branch" {...personTarget(branchPerson.id)}>
                <Avatar person={branchPerson} size={56} />
                <span className="text">
                  <span className="headline">{fullName(branchPerson)}</span>
                  {lifeSpan(branchPerson) && <span className="supporting-text">{lifeSpan(branchPerson)}</span>}
                </span>
                <button className="tonal" onClick={() => setPicking(true)}>
                  <Icon name="swap" />
                  Changer de personne
                </button>
              </div>
              <div className="chip-row" role="radiogroup" aria-label="Partie de la famille">
                {(Object.keys(SCOPES) as BranchScope[]).map((s) => (
                  <button key={s} role="radio" aria-checked={scope === s} className={scope === s ? 'chip on' : 'chip'} onClick={() => choose(branchPerson.id, s)}>
                    {scope === s && <Icon name="check" size={18} />}
                    {SCOPES[s].label}
                  </button>
                ))}
              </div>
              <p className="supporting-text" aria-live="polite">
                {plural(s.persons, 'personne')}{'\u00a0'}: {fullName(branchPerson)}, {BLOOD_HELP[scope]}
              </p>
            </>
          )}
        </section>
        <div className="stats-tiles">
          <div className="stat-tile">
            <span className="stat-number">{s.persons.toLocaleString('fr-FR')}</span>
            <span className="stat-label">personnes ({plural(s.men, 'homme')}, {plural(s.women, 'femme')})</span>
          </div>
          {s.oldestBirth && (
            <button className="stat-tile" {...personTarget(s.oldestBirth.person.id)} onClick={() => navigate(`${treeUrl}/personne/${s.oldestBirth!.person.id}`)}>
              <span className="stat-number">{s.oldestBirth.year}</span>
              <span className="stat-label">naissance la plus ancienne{'\u00a0'}: {fullName(s.oldestBirth.person)}</span>
            </button>
          )}
          <div className="stat-tile">
            <span className="stat-number">{s.places.toLocaleString('fr-FR')}</span>
            <span className="stat-label">communes différentes</span>
          </div>
          <div className="stat-tile">
            <span className="stat-number">{s.documents.toLocaleString('fr-FR')}</span>
            <span className="stat-label">documents et photos</span>
          </div>
        </div>

        <div className="stats-grid">
          {root && (
            <section className="stats-card card wide">
              <h2 className="section-title flush">Ancêtres retrouvés de {fullName(root)}</h2>
              {s.generations.length ? (
                <ul className="bars generations">
                  {s.generations.map((g) => {
                    const pct = Math.round((g.found / g.possible) * 100)
                    return (
                      <li key={g.generation} className="bar-row" title={`${g.found} sur ${g.possible}`}>
                        <span className="bar-label">{genNames[g.generation - 1] ?? `${g.generation}e génération`}</span>
                        <span className="bar-track">
                          <span className="bar-fill" style={{ width: `${Math.max(pct, 1)}%` }} />
                        </span>
                        <span className="bar-value">
                          {g.found} sur {g.possible.toLocaleString('fr-FR')}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="supporting-text">Aucun parent n’est encore renseigné.</p>
              )}
              <p className="supporting-text">Chaque génération double le nombre d’ancêtres possibles : 2 parents, 4 grands-parents, 8 arrière-grands-parents…</p>
            </section>
          )}
          <DateHeatmap key={`${branchId}-${scope}`} data={data} />
          {section('Prénoms masculins les plus portés', s.firstNamesM, 'Aucun prénom masculin.')}
          {section('Prénoms féminins les plus portés', s.firstNamesF, 'Aucun prénom féminin.')}
          <section className="stats-card card">
            <h2 className="section-title flush">Métiers les plus fréquents</h2>
            {s.occupations.length ? (
              <>
                <Bars key={`${branchId}-${scope}`} rows={s.occupations} />
                <p className="supporting-text">
                  Touchez un métier pour voir comment il est écrit sur les fiches. Une personne qui en a exercé plusieurs compte dans chacun.
                </p>
              </>
            ) : (
              <p className="supporting-text">Aucun métier renseigné.</p>
            )}
          </section>
          {section('Lieux de naissance', s.birthPlaces, 'Aucun lieu de naissance renseigné.')}
          <section className="stats-card card">
            <h2 className="section-title flush">Longévité : âge moyen au décès</h2>
            {s.longevity.length ? (
              <Bars rows={s.longevity.map((l) => ({ label: `Nés ${l.period.startsWith('A') ? l.period.toLowerCase() : `en ${l.period}`}`, count: l.average }))} unit=" ans" />
            ) : (
              <p className="supporting-text">Il faut les années de naissance et de décès pour calculer la longévité.</p>
            )}
          </section>
          {s.longestLives.length > 0 && (
            <section className="stats-card card">
              <h2 className="section-title flush">Les plus longues vies</h2>
              <ul className="list">
                {s.longestLives.map(({ person, age }) => (
                  <li key={person.id}>
                    <button className="list-item" {...personTarget(person.id)} onClick={() => navigate(`${treeUrl}/personne/${person.id}`)}>
                      <Avatar person={person} size={48} />
                      <span className="text">
                        <span className="headline">{fullName(person)}</span>
                        <span className="supporting">{age} ans</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </main>
      {picking && (
        <PersonPicker
          title="Statistiques de quelle branche ?"
          currentId={branchId}
          onClose={() => setPicking(false)}
          onPick={(id) => {
            choose(id)
            setPicking(false)
          }}
        />
      )}
    </>
  )
}
