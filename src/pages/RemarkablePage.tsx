import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import Avatar from '../components/Avatar'
import { useChangePreview } from '../components/ChangePreview'
import HighlightDialog, { REASON_ICONS, useRemarkables } from '../components/highlights'
import Icon from '../components/Icon'
import Menu, { type MenuItem } from '../components/Menu'
import PersonPicker from '../components/PersonPicker'
import { useProbable } from '../components/sources'
import TopAppBar from '../components/TopAppBar'
import { useUi } from '../components/ui'
import { openWikipedia } from '../lib/api'
import type { Op } from '../lib/changes'
import { fullName, lifeSpan } from '../lib/family'
import { REASONS, reasonLabel, type Finding, type ReasonKey, type Remarkable } from '../lib/highlights'
import { personTarget } from '../lib/personShortcuts'
import { PROBABLE_HELP } from '../lib/proof'
import { useTree } from '../lib/TreeContext'

const TO_CONFIRM = 'propositions'
const plural = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`)

/** Ceux dont la vie sort de l'ordinaire : soldats, maires, artistes… et pourquoi, en une phrase. */
export default function RemarkablePage() {
  const { data, index, canEdit } = useTree()
  const { shown, suggestions, hidden } = useRemarkables()
  const { change } = useChangePreview()
  const { snackbar } = useUi()
  const probable = useProbable()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [picking, setPicking] = useState(false)
  const [editing, setEditing] = useState<{ personId: string; finding?: Finding } | null>(null)
  const treeUrl = `/arbre/${data.tree.id}`

  const known = new Set<string>(REASONS.map((r) => r.key))
  // raisons venues d'une version plus récente : à la suite, sous « Autres raisons »
  const keys = [...REASONS.map((r) => r.key as string), ...new Set(shown.map((f) => f.reason).filter((r) => !known.has(r)))]
  const sections = keys.map((key) => ({ key, items: shown.filter((f) => f.reason === key) })).filter((s) => s.items.length > 0)
  const proposals = canEdit ? suggestions : []
  const wanted = params.get('raison') ?? ''
  const filter = sections.some((s) => s.key === wanted) || (wanted === TO_CONFIRM && proposals.length) ? wanted : ''
  const people = new Set(shown.map((f) => f.person.id)).size

  async function showWiki(url: string) {
    try {
      await openWikipedia(url)
    } catch (err) {
      snackbar((err as Error).message)
    }
  }

  function remove(f: Finding, proposed = false) {
    const op: Op = f.detected
      ? { op: 'set_highlight', person_id: f.person.id, reason: f.reason, hidden: true }
      : { op: 'remove_highlight', person_id: f.person.id, reason: f.reason }
    const e = f.person.sex === 'F' ? 'e' : ''
    const label = proposed ? `${fullName(f.person)} ne sera plus proposé${e}` : `${fullName(f.person)} retiré${e} des personnes remarquables`
    return change(label, [op], {
      intro: 'Sa fiche ne change pas.',
      confirmLabel: proposed ? 'Ne plus proposer' : 'Retirer',
    })
  }

  const card = (f: Finding, actions: React.ReactNode, menu: MenuItem[] = []) => (
    <li key={`${f.reason}-${f.person.id}`} className="remarkable-item">
      <div className="remarkable-head">
        <button className="list-item" {...personTarget(f.person.id)} onClick={() => navigate(`${treeUrl}/personne/${f.person.id}`)} title="Ouvrir la fiche">
          <Avatar person={f.person} size={64} />
          <span className="text">
            <span className="headline">{fullName(f.person)}</span>
            {lifeSpan(f.person) && <span className="supporting">{lifeSpan(f.person)}</span>}
          </span>
        </button>
        {menu.length > 0 && <Menu label={`Actions pour ${fullName(f.person)}`} items={menu} />}
      </div>
      <p className="remarkable-why">{f.text || reasonLabel(f.reason)}</p>
      {(f.certainty || probable.has(f.person.id)) && (
        <p className="remarkable-tags">
          {f.certainty === 'famille' && <span className="probable-tag" title="Raconté par la famille, sans document pour le prouver">Selon la famille</span>}
          {f.certainty === 'a-verifier' && <span className="probable-tag" title="Acte lu par l’IA, pas encore relu par une personne">À vérifier</span>}
          {probable.has(f.person.id) && <span className="probable-tag" title={PROBABLE_HELP}>Probable</span>}
        </p>
      )}
      {actions && <div className="remarkable-actions">{actions}</div>}
    </li>
  )

  const shownCard = (f: Remarkable) =>
    card(
      f,
      f.reason === 'connu' && f.person.wikipedia_url && (
        <button className="tonal" onClick={() => showWiki(f.person.wikipedia_url)}>
          <Icon name="public" />
          Wikipédia
          <Icon name="open" size={18} />
        </button>
      ),
      [
        { label: 'Voir dans l’arbre', icon: 'tree', onSelect: () => navigate(`${treeUrl}?p=${f.person.id}`) },
        ...(canEdit
          ? [
              { label: 'Changer la phrase', icon: 'edit' as const, onSelect: () => setEditing({ personId: f.person.id, finding: f }) },
              { label: 'Retirer d’ici', icon: 'close' as const, onSelect: () => void remove(f) },
            ]
          : []),
      ],
    )

  const chip = (key: string, label: string, count: number) => (
    <button key={key} className={filter === key ? 'chip on' : 'chip'} aria-pressed={filter === key} onClick={() => setParams(key ? { raison: key } : {}, { replace: true })}>
      {label} ({count})
    </button>
  )

  const picked = editing && index.byId.get(editing.personId)

  return (
    <>
      <TopAppBar title="Personnes remarquables" backTo={`${treeUrl}/decouvrir`} />
      <main className="page remarkable-page">
        {shown.length > 0 ? (
          <p className="supporting-text">
            {plural(people, 'Une personne de la famille sort', 'personnes de la famille sortent')} de l’ordinaire, d’après ce qui est écrit sur les fiches.
          </p>
        ) : (
          <div className="empty-state">
            <Icon name="award" size={48} />
            <h2>Personne à mettre en avant pour le moment</h2>
            <p>
              Un métier rare, une guerre, un mandat de maire : dès que c’est écrit sur une fiche, la personne apparaît ici.
              {canEdit && ' Vous pouvez aussi l’ajouter vous-même.'}
            </p>
          </div>
        )}
        {canEdit && (
          <div className="remarkable-add">
            <button className="tonal" onClick={() => setPicking(true)}>
              <Icon name="add" />
              Ajouter une personne
            </button>
          </div>
        )}
        {sections.length + (proposals.length ? 1 : 0) > 1 && (
          <div className="chip-row filters" role="group" aria-label="Choisir une raison">
            {chip('', 'Toutes', people)}
            {sections.map((s) => chip(s.key, reasonLabel(s.key), s.items.length))}
            {proposals.length > 0 && chip(TO_CONFIRM, 'À confirmer', proposals.length)}
          </div>
        )}

        {sections
          .filter((s) => !filter || s.key === filter)
          .map((s) => (
            <section key={s.key}>
              <h2 className="section-title">
                <Icon name={REASON_ICONS[s.key as ReasonKey] ?? 'star'} /> {reasonLabel(s.key)}
              </h2>
              <ul className="remarkable-list">{s.items.map(shownCard)}</ul>
            </section>
          ))}

        {proposals.length > 0 && (!filter || filter === TO_CONFIRM) && (
          <section>
            <h2 className="section-title">
              <Icon name="lightbulb" /> À confirmer
            </h2>
            <p className="supporting-text">Un indice sur leur fiche, trop mince pour décider sans vous.</p>
            <ul className="remarkable-list">
              {proposals.map((f) =>
                card(
                  f,
                  <>
                    <button className="tonal" onClick={() => setEditing({ personId: f.person.id, finding: f })}>
                      <Icon name="check" />
                      Ajouter
                    </button>
                    <button className="text" onClick={() => remove(f, true)}>
                      Ne plus proposer
                    </button>
                  </>,
                ),
              )}
            </ul>
          </section>
        )}

        {canEdit && !filter && hidden.length > 0 && (
          <details className="change-group remarkable-hidden">
            <summary>
              {plural(hidden.length, 'Une personne retirée', 'personnes retirées')}
              <Icon name="chevron-right" />
            </summary>
            <ul className="list">
              {hidden.map((f) => (
                <li key={`${f.reason}-${f.person.id}`} className="remarkable-restore" {...personTarget(f.person.id)}>
                  <span className="text">
                    <span className="headline">{fullName(f.person)}</span>
                    <span className="supporting">{reasonLabel(f.reason)}</span>
                  </span>
                  <button
                    className="text"
                    aria-label={`Remettre ${fullName(f.person)}`}
                    onClick={() => change(`${fullName(f.person)}, de nouveau parmi les personnes remarquables`, [{ op: 'remove_highlight', person_id: f.person.id, reason: f.reason }])}
                  >
                    <Icon name="undo" />
                    Remettre
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </main>
      {picking && (
        <PersonPicker
          title="Qui mettre en avant ?"
          onClose={() => setPicking(false)}
          onPick={(personId) => {
            setPicking(false)
            setEditing({ personId })
          }}
        />
      )}
      {picked && <HighlightDialog person={picked} finding={editing.finding} onClose={() => setEditing(null)} />}
    </>
  )
}
