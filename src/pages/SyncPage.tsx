import SyncSection from '../components/SyncSection'
import TopAppBar from '../components/TopAppBar'
import { useTree } from '../lib/TreeContext'

/** Écran « Synchronisation » : le même arbre sur plusieurs ordinateurs. */
export default function SyncPage() {
  const { data } = useTree()
  return (
    <>
      <TopAppBar title="Synchronisation" backTo={`/arbre/${data.tree.id}/reglages`} />
      <main className="page narrow">
        <SyncSection />
      </main>
    </>
  )
}
