import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import Avatar from '../components/Avatar'
import DateHeatmap from '../components/DateHeatmap'
import TopAppBar from '../components/TopAppBar'
import { fullName } from '../lib/family'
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
        <li key={r.label} className="bar-row" title={`${r.label} : ${r.count}${unit}`}>
          <span className="bar-label">{r.label}</span>
          <span className="bar-track">
            <span className="bar-fill" style={{ width: `${(r.count / max) * 100}%` }} />
          </span>
          <span className="bar-value">
            {r.count}
            {unit}
          </span>
        </li>
      ))}
    </ul>
  )
}

const genNames = ['parents', 'grands-parents', 'arrière-grands-parents']

/** Chiffres de l'arbre : prénoms, métiers, lieux, longévité, ancêtres retrouvés. */
export default function StatsPage() {
  const { data, index } = useTree()
  const navigate = useNavigate()
  const treeUrl = `/arbre/${data.tree.id}`
  const rootId = data.tree.root_person_id && index.byId.has(data.tree.root_person_id) ? data.tree.root_person_id : null
  const s = useMemo(() => computeStats(data, index, rootId), [data, index, rootId])
  const root = rootId ? index.byId.get(rootId) : undefined

  const section = (title: string, rows: Count[], empty: string, unit = '') => (
    <section className="stats-card card">
      <h3 className="section-title flush">{title}</h3>
      {rows.length ? <Bars rows={rows} unit={unit} /> : <p className="supporting-text">{empty}</p>}
    </section>
  )

  return (
    <>
      <TopAppBar title="Statistiques" onBack={() => navigate(`${treeUrl}/decouvrir`)} />
      <main className="page stats-page">
        <div className="stats-tiles">
          <div className="stat-tile">
            <span className="stat-number">{s.persons.toLocaleString('fr-FR')}</span>
            <span className="stat-label">personnes ({plural(s.men, 'homme')}, {plural(s.women, 'femme')})</span>
          </div>
          {s.oldestBirth && (
            <button className="stat-tile" onClick={() => navigate(`${treeUrl}/personne/${s.oldestBirth!.person.id}`)}>
              <span className="stat-number">{s.oldestBirth.year}</span>
              <span className="stat-label">naissance la plus ancienne : {fullName(s.oldestBirth.person)}</span>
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
              <h3 className="section-title flush">Ancêtres retrouvés de {fullName(root)}</h3>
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
          <DateHeatmap />
          {section('Prénoms masculins les plus portés', s.firstNamesM, 'Aucun prénom masculin.')}
          {section('Prénoms féminins les plus portés', s.firstNamesF, 'Aucun prénom féminin.')}
          {section('Métiers les plus fréquents', s.occupations, 'Aucun métier renseigné.')}
          {section('Lieux de naissance', s.birthPlaces, 'Aucun lieu de naissance renseigné.')}
          <section className="stats-card card">
            <h3 className="section-title flush">Longévité : âge moyen au décès</h3>
            {s.longevity.length ? (
              <Bars rows={s.longevity.map((l) => ({ label: `Nés ${l.period.startsWith('A') ? l.period.toLowerCase() : `en ${l.period}`}`, count: l.average }))} unit=" ans" />
            ) : (
              <p className="supporting-text">Il faut les années de naissance et de décès pour calculer la longévité.</p>
            )}
          </section>
          {s.longestLives.length > 0 && (
            <section className="stats-card card">
              <h3 className="section-title flush">Les plus longues vies</h3>
              <ul className="list">
                {s.longestLives.map(({ person, age }) => (
                  <li key={person.id}>
                    <button className="list-item" onClick={() => navigate(`${treeUrl}/personne/${person.id}`)}>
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
    </>
  )
}
