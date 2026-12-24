import LongText from './LongText'
import { memo, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { dismissLead, isSite, loadWorkspace, validateHypothesis } from '../lib/api'
import { previewDismissLead, previewValidateHypothesis } from '../lib/changes'
import { familyName, fullName, lifeSpan, partners } from '../lib/family'
import type { CardFact } from '../lib/cardFacts'
import { CARD_W, heightOfNode, type LayoutEdge, type LayoutNode } from '../lib/layout'
import { leadPhrase, openLeads, relationPhrase, type Lead } from '../lib/leads'
import { personTarget } from '../lib/personShortcuts'
import { useTree } from '../lib/TreeContext'
import type { TreeData, Workspace } from '../lib/types'
import { useChangePreview } from './ChangePreview'
import Icon from './Icon'
import Modal from './Modal'
import { breakable, CardFacts, DatingTag, nameFit, type CardDetail } from './PersonCard'

// ---------------------------------------------------------------------
// Données : lues à part de l'arbre, relues après chaque modification
// ---------------------------------------------------------------------

const listeners = new Set<() => void>()
const NONE: Lead[] = []
let last: { data: TreeData; loading: Promise<Workspace | null>; leads?: Lead[] } | null = null

function readWorkspace(data: TreeData): NonNullable<typeof last> {
  if (last?.data !== data) last = { data, loading: loadWorkspace(data.tree.id).catch(() => null) }
  return last
}

/** À appeler après un changement de l'écran Recherches qui ne recharge pas l'arbre. */
export function refreshLeads() {
  last = null
  listeners.forEach((f) => f())
}

/** Pistes ouvertes de l'arbre (vide tant qu'elles ne sont pas lues, et sur le site familial). */
export function useLeads(): Lead[] {
  const { data, index } = useTree()
  const [leads, setLeads] = useState<Lead[]>(() => (last?.data === data && last.leads) || NONE)
  useEffect(() => {
    if (isSite) return
    let alive = true
    const load = () => {
      const entry = readWorkspace(data)
      void entry.loading.then((ws) => {
        // la même liste pour tous les écrans, tant que rien n'a changé
        entry.leads ??= ws ? openLeads(ws, index) : NONE
        if (alive && last === entry) setLeads(entry.leads)
      })
    }
    load()
    listeners.add(load)
    return () => {
      alive = false
      listeners.delete(load)
    }
  }, [data, index])
  return leads
}

// ---------------------------------------------------------------------
// Dans l'arbre
// ---------------------------------------------------------------------

export const LEAD_HELP = 'Piste : personne possible, pas encore prouvée. Elle n’est pas comptée dans l’arbre.'

/** Carte d'une piste : pâle, en pointillés, avec la mention « Piste ». */
export const LeadCard = memo(function LeadCard({ lead, node: n, detail, facts, onOpen }: { lead: Lead; node: LayoutNode; detail: CardDetail; facts?: CardFact[]; onOpen: (l: Lead) => void }) {
  const p = n.leadFlipped ? lead.subject : lead.person
  const far = detail !== 'full'
  const first = p.first_names || 'Sans prénom'
  const fit = nameFit(first, familyName(p), far)
  const known = n.leadFlipped || lead.inTree
  const label = `Piste : ${fullName(p)}, ${n.leadFlipped ? `lien possible avec ${fullName(lead.person)}` : leadPhrase(lead, fullName(lead.subject))}`
  return (
    <>
      <button
        {...(known && personTarget(p.id))}
        className={`lead-card${far ? ` is-${detail}` : ''}`}
        style={{ left: n.x - CARD_W / 2, top: n.y, width: CARD_W, height: heightOfNode(n) }}
        onClick={() => onOpen(lead)}
        aria-label={far ? label : undefined}
        title={`${label}\nTouchez pour voir pourquoi`}
      >
        {detail !== 'dot' && (
          <span className={far ? 'person-card-far' : 'person-card-name'} style={{ fontSize: fit.size }}>
            <span>{breakable(first)}</span>
            <strong>{breakable(familyName(p))}</strong>
          </span>
        )}
        {!far && (
          <span className="person-card-foot">
            <span className="person-card-dates">{lifeSpan(p)}</span>
            <LeadTag />
          </span>
        )}
        {!far && facts && facts.length > 0 && <CardFacts facts={facts} />}
      </button>
      {n.dating && !far && <DatingTag dating={n.dating} person={p} x={n.x - CARD_W / 2} y={n.y} />}
    </>
  )
})

export function LeadTag() {
  return (
    <span className="lead-tag">
      <Icon name="lightbulb" size={16} />
      Piste
    </span>
  )
}

/** Piste entre deux personnes déjà dessinées : un bouton au milieu du trait. */
export function LeadChip({ lead, at, zoom, onOpen }: { lead: Lead; at: NonNullable<LayoutEdge['chip']>; zoom: number; onOpen: (l: Lead) => void }) {
  const label = `Piste : ${fullName(lead.person)}, ${leadPhrase(lead, fullName(lead.subject))}`
  return (
    // garde sa taille à l'écran quand on s'éloigne
    <button className="lead-chip" style={{ left: at[0], top: at[1], transform: `translate(-50%, -50%) scale(${Math.max(1, 0.8 / zoom)})` }} onClick={() => onOpen(lead)} aria-label={label} title={label}>
      <Icon name="lightbulb" size={20} />
      Piste
    </button>
  )
}

// ---------------------------------------------------------------------
// Fenêtres
// ---------------------------------------------------------------------

const factOf = (date: string, place: string) => [date, place].filter(Boolean).join(', ')

/** Une piste : pourquoi on y pense, ce qu'il manque, et les deux façons d'en finir. */
export function LeadDialog({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const { data, index } = useTree()
  const { confirmChange } = useChangePreview()
  const navigate = useNavigate()
  const { person: p, subject, hypothesis: h, candidate: c } = lead
  // un enfant a deux parents : l'autre est proposé, jamais supposé
  const others = lead.relation === 'enfant' ? partners(index, subject.id).filter((id) => id !== p.id) : []
  const [other, setOther] = useState('')
  const [dismissing, setDismissing] = useState(false)
  const name = fullName(p)

  async function confirm() {
    const place = relationPhrase(lead.relation, fullName(subject))
    const done = await confirmChange({
      title: `Confirmer la piste ${name}`,
      intro: `${lead.inTree ? `${name} est déjà dans l’arbre et deviendra` : `${name} entrera dans l’arbre comme`} ${place}. Confirmez seulement si vous avez vu la preuve.`,
      confirmLabel: 'Confirmer',
      doneText: `Piste confirmée : ${name} est à sa place dans l’arbre.`,
      preview: () => previewValidateHypothesis(h.id, c.id, other || null),
      apply: () => validateHypothesis(h.id, c.id, other || null),
    })
    if (done !== null) onClose()
  }

  if (dismissing) return <DismissDialog candidateId={c.id} name={name} onClose={() => setDismissing(false)} onDone={onClose} />

  const birth = factOf(p.birth_date, p.birth_place)
  const death = factOf(p.death_date, p.death_place)
  return (
    <Modal title={name} onClose={onClose} wide unsaved={other !== ''}>
      <div className="stack lead-sheet">
        <p className="lead-sheet-link">
          <LeadTag />
          <span>{leadPhrase(lead, fullName(subject)).replace(/^p/, 'P')}</span>
        </p>
        {(birth || death) && (
          <dl className="facts">
            {birth && (
              <>
                <dt>Naissance</dt>
                <dd>{birth}</dd>
              </>
            )}
            {death && (
              <>
                <dt>Décès</dt>
                <dd>{death}</dd>
              </>
            )}
          </dl>
        )}
        <section>
          <h3>Pourquoi on y pense</h3>
          <LongText text={c.arguments.trim() || 'Rien n’a encore été noté. Vous pouvez l’ajouter dans Recherches.'} fold={600} />
        </section>
        <section>
          <h3>Ce qu’il manque pour le prouver</h3>
          <LongText text={h.notes.trim() || 'Un acte qui écrit ce lien de famille.'} fold={600} />
        </section>
        {others.length > 0 && (
          <label className="field">
            <span>Si vous confirmez, son autre parent</span>
            <select value={other} onChange={(e) => setOther(e.target.value)}>
              <option value="">Je ne sais pas</option>
              {others.map((id) => (
                <option key={id} value={id}>
                  {fullName(index.byId.get(id))}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="form-actions lead-actions">
          <button
            className="text"
            onClick={() => {
              onClose()
              sessionStorage.setItem('workspace.tab', 'hypotheses')
              navigate(`/arbre/${data.tree.id}/recherches`)
            }}
          >
            <Icon name="lightbulb" />
            Ouvrir dans Recherches
          </button>
          <button onClick={() => setDismissing(true)}>
            <Icon name="cancel" />
            Écarter
          </button>
          <button className="primary" onClick={confirm}>
            <Icon name="validate" />
            Confirmer
          </button>
        </div>
      </div>
    </Modal>
  )
}

/** Écarter une piste : la raison est demandée, pour ne pas refaire la même recherche plus tard. */
export function DismissDialog({ candidateId, name, onClose, onDone }: { candidateId: string; name: string; onClose: () => void; onDone: () => void }) {
  const { confirmChange } = useChangePreview()
  const [reason, setReason] = useState('')
  const [error, setError] = useState(false)

  return (
    <Modal title={`Écarter la piste ${name}`} onClose={onClose} unsaved={reason.trim() !== ''}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          const why = reason.trim()
          if (!why) return setError(true)
          const done = await confirmChange({
            title: `Écarter la piste ${name}`,
            intro: 'L’arbre ne change pas. La piste et la raison restent dans Recherches, où vous pourrez la reprendre.',
            confirmLabel: 'Écarter',
            doneText: 'Piste écartée. Elle reste dans Recherches avec sa raison.',
            preview: () => previewDismissLead(candidateId, why),
            apply: () => dismissLead(candidateId, why),
          })
          if (done !== null) onDone()
        }}
      >
        <label className="field">
          <span>Pourquoi l’écarter ?</span>
          <textarea
            rows={4}
            value={reason}
            autoFocus
            aria-invalid={error}
            onChange={(e) => {
              setReason(e.target.value)
              setError(false)
            }}
            placeholder="ex. Son acte de naissance nomme d’autres parents."
          />
        </label>
        {error ? (
          <p className="error-text" role="alert">Écrivez la raison en quelques mots.</p>
        ) : (
          <p className="supporting-text">La raison est gardée, pour ne pas refaire la même recherche plus tard.</p>
        )}
        <div className="form-actions">
          <button type="button" className="text" onClick={onClose}>
            Annuler
          </button>
          <button className="primary">Continuer</button>
        </div>
      </form>
    </Modal>
  )
}

/** Toutes les pistes de l'arbre : en choisir une met la personne concernée au centre. */
export function LeadListDialog({ leads, onPick, onClose }: { leads: Lead[]; onPick: (l: Lead) => void; onClose: () => void }) {
  const sorted = useMemo(() => [...leads].sort((a, b) => fullName(a.person).localeCompare(fullName(b.person), 'fr')), [leads])
  return (
    <Modal title={`Pistes à vérifier (${leads.length})`} onClose={onClose}>
      <div className="stack">
        <p className="supporting-text">Des personnes possibles, pas encore prouvées. Touchez une piste pour la voir à sa place dans l’arbre.</p>
        <ul className="list lead-list">
          {sorted.map((l) => (
            <li key={l.id}>
              <button className="list-item" onClick={() => onPick(l)}>
                <Icon name="lightbulb" />
                <span className="text">
                  <span className="headline">{fullName(l.person)}</span>
                  <span className="supporting">{leadPhrase(l, fullName(l.subject)).replace(/^p/, 'P')}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  )
}
