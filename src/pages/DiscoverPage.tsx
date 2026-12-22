import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import Avatar from '../components/Avatar'
import Icon from '../components/Icon'
import TopAppBar from '../components/TopAppBar'
import { upcomingAnniversaries, type Anniversary } from '../lib/anniversaries'
import { isSite } from '../lib/api'
import { MOIS } from '../lib/dates'
import { fullName } from '../lib/family'
import { personTarget } from '../lib/personShortcuts'
import { useTree } from '../lib/TreeContext'
import type { Person, UnionKind } from '../lib/types'

const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']
const unionNames: Record<UnionKind, string> = { mariage: 'Mariage', pacs: 'PACS', union: 'Union', autre: 'Union' }
const noces: Record<number, string> = { 10: 'noces d’étain', 25: 'noces d’argent', 50: 'noces d’or', 60: 'noces de diamant', 70: 'noces de platine' }

const isAlive = (p: Person) => !p.is_deceased && !p.death_date.trim()

function dayLabel(today: Date, daysAway: number): string {
  if (daysAway === 0) return 'Aujourd’hui'
  if (daysAway === 1) return 'Demain'
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + daysAway)
  return `${JOURS[d.getDay()]} ${d.getDate() === 1 ? '1er' : d.getDate()} ${MOIS[d.getMonth()]}`
}

/** Écran « Découvrir » : ce qui se passe aujourd'hui dans la famille, et des outils pour explorer l'arbre. */
export default function DiscoverPage() {
  const { data, index } = useTree()
  const navigate = useNavigate()
  const today = useMemo(() => new Date(), [])
  const all = useMemo(() => upcomingAnniversaries(data, today, 7), [data, today])
  const todays = all.filter((a) => a.daysAway === 0)
  const soon = all.filter((a) => a.daysAway > 0)
  const open = (id: string) => navigate(`/arbre/${data.tree.id}/personne/${id}`)
  const todayText = `${JOURS[today.getDay()]} ${today.getDate() === 1 ? '1er' : today.getDate()} ${MOIS[today.getMonth()]}`

  const describe = (a: Anniversary, future: boolean): { title: string; detail: string } => {
    const [p, q] = a.personIds.map((id) => index.byId.get(id)!)
    const ago = a.years ? `${future ? 'il y aura' : 'il y a'} ${a.years} an${a.years > 1 ? 's' : ''}` : ''
    const when = a.year ? `en ${a.year}` : ''
    if (a.kind === 'naissance' && isAlive(p) && a.years) {
      return {
        title: `${fullName(p)} ${future ? 'aura' : 'fête ses'} ${a.years} an${a.years > 1 ? 's' : ''}`,
        detail: `${p.sex === 'F' ? 'Née' : 'Né'} ${when}${p.birth_place ? ` à ${p.birth_place}` : ''}`,
      }
    }
    if (a.kind === 'naissance') {
      return { title: `Naissance de ${fullName(p)}`, detail: [ago, when, p.birth_place && `à ${p.birth_place}`].filter(Boolean).join(', ') }
    }
    if (a.kind === 'deces') {
      return { title: `Décès de ${fullName(p)}`, detail: [ago, when, p.death_place && `à ${p.death_place}`].filter(Boolean).join(', ') }
    }
    const label = a.years && noces[a.years] && a.unionKind === 'mariage' ? ` : ${noces[a.years]}` : ''
    return { title: `${unionNames[a.unionKind ?? 'union']} de ${fullName(p)} et ${fullName(q)}${label}`, detail: [ago, when].filter(Boolean).join(', ') }
  }

  const item = (a: Anniversary) => {
    const { title, detail } = describe(a, a.daysAway > 0)
    const p = index.byId.get(a.personIds[0])!
    return (
      <li key={a.key}>
        <button className="list-item" {...personTarget(p.id)} onClick={() => open(p.id)}>
          <span className="anniversary-avatars">
            {a.personIds.map((id) => <span key={id} {...personTarget(id)}><Avatar person={index.byId.get(id)!} size={48} /></span>)}
          </span>
          <span className="text">
            <span className="headline">{title}</span>
            {a.daysAway > 0 && <span className="supporting anniversary-day">{dayLabel(today, a.daysAway)}</span>}
            {detail && <span className="supporting">{detail.charAt(0).toUpperCase() + detail.slice(1)}</span>}
          </span>
        </button>
      </li>
    )
  }

  return (
    <>
      <TopAppBar title="Découvrir" />
      <main className="page narrow discover-page">
        <ul className="discover-tools">
          <li>
            <button className="list-item" onClick={() => navigate(`/arbre/${data.tree.id}/parente`)}>
              <span className="list-icon"><Icon name="kinship" /></span>
              <span className="text">
                <span className="headline">Lien de parenté</span>
                <span className="supporting">Quel est notre lien ? Cousin, grand-oncle…</span>
              </span>
            </button>
          </li>
          <li>
            <button className="list-item" onClick={() => navigate(`/arbre/${data.tree.id}/rapports`)}>
              <span className="list-icon"><Icon name="book" /></span>
              <span className="text">
                <span className="headline">Livre de famille et fiches à imprimer</span>
                <span className="supporting">Le récit de chaque génération, une fiche par personne, la liste des éclairs</span>
              </span>
            </button>
          </li>
          <li>
            <button className="list-item" onClick={() => navigate(`/arbre/${data.tree.id}/statistiques`)}>
              <span className="list-icon"><Icon name="chart" /></span>
              <span className="text">
                <span className="headline">Statistiques</span>
                <span className="supporting">Prénoms, métiers, longévité, dates qui reviennent</span>
              </span>
            </button>
          </li>
          <li>
            <button className="list-item" onClick={() => navigate(`/arbre/${data.tree.id}/connues`)}>
              <span className="list-icon"><Icon name="star" /></span>
              <span className="text">
                <span className="headline">Personnes connues</span>
                <span className="supporting">Les membres de la famille qui ont une page Wikipédia</span>
              </span>
            </button>
          </li>
          {!isSite && <li>
            <button className="list-item" onClick={() => navigate(`/arbre/${data.tree.id}/impression`)}>
              <span className="list-icon"><Icon name="print" /></span>
              <span className="text">
                <span className="headline">Imprimer l’arbre</span>
                <span className="supporting">Tout l’arbre ou une branche, sur des feuilles A4 à assembler ou en affiche</span>
              </span>
            </button>
          </li>}
        </ul>

        <h2 className="section-title">
          <Icon name="cake" /> Aujourd’hui, {todayText}
        </h2>
        {todays.length ? (
          <ul className="list">{todays.map(item)}</ul>
        ) : (
          <p className="supporting-text padded">Aucun anniversaire de naissance, de mariage ou de décès aujourd’hui.</p>
        )}

        <h2 className="section-title">Dans les jours qui viennent</h2>
        {soon.length ? (
          <ul className="list">{soon.map(item)}</ul>
        ) : (
          <p className="supporting-text padded">Rien de prévu cette semaine.</p>
        )}
        <p className="supporting-text padded hint">
          Seules les dates complètes (jour, mois et année) sont prises en compte, par exemple « 12/03/1921 » ou « 3 mars 1921 ».
        </p>
      </main>
    </>
  )
}
