import { useEffect, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Avatar from '../components/Avatar'
import Icon from '../components/Icon'
import PersonSearch from '../components/PersonSearch'
import TopAppBar from '../components/TopAppBar'
import { useUi } from '../components/ui'
import { exportBranch, isMobile, listPlaces, previewBranch, shareBranch, showInFolder } from '../lib/api'
import {
  contents, FORMATS, hidesNames, livingMode, MAIL_LIMIT, REMOVE_ALL, removedText, SCOPES,
  type BranchFormat, type BranchOptions, type BranchScope, type BranchSummary, type ExportScope, type Removal,
} from '../lib/branch'
import { fullName, lifeSpan } from '../lib/family'
import { placeGroups } from '../lib/places'
import { personTarget } from '../lib/personShortcuts'
import { useTree } from '../lib/TreeContext'

/** Ce qui vient d'être envoyé ou enregistré ; `path` seulement sur ordinateur. */
type Done = { format: BranchFormat; path: string | null; shared: boolean }

/**
 * « Exporter ou partager » : tout l'arbre, ou une partie à partir d'une personne (src-tauri/src/branch.rs). Seul écran d'où
 * sort un fichier destiné à d'autres ; ce qui est personnel y est retiré, sauf si l'on décoche.
 */
export default function BranchPage() {
  const { data, index } = useTree()
  const { snackbar } = useUi()
  const [params, setParams] = useSearchParams()
  // depuis la fiche d'une personne : sa branche ; depuis « Sauvegarde et partage » : tout l'arbre
  const [whole, setWhole] = useState(!params.get('p'))
  const [part, setPart] = useState<BranchScope>('ancetres')
  const asked = params.get('forme') ?? ''
  const [format, setFormat] = useState<BranchFormat>(asked in FORMATS ? (asked as BranchFormat) : 'zip')
  const [removal, setRemoval] = useState<Removal>(REMOVE_ALL)
  const [withDocs, setWithDocs] = useState(true)
  const [summary, setSummary] = useState<BranchSummary | null>(null)
  const [fresh, setFresh] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<Done | null>(null)

  const person = index.byId.get(params.get('p') ?? '')
  const personId = person?.id ?? ''
  const scope: ExportScope = whole ? 'tout' : part
  const ready = whole || Boolean(personId)
  const living = livingMode(removal, format)
  const { notes: remove_notes, testimony: remove_testimony } = removal

  useEffect(() => {
    if (!ready) return
    let current = true
    // jamais « Enregistrer » sur la foi d'un bilan qui ne correspond plus aux choix
    setFresh(false)
    setError(null)
    setDone(null)
    previewBranch(data.tree.id, { person_id: personId, scope, format, living, include_documents: withDocs, remove_notes, remove_testimony })
      .then((s) => {
        if (!current) return
        setSummary(s)
        setFresh(true)
      })
      .catch((e: Error) => current && setError(e.message))
    return () => {
      current = false
    }
  }, [data, ready, personId, scope, format, living, withDocs, remove_notes, remove_testimony])

  async function send(share: boolean) {
    if (!ready || !summary || !fresh) return
    const options: BranchOptions = { person_id: personId, scope, format, living, include_documents: withDocs, remove_notes, remove_testimony }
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

  // lieux pas encore placés : la carte du site ne cherche rien elle-même
  const [unplaced, setUnplaced] = useState(0)
  useEffect(() => {
    if (format !== 'site') return
    const names = placeGroups(data).map((g) => g.name)
    listPlaces(names)
      .then((known) => setUnplaced(names.length - known.filter((p) => p.lat != null || p.status === 'introuvable').length))
      .catch(() => setUnplaced(0))
  }, [data, format])

  const removed = summary ? removedText(summary, removal, format) : ''
  const n = (count: number | undefined) => (count === undefined ? '' : ` (${count} personne${count > 1 ? 's' : ''})`)
  const check = (field: keyof Removal, checked: boolean, label: string, help: ReactNode) => (
    <label className={checked ? 'merge-choice on' : 'merge-choice'}>
      <input type="checkbox" checked={checked} onChange={(e) => setRemoval({ ...removal, [field]: e.target.checked })} />
      <span>
        <strong>{label}</strong>{'\u00a0'}: {help}
      </span>
    </label>
  )

  return (
    <>
      <TopAppBar title="Exporter ou partager" backTo={`/arbre/${data.tree.id}/sauvegarde`} />
      <main className="page narrow branch-page">
        <p className="supporting-text">Prépare un fichier à envoyer ou à mettre en ligne. Votre arbre ne change pas.</p>

        <fieldset className="quality-picker">
          <legend className="section-title">Pour quel usage ?</legend>
          {(Object.keys(FORMATS) as BranchFormat[]).map((f) => (
            <label key={f} className={format === f ? 'merge-choice on' : 'merge-choice'}>
              <input type="radio" name="format" checked={format === f} onChange={() => setFormat(f)} />
              <span>
                <strong>{FORMATS[f].label}</strong>{'\u00a0'}: {FORMATS[f].help}
              </span>
            </label>
          ))}
        </fieldset>

        <fieldset className="quality-picker">
          <legend className="section-title">Quelles personnes ?</legend>
          <label className={whole ? 'merge-choice on' : 'merge-choice'}>
            <input type="radio" name="whole" checked={whole} onChange={() => setWhole(true)} />
            <span><strong>Tout l’arbre</strong>{n(data.persons.length)}</span>
          </label>
          <label className={whole ? 'merge-choice' : 'merge-choice on'}>
            <input type="radio" name="whole" checked={!whole} onChange={() => setWhole(false)} />
            <span><strong>Une partie</strong>{'\u00a0'}: une branche, à partir d’une personne.</span>
          </label>
        </fieldset>

        {!whole && (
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
            <PersonSearch
              placeholder={person ? 'Choisir quelqu’un d’autre' : undefined}
              onPick={(id) => setParams((p) => { p.set('p', id); return p }, { replace: true })}
            />
          </section>
        )}

        {!whole && person && (
          <fieldset className="quality-picker">
            <legend className="section-title">Quelle branche ?</legend>
            {(Object.keys(SCOPES) as BranchScope[]).map((s) => (
              <label key={s} className={part === s ? 'merge-choice on' : 'merge-choice'}>
                <input type="radio" name="scope" checked={part === s} onChange={() => setPart(s)} />
                <span>
                  <strong>{SCOPES[s].label}</strong>
                  {fresh && n(summary?.counts[s])}{'\u00a0'}: {SCOPES[s].help}
                </span>
              </label>
            ))}
            <p className="supporting-text">Pour un seul côté de la famille, partez du père ou de la mère.</p>
          </fieldset>
        )}

        {ready && (
          <>
            <fieldset className="quality-picker">
              <legend className="section-title">À retirer du fichier</legend>
              {check('details', removal.details, 'Les détails des personnes vivantes', 'dates, lieux, métier, notes, photos, et les documents qui les concernent.')}
              {removal.details && format !== 'zip' &&
                check('names', hidesNames(removal, format), 'Leur nom aussi', 'elles deviennent « Personne vivante ». Conseillé si le fichier va sur un site public comme Geneanet.')}
              {check('notes', removal.notes, 'Les notes', '« Son histoire », les notes des sources et les phrases des personnes remarquables. Elles peuvent parler de personnes vivantes.')}
              {check('testimony', removal.testimony, 'Les témoignages de la famille', 'les sources de ce type, avec le nom de ceux qui ont témoigné.')}
              {!removal.details && (
                <p className="supporting-text">Les dates, lieux et notes des personnes vivantes peuvent partir. Demandez-leur d’abord leur accord.</p>
              )}
            </fieldset>

            <section className="settings-block stretch">
              {format !== 'gedcom' && (
                <label className="switch-row">
                  <span>Joindre les photos et documents</span>
                  <input type="checkbox" role="switch" className="switch" checked={withDocs} onChange={(e) => setWithDocs(e.target.checked)} />
                </label>
              )}
              {format === 'site' && unplaced > 0 && (
                <p className="supporting-text">
                  {unplaced === 1 ? 'Un lieu n’est' : `${unplaced} lieux ne sont`} pas encore sur la carte. Ouvrez une fois la{' '}
                  <Link to={`/arbre/${data.tree.id}/carte`}>Carte</Link> avec Internet pour {unplaced === 1 ? 'le' : 'les'} placer :{' '}
                  {unplaced === 1 ? 'il sera' : 'ils seront'} aussi sur la carte du site.
                </p>
              )}
              <div aria-live="polite">
                {summary && fresh && (
                  <>
                    <p className="branch-total">
                      <strong>{summary.name}</strong>{'\u00a0'}: {contents(summary)}.
                      {summary.bytes > MAIL_LIMIT && ' C’est trop lourd pour la plupart des e-mails : utilisez une clé USB ou un dossier partagé, ou envoyez sans les documents.'}
                    </p>
                    <p className="branch-total">{removed ? <><strong>Retiré</strong>{'\u00a0'}: {removed}.</> : 'Rien n’est retiré de ces fiches.'}</p>
                  </>
                )}
              </div>
              <p className="supporting-text">Vos notes personnelles et vos recherches en cours ne partent jamais.</p>
              <div className="branch-actions">
                {isMobile && (
                  <button className="primary" disabled={busy || !fresh} onClick={() => send(true)}>
                    <Icon name="share" />
                    {busy ? 'Préparation…' : 'Partager…'}
                  </button>
                )}
                <button className={isMobile ? 'tonal' : 'primary'} disabled={busy || !fresh} onClick={() => send(false)}>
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
