import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import Avatar from '../components/Avatar'
import BarPanel from '../components/BarPanel'
import { Segmented } from '../components/Choices'
import Icon from '../components/Icon'
import type { IconName } from '../components/icons'
import TopAppBar from '../components/TopAppBar'
import { useUi } from '../components/ui'
import { openDocument } from '../lib/api'
import { formatDate } from '../lib/dates'
import { fullName, lifeSpan } from '../lib/family'
import { chosenItems, historyNote, lifeTimeline, originLabel, originsOf, type TimelineItem, type TimelineKind } from '../lib/timeline'
import type { Origin } from '../lib/history'
import { personTarget } from '../lib/personShortcuts'
import { useTree } from '../lib/TreeContext'
import '../styles/frise.css'

const icons: Record<TimelineKind, IconName> = {
  naissance: 'baby',
  residence: 'home',
  union: 'favorite',
  enfant: 'baby',
  deces: 'deceased',
  famille: 'group',
  document: 'description',
  histoire: 'public',
}

/** Frise de la vie d'une personne, avec les grands événements historiques en regard. */
export default function TimelinePage() {
  const { personId } = useParams()
  const { data, index, documentsOf } = useTree()
  const { snackbar } = useUi()
  const navigate = useNavigate()
  const [on, setOn] = useState(() => localStorage.getItem('frise.histoire') !== 'non')
  const [all, setAll] = useState(() => localStorage.getItem('frise.tous') === 'oui')
  const [hidden, setHidden] = useState<ReadonlySet<Origin>>(() => new Set((localStorage.getItem('frise.masques') ?? '').split(',').filter(Boolean) as Origin[]))
  const person = personId ? index.byId.get(personId) : undefined
  const docs = person ? documentsOf(person.id) : []
  const items = useMemo(() => (person ? lifeTimeline(index, person.id, docs) : []), [index, person, docs])
  const shown = useMemo(() => chosenItems(items, { on, all, hidden }), [items, on, all, hidden])
  const origins = useMemo(() => originsOf(items), [items])
  const note = person && on ? historyNote(index, person.id, items) : ''
  const treeUrl = `/arbre/${data.tree.id}`

  if (!person) {
    return (
      <>
        <TopAppBar title="Frise introuvable" backTo={treeUrl} />
        <main className="page"><p className="supporting-text padded">Cette personne n’existe pas ou a été supprimée.</p></main>
      </>
    )
  }

  const showHistory = (yes: boolean) => {
    localStorage.setItem('frise.histoire', yes ? 'oui' : 'non')
    setOn(yes)
  }
  const showAll = (yes: boolean) => {
    localStorage.setItem('frise.tous', yes ? 'oui' : 'non')
    setAll(yes)
  }
  const showOrigin = (o: Origin, yes: boolean) => {
    const next = new Set(hidden)
    if (yes) next.delete(o)
    else next.add(o)
    localStorage.setItem('frise.masques', [...next].join(','))
    setHidden(next)
  }
  const activeOptions = on ? ['événements historiques', ...(all ? ['tous les événements'] : [])] : []
  const open = (it: TimelineItem) => {
    if (it.otherId) navigate(`${treeUrl}/personne/${it.otherId}`)
    else if (it.documentId) {
      const doc = data.documents.find((d) => d.id === it.documentId)
      if (doc) openDocument(doc).catch((e: Error) => snackbar(e.message))
    }
  }
  const ageText = (it: TimelineItem) => {
    if (it.age === null || it.kind === 'naissance') return ''
    return it.age === 0 ? 'moins d’un an' : `${it.age} an${it.age > 1 ? 's' : ''}`
  }

  return (
    <>
      <TopAppBar title="Frise de sa vie" backTo={`${treeUrl}/personne/${person.id}`}
        actions={
          <BarPanel label="Affichage" icon="tune" active={activeOptions}>
            <label className="switch-row">
              <span>Événements historiques</span>
              <input type="checkbox" role="switch" className="switch" checked={on} onChange={(e) => showHistory(e.target.checked)} />
            </label>
            {on && origins.length > 0 && (
              <>
                <Segmented
                  label="Combien d’événements"
                  value={all ? 'tous' : 'principaux'}
                  onChange={(v) => showAll(v === 'tous')}
                  options={[{ value: 'principaux', label: 'Les principaux' }, { value: 'tous', label: 'Tous' }]}
                />
                <p className="pane-label">D’où viennent-ils ?</p>
                {origins.map((o) => (
                  <label key={o} className="switch-row">
                    <span>{originLabel(o)}</span>
                    <input type="checkbox" role="switch" className="switch" checked={!hidden.has(o)} onChange={(e) => showOrigin(o, e.target.checked)} />
                  </label>
                ))}
                <p className="supporting-text">Les pays sont ceux des lieux écrits sur sa fiche et celles de ses proches.</p>
              </>
            )}
          </BarPanel>
        }
      />
      <main className="page narrow timeline-page">
        <header className="timeline-head" {...personTarget(person.id)}>
          <Avatar person={person} size={72} />
          <div className="timeline-head-text">
            <h2 className="headline">{fullName(person)}</h2>
            {lifeSpan(person) && <p className="supporting-text big">{lifeSpan(person)}</p>}
          </div>
        </header>
        {note && (
          <p className="supporting-text timeline-note">
            <Icon name="public" size={20} />
            <span>{note}</span>
          </p>
        )}

        {items.filter((i) => i.kind !== 'histoire').length === 0 ? (
          <div className="empty-state">
            <Icon name="timeline" size={48} />
            <h2>Pas encore de dates</h2>
            <p>Ajoutez une date de naissance, de mariage ou de décès sur la fiche pour voir apparaître la frise.</p>
          </div>
        ) : (
          <ol className="timeline">
            {shown.map((it) => {
              const clickable = !!(it.otherId || it.documentId)
              const body = (
                <>
                  <span className="timeline-icon"><Icon name={icons[it.kind]} size={20} /></span>
                  <span className="timeline-text">
                    <span className="timeline-title">{it.title}</span>
                    {it.originText && <span className="timeline-origin">{it.originText}</span>}
                    {it.date && formatDate(it.date) !== String(it.year) && <span className="timeline-date">{formatDate(it.date)}</span>}
                    {it.detail && <span className="timeline-detail">{it.detail}</span>}
                  </span>
                </>
              )
              return (
                <li key={it.key} className={`timeline-item kind-${it.kind}`}>
                  <span className="timeline-year">
                    {it.year}
                    {it.end && it.end !== it.year && <small>– {it.end}</small>}
                    {ageText(it) && <small className="timeline-age">{ageText(it)}</small>}
                  </span>
                  {clickable ? (
                    <button className="timeline-card" {...(it.otherId && personTarget(it.otherId))} onClick={() => open(it)}>{body}</button>
                  ) : (
                    <div className="timeline-card">{body}</div>
                  )}
                </li>
              )
            })}
          </ol>
        )}
      </main>
    </>
  )
}
