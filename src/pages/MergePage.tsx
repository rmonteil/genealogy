import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import Avatar from '../components/Avatar'
import { useChangePreview } from '../components/ChangePreview'
import EmptyState from '../components/EmptyState'
import Icon from '../components/Icon'
import TopAppBar from '../components/TopAppBar'
import { mergePersons, previewMergePersons } from '../lib/api'
import { fullName, lifeSpan, partners } from '../lib/family'
import { joinTexts } from '../lib/joinTexts'
import { personTarget } from '../lib/personShortcuts'
import { useTree } from '../lib/TreeContext'
import type { Person } from '../lib/types'

type Field = keyof Pick<
  Person,
  'first_names' | 'last_name' | 'birth_name' | 'sex' | 'birth_date' | 'birth_place' | 'death_date' | 'death_place' | 'is_deceased' | 'occupation' | 'wikipedia_url' | 'notes'
>

const FIELDS: Array<[Field, string]> = [
  ['first_names', 'Prénoms'],
  ['last_name', 'Nom'],
  ['birth_name', 'Nom de naissance'],
  ['sex', 'Sexe'],
  ['birth_date', 'Naissance'],
  ['birth_place', 'Lieu de naissance'],
  ['death_date', 'Décès'],
  ['death_place', 'Lieu de décès'],
  ['is_deceased', 'Décédé(e)'],
  ['occupation', 'Métier'],
  ['wikipedia_url', 'Page Wikipédia'],
  ['notes', 'Notes'],
]

const SEX: Record<string, string> = { F: 'Femme', M: 'Homme', U: 'Inconnu' }

const show = (f: Field, v: Person[Field]) => {
  if (f === 'sex') return SEX[String(v)] ?? ''
  if (f === 'is_deceased') return v ? 'Oui' : 'Non'
  return String(v ?? '')
}

const empty = (f: Field, v: Person[Field]) => (f === 'sex' ? v === 'U' : f === 'is_deceased' ? !v : !String(v ?? '').trim())

/** Valeur gardée pour un champ : celle de la fiche gardée, de l'autre, ou les deux notes mises bout à bout. */
type Choice = 'keep' | 'other' | 'both'

/** Écran « Fusionner deux fiches » : comparer côte à côte, choisir chaque valeur, voir l'aperçu, valider. */
export default function MergePage() {
  const { data, index, documentsOf } = useTree()
  const { confirmChange } = useChangePreview()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const treeUrl = `/arbre/${data.tree.id}`
  const keep = index.byId.get(params.get('a') ?? '')
  const other = index.byId.get(params.get('b') ?? '')
  const [choices, setChoices] = useState<Partial<Record<Field, Choice>>>({})

  const rows = useMemo(() => {
    if (!keep || !other) return []
    return FIELDS.map(([f, label]) => {
      const a = keep[f]
      const b = other[f]
      const same = show(f, a) === show(f, b) || empty(f, b)
      const auto: Choice = same ? 'keep' : empty(f, a) ? 'other' : f === 'notes' ? 'both' : 'keep'
      return { f, label, a, b, same, conflict: !same && !empty(f, a), choice: choices[f] ?? auto }
    }).filter((r) => !(empty(r.f, r.a) && empty(r.f, r.b)))
  }, [keep, other, choices])

  if (!keep || !other || keep.id === other.id) {
    return (
      <>
        <TopAppBar title="Fusionner deux fiches" backTo={`${treeUrl}/verifier?vue=doublons`} />
        <main className="page">
          <EmptyState icon="merge" title="Une des deux fiches n’existe plus">
            <p>Elle a peut-être déjà été fusionnée ou supprimée.</p>
            <button className="tonal" onClick={() => navigate(`${treeUrl}/verifier?vue=doublons`, { replace: true })}>Voir les doublons possibles</button>
          </EmptyState>
        </main>
      </>
    )
  }

  const values: Record<string, string | boolean> = {}
  for (const r of rows) {
    if (r.choice === 'other') values[r.f] = r.b
    if (r.choice === 'both') values[r.f] = joinTexts(String(r.a), String(r.b))
  }
  const conflicts = rows.filter((r) => r.conflict).length

  const counts = (p: Person) => {
    const parents = index.parentsOf.get(p.id)?.length ?? 0
    const kids = index.childrenOf.get(p.id)?.length ?? 0
    const mates = partners(index, p.id).length
    const docs = documentsOf(p.id).length
    const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`
    return [plural(parents, 'parent', 'parents'), plural(mates, 'conjoint', 'conjoints'), plural(kids, 'enfant', 'enfants'), plural(docs, 'document', 'documents')].join(' · ')
  }

  const head = (p: Person, label: string) => (
    <div className="merge-head">
      <span className="merge-role">{label}</span>
      <button className="list-item" {...personTarget(p.id)} onClick={() => navigate(`${treeUrl}/personne/${p.id}`)} title="Ouvrir la fiche">
        <Avatar person={p} size={56} />
        <span className="text">
          <span className="headline">{fullName(p)}</span>
          <span className="supporting">{lifeSpan(p) || 'Aucune date'}</span>
          <span className="supporting">{counts(p)}</span>
        </span>
      </button>
    </div>
  )

  const swap = () => {
    setChoices({})
    setParams({ a: other.id, b: keep.id }, { replace: true })
  }

  async function merge() {
    const done = await confirmChange({
      title: `Fusionner les fiches de ${fullName(keep)}`,
      intro: `La fiche « ${fullName(other)} » disparaît : ses parents, conjoints, enfants, documents et sources rejoignent la fiche gardée. Vous pourrez annuler depuis l’historique.`,
      confirmLabel: 'Fusionner',
      doneText: 'Les deux fiches n’en font plus qu’une.',
      preview: () => previewMergePersons(keep!.id, other!.id, values),
      apply: () => mergePersons(keep!.id, other!.id, values).then(() => true),
    })
    if (done) navigate(`${treeUrl}/personne/${keep!.id}`, { replace: true })
  }

  const radio = (r: (typeof rows)[number], c: Choice, text: string) => (
    <label className={`merge-choice${r.choice === c ? ' on' : ''}`}>
      <input type="radio" name={r.f} checked={r.choice === c} onChange={() => setChoices({ ...choices, [r.f]: c })} />
      <span>{text || '—'}</span>
    </label>
  )

  return (
    <>
      <TopAppBar title="Fusionner deux fiches" backTo={`${treeUrl}/verifier?vue=doublons`} />
      <main className="page narrow merge-page">
        <p className="supporting-text">
          Si ces deux fiches décrivent bien la même personne, on n’en garde qu’une. Pour chaque information qui diffère,
          choisissez la bonne valeur. Rien n’est enregistré avant la dernière étape.
        </p>
        <div className="merge-heads">
          {head(keep, 'Fiche gardée')}
          {head(other, 'Fiche qui disparaît')}
        </div>
        <button className="text swap" onClick={swap}>
          <Icon name="swap" />
          Garder plutôt l’autre fiche
        </button>

        <table className="merge-table">
          <thead>
            <tr>
              <th scope="col">Information</th>
              <th scope="col">Valeur retenue</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.f} className={r.conflict ? 'conflict' : ''}>
                <th scope="row">{r.label}</th>
                <td>
                  {r.same ? (
                    <span className="merge-value">{show(r.f, r.a)}</span>
                  ) : !r.conflict ? (
                    <span className="merge-value">
                      {show(r.f, r.b)} <span className="supporting-text">(de l’autre fiche)</span>
                    </span>
                  ) : (
                    <div className="merge-choices" role="radiogroup" aria-label={r.label}>
                      {radio(r, 'keep', show(r.f, r.a))}
                      {radio(r, 'other', show(r.f, r.b))}
                      {r.f === 'notes' && radio(r, 'both', 'Garder les deux textes (les lignes communes une seule fois)')}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <p className="supporting-text">
          {conflicts === 0
            ? 'Les deux fiches ne se contredisent pas : les informations se complètent.'
            : conflicts === 1
              ? 'Une information diffère : vérifiez votre choix ci-dessus.'
              : `${conflicts} informations diffèrent : vérifiez vos choix ci-dessus.`}
        </p>
        <div className="merge-actions">
          <button className="primary" onClick={merge}>
            <Icon name="merge" />
            Voir l’aperçu et fusionner
          </button>
          <button className="text" onClick={() => navigate(-1)}>
            Ne pas fusionner
          </button>
        </div>
      </main>
    </>
  )
}
