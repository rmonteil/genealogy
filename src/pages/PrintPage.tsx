import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../components/Icon'
import PersonSearch from '../components/PersonSearch'
import TopAppBar from '../components/TopAppBar'
import { useUi } from '../components/ui'
import { MOIS } from '../lib/dates'
import { fullName } from '../lib/family'
import { computeLayout } from '../lib/layout'
import { openPdf, saveSvgPdf } from '../lib/pdf'
import { PAPERS, treeToSvg, type PaperSize } from '../lib/printTree'
import { useTree } from '../lib/TreeContext'
import '../styles/impression.css'

const papers = Object.keys(PAPERS) as PaperSize[]
const paperHint: Record<PaperSize, string> = {
  A4: 'feuille ordinaire',
  A3: 'deux feuilles A4',
  A2: 'petite affiche',
  A1: 'affiche',
  A0: 'grande affiche',
}

/** Impression de l'arbre en PDF, du A4 à l'affiche A0, à offrir ou à afficher. */
export default function PrintPage() {
  const { data, index } = useTree()
  const { snackbar } = useUi()
  const navigate = useNavigate()
  const treeUrl = `/arbre/${data.tree.id}`
  const defaultFocus = (data.tree.root_person_id && index.byId.has(data.tree.root_person_id) && data.tree.root_person_id) || data.persons[0]?.id
  const [focusId, setFocusId] = useState<string | undefined>(defaultFocus)
  // 3 générations en A3 : les noms restent lisibles sans réglage (audit UX)
  const [ancestors, setAncestors] = useState(3)
  const [descendants, setDescendants] = useState(0)
  const [paper, setPaper] = useState<PaperSize>('A3')
  const [title, setTitle] = useState(data.tree.name)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState<string | null>(null)
  const focus = focusId ? index.byId.get(focusId) : undefined

  const page = useMemo(() => {
    if (!focusId) return null
    const layout = computeLayout(index, focusId, { ancestors, descendants, placeholders: false })
    const now = new Date()
    return treeToSvg(layout, index, {
      title: title.trim() || data.tree.name,
      subtitle: focus ? `${descendants && !ancestors ? 'Descendance' : ancestors && !descendants ? 'Ascendance' : 'Famille'} de ${fullName(focus)}` : '',
      paper,
      footer: `Imprimé le ${now.getDate() === 1 ? '1er' : now.getDate()} ${MOIS[now.getMonth()]} ${now.getFullYear()}`,
    })
  }, [index, focusId, ancestors, descendants, paper, title, focus, data.tree.name])

  const previewUrl = useMemo(() => (page ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(page.svg)}` : ''), [page])
  const tooSmall = page && page.cardWidthMm < 28
  const bigger = page && tooSmall ? papers.find((p) => PAPERS[p][0] > PAPERS[paper][0] && page.cardWidthMm * (PAPERS[p][0] / PAPERS[paper][0]) >= 28) : undefined

  async function save() {
    if (!page || !focus) return
    setBusy(true)
    setSaved(null)
    try {
      const dest = await saveSvgPdf(page.svg, `${title || data.tree.name} - ${paper}`, 'Enregistrer l’arbre à imprimer')
      if (dest) {
        setSaved(dest)
        snackbar('Le PDF est enregistré.')
      }
    } catch (e) {
      snackbar((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <TopAppBar title="Imprimer l’arbre" onBack={() => navigate(`${treeUrl}/decouvrir`)} />
      <main className="page print-page">
        <aside className="print-options">
          <label className="field">
            <span>Titre</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <div className="field">
            <span>Personne au centre</span>
            {focus && <strong className="print-focus">{fullName(focus)}</strong>}
            <PersonSearch onPick={setFocusId} />
          </div>
          <label className="field">
            <span>Ancêtres</span>
            <select value={ancestors} onChange={(e) => setAncestors(Number(e.target.value))}>
              <option value={0}>Aucun</option>
              <option value={1}>Parents</option>
              <option value={2}>Grands-parents</option>
              <option value={3}>Arrière-grands-parents</option>
              {[4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>{n} générations</option>)}
            </select>
          </label>
          <label className="field">
            <span>Descendants</span>
            <select value={descendants} onChange={(e) => setDescendants(Number(e.target.value))}>
              <option value={0}>Aucun</option>
              <option value={1}>Enfants</option>
              <option value={2}>Petits-enfants</option>
              <option value={3}>3 générations</option>
              <option value={4}>4 générations</option>
            </select>
          </label>
          <div className="field">
            <span>Format du papier</span>
            <div className="segmented print-papers" role="radiogroup" aria-label="Format du papier">
              {papers.map((p) => (
                <button key={p} className={p === paper ? 'on' : ''} role="radio" aria-checked={p === paper} onClick={() => setPaper(p)} title={paperHint[p]}>
                  {p === paper && <Icon name="check" size={18} />}
                  {p}
                </button>
              ))}
            </div>
            <small className="supporting-text">
              {paperHint[paper]}, {PAPERS[paper][0]} × {PAPERS[paper][1]} mm{page ? `, ${page.landscape ? 'à l’italienne' : 'à la française'}` : ''}
            </small>
          </div>
          {tooSmall && (
            <div className="banner print-warning">
              <Icon name="info" />
              <div className="stack">
                <p>Les noms seront très petits sur ce format.</p>
                {/* la correction en un clic plutôt qu'un conseil à appliquer soi-même */}
                <div className="settings-actions">
                  {bigger && (
                    <button className="tonal" onClick={() => setPaper(bigger)}>
                      Passer en {bigger}
                    </button>
                  )}
                  {ancestors > 1 && (
                    <button className="tonal" onClick={() => setAncestors(ancestors - 1)}>
                      Une génération de moins
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
          <button className="primary" onClick={save} disabled={!page || busy}>
            <Icon name="print" />
            {busy ? 'Création du PDF…' : 'Enregistrer en PDF'}
          </button>
          {saved && (
            <button className="tonal" onClick={() => openPdf(saved).catch((e: Error) => snackbar(e.message))}>
              <Icon name="open" />
              Ouvrir le PDF
            </button>
          )}
          <p className="supporting-text">
            Le PDF s’imprime chez vous (A4, A3) ou chez un imprimeur ou une boutique de reprographie pour les grands formats.
          </p>
        </aside>
        <section className="print-preview" aria-label="Aperçu de la feuille">
          {page ? (
            <img
              src={previewUrl}
              alt="Aperçu de l’arbre à imprimer"
              style={{ aspectRatio: `${page.widthMm} / ${page.heightMm}` }}
              className={page.landscape ? 'landscape' : 'portrait'}
            />
          ) : (
            <p className="supporting-text">Ajoutez une personne à l’arbre pour pouvoir l’imprimer.</p>
          )}
        </section>
      </main>
    </>
  )
}
