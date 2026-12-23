import { useEffect, useState } from 'react'
import { useChanged } from '../lib/dialogs'
import { inseeAccount, inseeConfirmCode, inseeForgetAccount, inseeRequestCode, openLink, searchInseeDeaths } from '../lib/api'
import { formatDate } from '../lib/dates'
import { fullName } from '../lib/family'
import { looksLike, NEEDS_ACCOUNT, proposeChanges, queryFor, valuesFor, type InseeAccount, type InseeDeath, type InseeQuery, type ProposedChange } from '../lib/insee'
import type { Person, PersonInput } from '../lib/types'
import Icon from './Icon'
import Modal, { useUnsaved } from './Modal'

interface Props {
  person: Person
  onClose: () => void
  /** passe les valeurs retenues à l'aperçu de l'historique, qui les enregistre si on valide */
  onApply: (values: Partial<PersonInput>, label: string) => Promise<void>
}

/**
 * Chercher la personne dans le fichier des décès de l'INSEE, choisir le bon acte,
 * puis voir et cocher les changements avant de les enregistrer.
 */
export default function InseeSearchDialog({ person, onClose, onApply }: Props) {
  const [q, setQ] = useState<InseeQuery>(() => queryFor(person))
  const [results, setResults] = useState<InseeDeath[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [chosen, setChosen] = useState<InseeDeath | null>(null)
  const [account, setAccount] = useState<InseeAccount | null>(null)
  const [needsAccount, setNeedsAccount] = useState(false)

  async function search() {
    setBusy(true)
    setError(null)
    setNeedsAccount(false)
    try {
      const r = await searchInseeDeaths(q)
      // les résultats qui ressemblent à la fiche d'abord
      setResults([...r].sort((a, b) => Number(looksLike(person, b)) - Number(looksLike(person, a))))
    } catch (e) {
      const msg = (e as Error).message
      if (msg.startsWith(NEEDS_ACCOUNT)) {
        setNeedsAccount(true)
        setAccount(null)
        setError(msg.slice(NEEDS_ACCOUNT.length))
      } else setError(msg)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    inseeAccount().then(setAccount).catch(() => {})
    if (q.last_name) void search()
    // première recherche automatique avec ce que la fiche sait déjà
  }, [])

  if (chosen) {
    return <ReviewChanges person={person} record={chosen} onBack={() => setChosen(null)} onClose={onClose} onApply={onApply} />
  }

  const set = <K extends keyof InseeQuery>(k: K, v: InseeQuery[K]) => setQ((old) => ({ ...old, [k]: v }))

  return (
    <Modal title={`Chercher le décès de ${fullName(person)}`} onClose={onClose} wide>
      <p className="supporting-text">
        Le fichier des décès de l’INSEE recense les personnes mortes en France depuis 1970. C’est une base publique et gratuite :
        la recherche se fait sur Internet, rien n’est envoyé d’autre que les champs ci-dessous.
      </p>
      <form
        className="insee-form"
        onSubmit={(e) => {
          e.preventDefault()
          void search()
        }}
      >
        <label className="field">
          <span>Nom de naissance</span>
          <input value={q.last_name} onChange={(e) => set('last_name', e.target.value)} required />
        </label>
        <label className="field">
          <span>Prénom</span>
          <input value={q.first_names} onChange={(e) => set('first_names', e.target.value)} />
        </label>
        <label className="field">
          <span>Année de naissance (± 2 ans)</span>
          <input
            inputMode="numeric"
            value={q.birth_year ?? ''}
            onChange={(e) => set('birth_year', /^\d{4}$/.test(e.target.value) ? Number(e.target.value) : e.target.value ? q.birth_year : null)}
            placeholder="ex. 1910"
          />
        </label>
        <label className="field">
          <span>Commune de naissance</span>
          <input value={q.birth_place} onChange={(e) => set('birth_place', e.target.value)} />
        </label>
        <label className="switch-row">
          <input type="checkbox" role="switch" className="switch" checked={q.fuzzy} onChange={(e) => set('fuzzy', e.target.checked)} />
          <span>Accepter les orthographes voisines</span>
        </label>
        <div className="form-actions">
          <button className="primary" type="submit" disabled={busy || !q.last_name.trim()}>
            <Icon name="search" />
            {busy ? 'Recherche…' : 'Chercher'}
          </button>
        </div>
      </form>

      {error && <p className="error-text" role="alert">{error}</p>}
      {needsAccount && (
        <SignUp
          onDone={(a) => {
            setAccount(a)
            void search()
          }}
        />
      )}
      {account && (
        <p className="supporting-text">
          Inscrit avec {account.email}.{' '}
          <button
            className="text"
            onClick={async () => {
              await inseeForgetAccount()
              setAccount(null)
            }}
          >
            Oublier cette inscription
          </button>
        </p>
      )}
      {results && !error && (
        <section aria-live="polite">
          <h3 className="section-title">
            {results.length === 0 ? 'Aucun résultat' : results.length === 1 ? '1 résultat' : `${results.length} résultats`}
          </h3>
          {results.length === 0 && (
            <p className="supporting-text">Essayez sans la commune ou sans l’année, ou avec les orthographes voisines.</p>
          )}
          <ul className="list">
            {results.map((r) => (
              <li key={r.id}>
                <button className={looksLike(person, r) ? 'list-item on' : 'list-item'} onClick={() => setChosen(r)}>
                  <span className="text">
                    <span className="headline">
                      {r.first_names} {r.last_name}
                    </span>
                    <span className="supporting">
                      Né{r.sex === 'F' ? 'e' : ''} le {formatDate(r.birth_date) || '?'}
                      {r.birth_place && ` à ${r.birth_place}`}
                    </span>
                    <span className="supporting">
                      Décédé{r.sex === 'F' ? 'e' : ''} le {formatDate(r.death_date) || '?'}
                      {r.death_place && ` à ${r.death_place}`}
                      {r.age != null && `, à ${r.age} ans`}
                    </span>
                  </span>
                  <span className="trailing">C’est lui{r.sex === 'F' ? ' / elle' : ''} ›</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Modal>
  )
}

function ReviewChanges({
  person,
  record,
  onBack,
  onClose,
  onApply,
}: {
  person: Person
  record: InseeDeath
  onBack: () => void
  onClose: () => void
  onApply: Props['onApply']
}) {
  const [changes] = useState<ProposedChange[]>(() => proposeChanges(person, record))
  const [kept, setKept] = useState<Set<number>>(() => new Set(changes.flatMap((c, i) => (c.suggested ? [i] : []))))
  const unsaved = useChanged([...kept].sort())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function apply() {
    setBusy(true)
    setError(null)
    try {
      const picked = changes.filter((_, i) => kept.has(i))
      await onApply(valuesFor(person, picked), `Fichier des décès INSEE : ${fullName(person)}`)
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Modal title="Choisir ce qu’il faut reprendre" onClose={onClose} wide unsaved={unsaved}>
      <p className="supporting-text">
        Voici ce que l’acte de décès de {record.first_names} {record.last_name} changerait sur la fiche de {fullName(person)}. Décochez ce
        que vous ne voulez pas garder. Vous verrez ensuite l’aperçu final avant d’enregistrer, et vous pourrez toujours annuler.
      </p>
      <button className="text" onClick={() => openLink(record.url)}>
        <Icon name="open" size={18} />
        Voir l’acte sur deces.matchid.io
      </button>
      {changes.length === 0 ? (
        <p className="notice">La fiche contient déjà toutes ces informations.</p>
      ) : (
        <ul className="insee-changes">
          {changes.map((c, i) => (
            <li key={c.field}>
              <label className="change-row">
                <input
                  type="checkbox"
                  checked={kept.has(i)}
                  onChange={(e) => {
                    const next = new Set(kept)
                    if (e.target.checked) next.add(i)
                    else next.delete(i)
                    setKept(next)
                  }}
                />
                <span className="change-text">
                  <span className="headline">{c.label}</span>
                  {c.field === 'notes' ? (
                    <span className="after">{c.after}</span>
                  ) : (
                    <span>
                      <span className="before">{c.before || 'vide'}</span>
                      {' → '}
                      <span className="after">{c.after}</span>
                    </span>
                  )}
                  {!c.suggested && <span className="warning-text">Différent de ce qui est déjà noté : à vérifier.</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="form-actions">
        <button className="text" onClick={onBack}>
          Autre résultat
        </button>
        <button className="primary" onClick={apply} disabled={busy || kept.size === 0}>
          Continuer
        </button>
      </div>
    </Modal>
  )
}

/** Inscription gratuite à matchID : un code arrive par e-mail, puis l'accès est gardé un an. */
function SignUp({ onDone }: { onDone: (a: InseeAccount) => void }) {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  useUnsaved(email !== '' || code !== '')
  const [sent, setSent] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="notice signup">
      <div>
        <strong>Inscription gratuite</strong>
        <p>
          Votre adresse e-mail est envoyée seulement à matchID, le service public qui donne accès au fichier des décès. Il vous envoie un
          code ; l’accès reste ensuite enregistré sur cet ordinateur pendant un an.
        </p>
        {!sent ? (
          <form
            className="inline-form"
            onSubmit={(e) => {
              e.preventDefault()
              void run(async () => setSent(await inseeRequestCode(email)))
            }}
          >
            <label className="field">
              <span>Adresse e-mail</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
            </label>
            <button className="primary" type="submit" disabled={busy || !email.includes('@')}>
              Recevoir le code
            </button>
          </form>
        ) : (
          <>
            <p>{sent}</p>
            <form
              className="inline-form"
              onSubmit={(e) => {
                e.preventDefault()
                void run(async () => onDone(await inseeConfirmCode(email, code)))
              }}
            >
              <label className="field">
                <span>Code reçu par e-mail</span>
                <input value={code} onChange={(e) => setCode(e.target.value)} required autoComplete="one-time-code" />
              </label>
              <button className="primary" type="submit" disabled={busy || !code.trim()}>
                Valider
              </button>
            </form>
            <button className="text" onClick={() => setSent(null)}>
              Changer d’adresse ou renvoyer le code
            </button>
          </>
        )}
        {error && <p className="error-text" role="alert">{error}</p>}
      </div>
    </section>
  )
}
