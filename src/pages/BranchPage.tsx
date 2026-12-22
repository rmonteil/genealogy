import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import Avatar from '../components/Avatar'
import Icon from '../components/Icon'
import PersonSearch from '../components/PersonSearch'
import TopAppBar from '../components/TopAppBar'
import { useUi } from '../components/ui'
import { exportBranch, isMobile, previewBranch, shareBranch, showInFolder } from '../lib/api'
import {
  contents, effectiveLiving, FORMATS, MAIL_LIMIT, SCOPES,
  type BranchFormat, type BranchOptions, type BranchScope, type BranchSummary,
} from '../lib/branch'
import { fullName, lifeSpan } from '../lib/family'
import type { LivingMode } from '../lib/site'
import { personTarget } from '../lib/personShortcuts'
import { useTree } from '../lib/TreeContext'

/** Ce qui vient d'être envoyé ou enregistré ; `path` seulement sur ordinateur. */
type Done = { format: BranchFormat; path: string | null; shared: boolean }

/** « Envoyer une branche » : une partie de l'arbre, à partir d'une personne (src-tauri/src/branch.rs). */
export default function BranchPage() {
  const { data, index } = useTree()
  const { snackbar } = useUi()
  const [params, setParams] = useSearchParams()
  const [scope, setScope] = useState<BranchScope>('ancetres')
  const [format, setFormat] = useState<BranchFormat>('zip')
  const [living, setLiving] = useState<LivingMode>('nom')
  const [withDocs, setWithDocs] = useState(true)
  const [summary, setSummary] = useState<BranchSummary | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<Done | null>(null)

  const person = index.byId.get(params.get('p') ?? '')
  const personId = person?.id
  const shownLiving = effectiveLiving(living, format)

  useEffect(() => {
    if (!personId) return
    let current = true
    setError(null)
    setDone(null)
    previewBranch(data.tree.id, { person_id: personId, scope, format, living: shownLiving, include_documents: withDocs })
      .then((s) => current && setSummary(s))
      .catch((e: Error) => current && setError(e.message))
    return () => {
      current = false
    }
  }, [data, personId, scope, format, shownLiving, withDocs])

  async function send(share: boolean) {
    if (!personId || !summary) return
    const options: BranchOptions = { person_id: personId, scope, format, living: shownLiving, include_documents: withDocs }
    setBusy(true)
    setError(null)
    setDone(null)
    try {
      if (share) {
        await shareBranch(data.tree.id, summary.name, options)
        setDone({ format, path: null, shared: true })
      } else {
        const path = await exportBranch(data.tree.id, summary.name, options)
        if (path) setDone({ format, path: isMobile ? null : path, shared: false })
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <TopAppBar title="Envoyer une branche" backTo={`/arbre/${data.tree.id}/reglages`} />
      <main className="page narrow branch-page">
        <p className="supporting-text">
          Prépare un fichier avec une partie de l’arbre, à envoyer à quelqu’un de la famille. Votre arbre ne change pas.
        </p>

        <section>
          <h2 className="section-title">À partir de qui ?</h2>
          {person && (
            <div className="list-item branch-person" {...personTarget(person.id)}>
              <Avatar person={person} size={56} />
              <span className="text">
                <span className="headline">{fullName(person)}</span>
                {lifeSpan(person) && <span className="supporting">{lifeSpan(person)}</span>}
              </span>
            </div>
          )}
          <PersonSearch placeholder={person ? 'Choisir quelqu’un d’autre' : undefined} onPick={(id) => setParams({ p: id }, { replace: true })} />
        </section>

        {person && (
          <>
            <fieldset className="quality-picker">
              <legend className="section-title">Qui envoyer ?</legend>
              {(Object.keys(SCOPES) as BranchScope[]).map((s) => (
                <label key={s} className={scope === s ? 'merge-choice on' : 'merge-choice'}>
                  <input type="radio" name="scope" checked={scope === s} onChange={() => setScope(s)} />
                  <span>
                    <strong>{SCOPES[s].label}</strong>
                    {summary && ` (${summary.counts[s]} personne${summary.counts[s] > 1 ? 's' : ''})`}{'\u00a0'}: {SCOPES[s].help}
                  </span>
                </label>
              ))}
            </fieldset>

            <fieldset className="quality-picker">
              <legend className="section-title">Sous quelle forme ?</legend>
              {(Object.keys(FORMATS) as BranchFormat[]).map((f) => (
                <label key={f} className={format === f ? 'merge-choice on' : 'merge-choice'}>
                  <input type="radio" name="format" checked={format === f} onChange={() => setFormat(f)} />
                  <span>
                    <strong>{FORMATS[f].label}</strong>{'\u00a0'}: {FORMATS[f].help}
                  </span>
                </label>
              ))}
            </fieldset>

            <section className="settings-block stretch">
              {format !== 'gedcom' && (
                <label className="switch-row">
                  <span>Joindre les photos et documents</span>
                  <input type="checkbox" role="switch" className="switch" checked={withDocs} onChange={(e) => setWithDocs(e.target.checked)} />
                </label>
              )}
              {!!summary?.living && (
                <>
                  <label className="field">
                    <span>Personnes vivantes ({summary.living})</span>
                    <select value={shownLiving} onChange={(e) => setLiving(e.target.value as LivingMode)}>
                      <option value="nom">Seulement leur nom (conseillé)</option>
                      {format === 'site' && <option value="anonyme">Sans leur nom : « Personne vivante »</option>}
                      <option value="tout">Tout envoyer (dates, lieux, photos…)</option>
                    </select>
                  </label>
                  <p className="supporting-text">
                    {shownLiving === 'tout'
                      ? 'Les dates, lieux, photos et documents des personnes vivantes partiront aussi. Demandez-leur d’abord leur accord.'
                      : 'Leurs dates, lieux et notes, et les documents qui les concernent, restent chez vous.'}
                  </p>
                </>
              )}
              {summary && (
                <p className="branch-total" aria-live="polite">
                  <strong>{summary.name}</strong>{'\u00a0'}: {contents(summary)}.
                  {summary.bytes > MAIL_LIMIT && ' C’est trop lourd pour la plupart des e-mails : utilisez une clé USB ou un dossier partagé, ou envoyez sans les documents.'}
                </p>
              )}
              <p className="supporting-text">Vos recherches en cours (trouvailles et hypothèses) ne partent pas.</p>
              <div className="branch-actions">
                {isMobile && (
                  <button className="primary" disabled={busy || !summary} onClick={() => send(true)}>
                    <Icon name="share" />
                    {busy ? 'Préparation…' : 'Partager…'}
                  </button>
                )}
                <button className={isMobile ? 'tonal' : 'primary'} disabled={busy || !summary} onClick={() => send(false)}>
                  <Icon name="save" />
                  {busy && !isMobile ? 'Préparation…' : 'Enregistrer le fichier…'}
                </button>
              </div>
              {error && <p className="error-text" role="alert">{error}</p>}
              {done && (
                <div className="update-report" role="status">
                  <p>
                    <strong>{done.shared ? 'Fichier prêt à partager.' : 'Fichier enregistré.'}</strong>{' '}
                    {!done.shared && 'Joignez-le à un e-mail, ou copiez-le sur une clé USB ou dans un dossier partagé. '}
                    {FORMATS[done.format].receive}
                  </p>
                  {done.path && (
                    <button className="tonal" onClick={() => showInFolder(done.path!).catch((e: Error) => snackbar(e.message))}>
                      <Icon name="folder" />
                      Montrer le fichier
                    </button>
                  )}
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </>
  )
}
