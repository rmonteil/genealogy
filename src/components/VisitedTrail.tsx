import { fullName } from '../lib/family'
import type { useTrail } from '../lib/navigation'
import { personTarget } from '../lib/personShortcuts'
import { useTree } from '../lib/TreeContext'
import Icon from './Icon'

/** personnes proposées après « Revenir à… » */
const OLDER = 4

/** Au-dessus du dessin : revenir à la personne d'avant, ou à une autre vue juste avant, ou à la personne principale. */
export default function VisitedTrail({ focusId, trail, onHome }: { focusId: string; trail: ReturnType<typeof useTrail>; onHome: (id: string) => void }) {
  const { data, index } = useTree()
  const rootId = data.tree.root_person_id
  const [last, ...older] = trail.steps
  const root = rootId && rootId !== focusId && !trail.steps.slice(0, OLDER + 1).some((s) => s.id === rootId) ? index.byId.get(rootId) : undefined
  if (!last && !root) return null
  return (
    <nav className="visited-trail" aria-label="Personnes vues avant">
      {last && (
        <button className="tonal" {...personTarget(last.id)} onClick={() => trail.goBack(last.back)}>
          <Icon name="back" />
          <span>Revenir à {fullName(index.byId.get(last.id))}</span>
        </button>
      )}
      {older.slice(0, OLDER).map((s) => (
        <button key={s.id} className="chip" {...personTarget(s.id)} onClick={() => trail.goBack(s.back)} title={`Revenir à ${fullName(index.byId.get(s.id))}`}>
          {fullName(index.byId.get(s.id))}
        </button>
      ))}
      {root && (
        <button className={last ? 'chip' : 'tonal'} {...personTarget(root.id)} onClick={() => onHome(root.id)} title="Personne principale de l’arbre">
          <Icon name="home" size={last ? 18 : undefined} />
          <span>{last ? fullName(root) : `Revenir à ${fullName(root)}`}</span>
        </button>
      )}
    </nav>
  )
}
