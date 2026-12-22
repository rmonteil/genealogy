import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { pickUpdateFile, previewUpdateFromFile, updateFromFile, type UpdateSummary } from '../lib/api'
import { fullName, lifeSpan } from '../lib/family'
import { useTree } from '../lib/TreeContext'
import type { Person } from '../lib/types'
import { joinFr, updateIntro, updateParts } from '../lib/updateSummary'
import { useChangePreview } from './ChangePreview'
import Icon from './Icon'

/** Dernier bilan de chaque arbre : on y revient après avoir comparé deux fiches. */
const lastReports = new Map<string, UpdateSummary>()

/**
 * « Mettre à jour depuis une sauvegarde » : fait entrer une sauvegarde .zip (par exemple les
 * recherches préparées par Claude) dans cet arbre, sans en créer un nouveau.
 * Aperçu validé, puis une seule entrée d'historique (annulable, envoyée par la synchronisation).
 */
export default function UpdateFromBackup() {
  const { data } = useTree()
  const { confirmChange } = useChangePreview()
  const [replace, setReplace] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<UpdateSummary | null>(lastReports.get(data.tree.id) ?? null)

  async function run() {
    setError(null)
    setDone(null)
    lastReports.delete(data.tree.id)
    const path = await pickUpdateFile()
    if (!path) return
    setBusy(true)
    let preview: Awaited<ReturnType<typeof previewUpdateFromFile>>
    try {
      preview = await previewUpdateFromFile(data.tree.id, path, replace)
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
      return
    }
    const res = await confirmChange({
      title: 'Mise à jour depuis une sauvegarde',
      intro: updateIntro(preview.summary),
      confirmLabel: 'Mettre à jour l’arbre',
      doneText: 'Arbre mis à jour.',
      preview: async () => preview.rows,
      apply: () => updateFromFile(data.tree.id, path, replace),
    })
    setBusy(false)
    if (res) {
      lastReports.set(data.tree.id, res.summary)
      setDone(res.summary)
    }
  }

  const treeUrl = `/arbre/${data.tree.id}`
  return (
    <>
      <h2 className="section-title">Mettre à jour cet arbre</h2>
      <div className="settings-block stretch">
        <p>
          Ajoute à cet arbre ce que contient une sauvegarde (.zip) faite ailleurs, par exemple les recherches préparées par
          Claude : nouvelles personnes, dates et lieux plus précis, documents, sources et lectures d’actes. Les personnes déjà
          présentes sont reconnues, même si leur nom ou une date a été corrigé depuis. Rien n’est supprimé, et vous verrez tous les
          changements avant de les enregistrer.
        </p>
        <label className="switch-row">
          <span>Quand une information diffère, prendre celle de la sauvegarde</span>
          <input type="checkbox" role="switch" className="switch" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
        </label>
        <p className="supporting-text">
          {replace
            ? 'Vos informations différentes seront remplacées (vous les verrez dans l’aperçu).'
            : 'Conseillé : vos informations sont gardées ; seules les cases vides ou moins précises sont complétées.'}
        </p>
        <button disabled={busy} onClick={run}>
          <Icon name="upload" />
          {busy ? 'Lecture de la sauvegarde…' : 'Choisir une sauvegarde…'}
        </button>
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        {done && <UpdateReport summary={done} treeUrl={treeUrl} />}
      </div>
    </>
  )
}

/** « Anna Rossi, 1802 – 1870 » */
const fullLabel = (p?: Person) => [fullName(p), p && lifeSpan(p)].filter(Boolean).join(', ')

/** Différences montrées d'emblée ; les autres après un appui. */
const DIFFS_SHOWN = 5

function UpdateReport({ summary: s, treeUrl }: { summary: UpdateSummary; treeUrl: string }) {
  const { index } = useTree()
  const navigate = useNavigate()
  const parts = updateParts(s)
  // une paire déjà fusionnée n'a plus rien à demander
  const lookalikes = s.uncertain.filter((u) => index.byId.has(u.id) && index.byId.has(u.other_id))
  const [all, setAll] = useState(false)
  const shown = all || s.differences.length <= DIFFS_SHOWN + 1 ? s.differences : s.differences.slice(0, DIFFS_SHOWN)
  return (
    <div className="update-report" role="status">
      <p>
        <strong>Arbre mis à jour.</strong> {parts.length ? `${joinFr(parts).replace(/^./, (x) => x.toUpperCase())}.` : 'Rien de nouveau.'}{' '}
        Pour revenir en arrière : <Link to={`${treeUrl}/historique`}>Historique</Link>.
      </p>
      {lookalikes.length > 0 && (
        <>
          <p>
            {lookalikes.length === 1 ? 'Cette personne ajoutée est' : 'Ces personnes ajoutées sont'} peut-être déjà dans votre arbre
            sous un autre nom ou une autre date. Comparez, et fusionnez seulement si c’est la même personne{'\u00a0'}:
          </p>
          <ul className="update-lookalikes">
            {lookalikes.map((u) => (
              <li key={u.id}>
                <span>
                  <strong>{fullLabel(index.byId.get(u.id))}</strong> (ajoutée) et <strong>{fullLabel(index.byId.get(u.other_id))}</strong> (déjà là)
                </span>
                <button className="tonal" onClick={() => navigate(`${treeUrl}/fusionner?a=${u.other_id}&b=${u.id}`)}>
                  <Icon name="merge" />
                  Comparer
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {s.differences.length > 0 && (
        <>
          <p>
            {s.replaced
              ? 'Ces informations ont été remplacées par celles de la sauvegarde :'
              : 'Ces informations diffèrent ; votre version a été gardée. À vérifier sur les actes :'}
          </p>
          <ul className="update-diffs">
            {shown.map((d, i) => (
              <li key={i}>
                <strong>{d.person}</strong>, {d.field.toLowerCase()}{'\u00a0'}: «{'\u00a0'}{d.here}{'\u00a0'}» dans votre arbre, «{'\u00a0'}
                {d.backup}{'\u00a0'}» dans la sauvegarde
              </li>
            ))}
          </ul>
          {shown.length < s.differences.length && (
            <button className="text" onClick={() => setAll(true)}>
              Voir les {s.differences.length - shown.length} autres
            </button>
          )}
        </>
      )}
      {s.duplicate_documents > 0 && (
        <p>
          {s.duplicate_documents === 1 ? 'Un document est' : `${s.duplicate_documents} documents sont`} en double dans votre arbre, sans doute depuis une
          mise à jour précédente. Vous pouvez les réunir dans <Link to={`${treeUrl}/verifier?vue=doublons`}>Vérifier</Link>.
        </p>
      )}
      {s.skipped_links.length > 0 && (
        <p>
          Liens de parenté laissés de côté, car ils contredisent votre arbre (l’enfant a déjà ses parents, ou serait son propre ancêtre) : {joinFr(s.skipped_links.slice(0, 8))}
          {s.skipped_links.length > 8 ? '…' : ''}.
        </p>
      )}
    </div>
  )
}
