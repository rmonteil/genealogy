import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import Avatar from '../components/Avatar'
import Icon from '../components/Icon'
import type { IconName } from '../components/icons'
import TopAppBar from '../components/TopAppBar'
import { useUi } from '../components/ui'
import { openDocument } from '../lib/api'
import { formatDate } from '../lib/dates'
import { fullName, lifeSpan } from '../lib/family'
import { historyNote, lifeTimeline, type TimelineItem, type TimelineKind } from '../lib/timeline'
import { personTarget } from '../lib/personShortcuts'
import { useTree } from '../lib/TreeContext'
import '../styles/frise.css'

const icons: Record<TimelineKind, IconName> = {
  naissance: 'baby',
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
  const [history, setHistory] = useState(() => localStorage.getItem('frise.histoire') !== 'non')
  const person = personId ? index.byId.get(personId) : undefined
  const docs = person ? documentsOf(person.id) : []
  const items = useMemo(() => (person ? lifeTimeline(index, person.id, docs, { history }) : []), [index, person, docs, history])
  const note = person && history ? historyNote(index, person.id, items) : ''
  const treeUrl = `/arbre/${data.tree.id}`

  if (!person) {
    return (
      <>
        <TopAppBar title="Frise introuvable" backTo={treeUrl} />
        <main className="page"><p className="supporting-text padded">Cette personne n’existe pas ou a été supprimée.</p></main>
      </>
    )
  }

  const toggle = () => {
    localStorage.setItem('frise.histoire', history ? 'non' : 'oui')
    setHistory(!history)
  }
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
      <TopAppBar title="Frise de sa vie" backTo={`${treeUrl}/personne/${person.id}`} />
      <main className="page narrow timeline-page">
        <header className="timeline-head" {...personTarget(person.id)}>
          <Avatar person={person} size={72} />
          <div className="timeline-head-text">
            <h2 className="headline">{fullName(person)}</h2>
            {lifeSpan(person) && <p className="supporting-text big">{lifeSpan(person)}</p>}
          </div>
          <button className={history ? 'chip on' : 'chip'} onClick={toggle} aria-pressed={history}>
            {history && <Icon name="check" size={18} />}
            Événements historiques
          </button>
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
            {items.map((it) => {
              const clickable = !!(it.otherId || it.documentId)
              const body = (
                <>
                  <span className="timeline-icon"><Icon name={icons[it.kind]} size={20} /></span>
                  <span className="timeline-text">
                    <span className="timeline-title">{it.title}</span>
                    {it.country && <span className="timeline-date">{it.country}</span>}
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
