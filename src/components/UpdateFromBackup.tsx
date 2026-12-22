import { useState } from 'react'
import { Link } from 'react-router-dom'
import { pickUpdateFile, previewUpdateFromFile, updateFromFile, type UpdateSummary } from '../lib/api'
import { useTree } from '../lib/TreeContext'
import { joinFr, updateIntro, updateParts } from '../lib/updateSummary'
import { useChangePreview } from './ChangePreview'
import Icon from './Icon'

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
  const [done, setDone] = useState<UpdateSummary | null>(null)

  async function run() {
    setError(null)
    setDone(null)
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
    if (res) setDone(res.summary)
  }

  const treeUrl = `/arbre/${data.tree.id}`
  return (
    <>
      <h2 className="section-title">Mettre à jour cet arbre</h2>
      <div className="settings-block stretch">
        <p>
          Ajoute à cet arbre ce que contient une sauvegarde (.zip) faite ailleurs, par exemple les recherches préparées par
          Claude : nouvelles personnes, dates et lieux plus précis, documents, sources et lectures d’actes. Les personnes déjà
          présentes sont reconnues par leur nom, leurs dates et leurs proches. Rien n’est supprimé, et vous verrez tous les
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

/** Différences montrées d'emblée ; les autres après un appui. */
const DIFFS_SHOWN = 5

function UpdateReport({ summary: s, treeUrl }: { summary: UpdateSummary; treeUrl: string }) {
  const parts = updateParts(s)
  const [all, setAll] = useState(false)
  const shown = all || s.differences.length <= DIFFS_SHOWN + 1 ? s.differences : s.differences.slice(0, DIFFS_SHOWN)
  return (
    <div className="update-report" role="status">
      <p>
        <strong>Arbre mis à jour.</strong> {parts.length ? `${joinFr(parts).replace(/^./, (x) => x.toUpperCase())}.` : 'Rien de nouveau.'}{' '}
        Pour revenir en arrière : <Link to={`${treeUrl}/historique`}>Historique</Link>.
      </p>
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
      {s.uncertain.length > 0 && (
        <p>
          {s.uncertain.length === 1 ? 'Une personne ajoutée ressemble' : `${s.uncertain.length} personnes ajoutées ressemblent`}{' '}
          à une fiche déjà là ({joinFr(s.uncertain.slice(0, 8))}
          {s.uncertain.length > 8 ? '…' : ''}). S’il s’agit de la même personne, fusionnez les deux fiches depuis{' '}
          <Link to={`${treeUrl}/verifier`}>Vérifier</Link>.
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
