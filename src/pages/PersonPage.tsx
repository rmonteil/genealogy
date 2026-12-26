import { useParams } from 'react-router-dom'
import EmptyState from '../components/EmptyState'
import PersonDetails, { PersonBarActions } from '../components/PersonDetails'
import TopAppBar from '../components/TopAppBar'
import { fullName } from '../lib/family'
import { useTree } from '../lib/TreeContext'

/** Fiche d'une personne sur son propre écran. À côté d'un dessin : src/components/PersonSheet.tsx. */
export default function PersonPage() {
  const { personId } = useParams()
  const { data, index } = useTree()
  const person = personId ? index.byId.get(personId) : undefined
  const treeUrl = `/arbre/${data.tree.id}`

  if (!person) {
    return (
      <>
        <TopAppBar title="Fiche introuvable" backTo={treeUrl} />
        <main className="page">
          <EmptyState icon="person" title="Cette personne n’existe pas ou a été supprimée" />
        </main>
      </>
    )
  }
  return (
    <>
      <TopAppBar title="Fiche" scrolledTitle={fullName(person)} backTo={`${treeUrl}?p=${person.id}`} actions={<PersonBarActions person={person} />} />
      <main className="page person-page">
        <PersonDetails person={person} />
      </main>
    </>
  )
}
