import { useState } from 'react'
import { mergeDocuments, previewMergeDocuments, type DuplicateDocument } from '../lib/api'
import { useTree } from '../lib/TreeContext'
import { useChangePreview } from './ChangePreview'
import Icon from './Icon'

/** Titres montrés d'emblée ; les autres après un appui. */
const SHOWN = 5

/** Documents présents plusieurs fois dans l'arbre, à réunir d'un seul geste (aperçu, puis historique). */
export default function DuplicateDocuments({ groups }: { groups: DuplicateDocument[] }) {
  const { data } = useTree()
  const { confirmChange } = useChangePreview()
  const [all, setAll] = useState(false)
  const extra = groups.reduce((n, g) => n + g.extra.length, 0)
  if (!extra) return null
  const shown = all || groups.length <= SHOWN + 1 ? groups : groups.slice(0, SHOWN)

  const merge = () =>
    confirmChange({
      title: 'Réunir les documents en double',
      intro: `${extra === 1 ? 'La copie de trop disparaît' : `Les ${extra} copies de trop disparaissent`} ; un exemplaire de chaque document reste, avec toutes les personnes, les sources et les lectures rattachées aux copies. Vous pourrez annuler depuis l’historique.`,
      confirmLabel: 'Réunir',
      doneText: 'Chaque document n’est plus là qu’une fois.',
      preview: () => previewMergeDocuments(data.tree.id),
      apply: () => mergeDocuments(data.tree.id),
    })

  return (
    <section className="check-item duplicate-documents">
      <div className="check-head">
        <span className="check-icon">
          <Icon name="description" />
        </span>
        <div className="text">
          <h2 className="headline">{groups.length === 1 ? 'Un document est en double' : `${groups.length} documents sont en double`}</h2>
          <span className="supporting">C’est exactement la même image ou le même fichier, avec le même titre.</span>
        </div>
      </div>
      <ul>
        {shown.map((g) => (
          <li key={g.keep}>
            {g.title || 'Sans titre'} ({g.extra.length + 1} fois)
          </li>
        ))}
      </ul>
      <div className="check-actions">
        <button className="tonal" onClick={merge}>
          <Icon name="merge" />
          {groups.length === 1 ? 'Réunir ce document' : 'Réunir ces documents'}
        </button>
        {shown.length < groups.length && (
          <button className="text" onClick={() => setAll(true)}>
            Voir les {groups.length - shown.length} autres
          </button>
        )}
      </div>
    </section>
  )
}
