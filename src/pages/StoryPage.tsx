import { useMemo } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import Avatar from '../components/Avatar'
import Icon from '../components/Icon'
import TopAppBar from '../components/TopAppBar'
import { useUi } from '../components/ui'
import { fullName, lifeSpan } from '../lib/family'
import { lifeStory } from '../lib/story'
import { useTree } from '../lib/TreeContext'
import '../styles/histoire.css'

/** Récit de la vie d'une personne, écrit à partir des données de l'arbre. */
export default function StoryPage() {
  const { personId } = useParams()
  const { data, index, documentsOf } = useTree()
  const { snackbar } = useUi()
  const navigate = useNavigate()
  const treeUrl = `/arbre/${data.tree.id}`
  const person = personId ? index.byId.get(personId) : undefined
  const docs = person ? documentsOf(person.id) : []
  const sections = useMemo(() => (person ? lifeStory(index, person.id, docs) : []), [index, person, docs])

  if (!person) {
    return (
      <>
        <TopAppBar title="Histoire introuvable" onBack={() => navigate(treeUrl)} />
        <main className="page"><p className="supporting-text padded">Cette personne n’existe pas ou a été supprimée.</p></main>
      </>
    )
  }

  async function copy() {
    const text = [fullName(person!), lifeSpan(person!), '', ...sections.flatMap((s) => [s.title, ...s.paragraphs, ''])].join('\n')
    try {
      await navigator.clipboard.writeText(text)
      snackbar('Le texte est copié. Vous pouvez le coller dans un courriel ou un document.')
    } catch {
      snackbar('Impossible de copier le texte.')
    }
  }

  return (
    <>
      <TopAppBar
        title={`Histoire de ${fullName(person)}`}
        onBack={() => navigate(`${treeUrl}/personne/${person.id}`)}
        actions={
          <button className="tonal" onClick={copy} title="Pour le coller dans un courrier ou un document">
            <Icon name="copy" />
            <span className="wide-label">Copier le texte</span>
          </button>
        }
      />
      <main className="page narrow story-page">
        <header className="timeline-head">
          <Avatar person={person} size={72} />
          <div className="timeline-head-text">
            <h2 className="headline">{fullName(person)}</h2>
            {lifeSpan(person) && <p className="supporting-text big">{lifeSpan(person)}</p>}
          </div>
        </header>
        <article className="story">
          {sections.map((s) => (
            <section key={s.title}>
              <h3 className="section-title flush">{s.title}</h3>
              {s.paragraphs.map((t, i) => (
                <p key={i}>{t}</p>
              ))}
            </section>
          ))}
        </article>
        <div className="banner story-note">
          <Icon name="info" />
          <p>
            Ce récit est écrit automatiquement, sur cet ordinateur, à partir des informations de l’arbre. Pour l’enrichir,
            complétez la fiche : dates, lieux, métiers, mariages, documents ou « Son histoire ».
          </p>
        </div>
      </main>
    </>
  )
}
