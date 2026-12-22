import { Fragment, useMemo } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import Avatar from '../components/Avatar'
import Icon from '../components/Icon'
import PersonSearch from '../components/PersonSearch'
import TopAppBar from '../components/TopAppBar'
import { fullName, lifeSpan } from '../lib/family'
import { kinship, withArticle } from '../lib/kinship'
import { personTarget } from '../lib/personShortcuts'
import { useTree } from '../lib/TreeContext'
import type { Person } from '../lib/types'

/** « Quel est mon lien avec X ? » : le nom du lien et le chemin par l'ancêtre commun. */
export default function KinshipPage() {
  const { data, index } = useTree()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const treeUrl = `/arbre/${data.tree.id}`
  const pick = (id: string | null) => (id && index.byId.has(id) ? id : null)
  const a = pick(params.get('a')) ?? pick(data.tree.root_person_id)
  const b = pick(params.get('b'))
  const set = (key: 'a' | 'b', id: string) => {
    const next = { a: a ?? '', b: b ?? '', [key]: id }
    setParams(Object.fromEntries(Object.entries(next).filter(([, v]) => v)), { replace: true })
  }
  const result = useMemo(() => (a && b ? kinship(index, a, b) : null), [index, a, b])
  const reverse = useMemo(() => (a && b ? kinship(index, b, a) : null), [index, a, b])
  const pa = a ? index.byId.get(a)! : null
  const pb = b ? index.byId.get(b)! : null

  const slot = (key: 'a' | 'b', p: Person | null, label: string) => (
    <div className="kin-slot card">
      <span className="kin-slot-label">{label}</span>
      {p && (
        <button className="list-item" {...personTarget(p.id)} onClick={() => navigate(`${treeUrl}/personne/${p.id}`)} title="Ouvrir la fiche">
          <Avatar person={p} size={56} />
          <span className="text">
            <span className="headline">{fullName(p)}</span>
            {lifeSpan(p) && <span className="supporting">{lifeSpan(p)}</span>}
          </span>
        </button>
      )}
      <PersonSearch onPick={(id) => set(key, id)} />
    </div>
  )

  return (
    <>
      <TopAppBar title="Lien de parenté" backTo={`${treeUrl}/decouvrir`} />
      <main className="page narrow kinship-page">
        <p className="supporting-text padded">Choisissez deux personnes de l’arbre : l’application trouve leur lien et leur ancêtre commun.</p>
        <div className="kin-slots">
          {slot('a', pa, 'Première personne')}
          <button
            className="icon-button kin-swap"
            aria-label="Inverser les deux personnes"
            title="Inverser"
            disabled={!a || !b}
            onClick={() => setParams({ a: b!, b: a! }, { replace: true })}
          >
            <Icon name="swap" />
          </button>
          {slot('b', pb, 'Deuxième personne')}
        </div>

        {pa && pb && result && reverse && (
          <section className="kin-result">
            {a === b ? (
              <p className="kin-sentence">C’est la même personne.</p>
            ) : result.label ? (
              <>
                <p className="kin-sentence">
                  {fullName(pa)} est <strong>{withArticle(result.label, pa.sex)}</strong> de {fullName(pb)}.
                </p>
                {reverse.label && (
                  <p className="supporting-text big">
                    Et {fullName(pb)} est {withArticle(reverse.label, pb.sex)} de {fullName(pa)}.
                  </p>
                )}
              </>
            ) : result.via ? (
              <p className="kin-sentence">
                {result.via.side === 'B' ? (
                  <>
                    {fullName(pa)} est <strong>{withArticle(result.via.label, pa.sex)}</strong> de {fullName(index.byId.get(result.via.personId))},{' '}
                    {pb.sex === 'F' ? 'conjoint' : 'conjointe'} de {fullName(pb)}.
                  </>
                ) : (
                  <>
                    {fullName(index.byId.get(result.via.personId))}, {pa.sex === 'F' ? 'conjoint' : 'conjointe'} de {fullName(pa)}, est{' '}
                    <strong>{withArticle(result.via.label, index.byId.get(result.via.personId)!.sex)}</strong> de {fullName(pb)}.
                  </>
                )}
              </p>
            ) : (
              <p className="kin-sentence">Aucun lien de parenté trouvé entre ces deux personnes dans l’arbre.</p>
            )}

            {result.blood && result.blood.up + result.blood.down > 1 && <KinPath blood={result.blood} />}
          </section>
        )}
      </main>
    </>
  )
}

/** Chemin en « V » : les deux personnes en bas, l'ancêtre commun en haut. */
function KinPath({ blood }: { blood: NonNullable<ReturnType<typeof kinship>['blood']> }) {
  const { data, index } = useTree()
  const navigate = useNavigate()
  const left = blood.pathA.slice(0, -1).reverse()
  const right = blood.pathB.slice(0, -1).reverse()
  const top = blood.ancestors
  const chip = (id: string) => {
    const p = index.byId.get(id)!
    return (
      <button key={id} className="kin-chip" {...personTarget(id)} onClick={() => navigate(`/arbre/${data.tree.id}/personne/${id}`)}>
        <Avatar person={p} size={40} />
        <span className="text">
          <span className="name">{fullName(p)}</span>
          {lifeSpan(p) && <span className="dates">{lifeSpan(p)}</span>}
        </span>
      </button>
    )
  }
  return (
    <div className="kin-path">
      <h2 className="section-title flush">{top.length > 1 ? 'Ancêtres communs' : 'Ancêtre commun'}</h2>
      <div className="kin-top">{top.map(chip)}</div>
      <div className="kin-columns">
        {[left, right].filter((col) => col.length).map((col, i) => (
          <div key={i} className="kin-column">
            {col.map((id) => (
              <Fragment key={id}>
                <span className="kin-line" />
                {chip(id)}
              </Fragment>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
