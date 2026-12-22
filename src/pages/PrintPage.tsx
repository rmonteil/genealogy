import { useDeferredValue, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import Icon from '../components/Icon'
import MosaicPreview from '../components/print/MosaicPreview'
import PersonSearch from '../components/PersonSearch'
import TopAppBar from '../components/TopAppBar'
import { useUi } from '../components/ui'
import { isMobile } from '../lib/api'
import { MOIS } from '../lib/dates'
import { fullName } from '../lib/family'
import { buildMosaic, defaultSize, length, mosaicSizes, READABLE_CARD, type Orientation } from '../lib/mosaic'
import { openPdf, saveSvgPdf, shareSvgPdf } from '../lib/pdf'
import { getTreeArrangement, type TreeArrangement } from '../lib/preferences'
import { personTarget } from '../lib/personShortcuts'
import { canUseDates, PRINT_SCOPES, printLayouts, usesAncestors, usesDescendants, type PrintScope } from '../lib/printScope'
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
const ORIENTATIONS: Array<{ value: Orientation; label: string }> = [
  { value: 'auto', label: 'Au mieux' },
  { value: 'portrait', label: 'Debout' },
  { value: 'landscape', label: 'Couchées' },
]
const ARRANGEMENTS: Array<{ value: TreeArrangement; label: string }> = [
  { value: 'generations', label: 'Générations' },
  { value: 'dates', label: 'Dates' },
]
/** générations proposées d'emblée : un arbre lisible sur quelques feuilles */
const GENERATIONS = 4

function Segmented<T extends string>({ label, options, value, onChange }: {
  label: string
  options: Array<{ value: T; label: string; title?: string }>
  value: T
  onChange: (v: T) => void
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={o.value === value} className={o.value === value ? 'on' : ''} title={o.title} onClick={() => onChange(o.value)}>
          {o.value === value && <Icon name="check" size={18} />}
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Impression de l'arbre ou d'une branche en PDF : sur des feuilles A4 à assembler, ou sur une seule feuille, du A4 au A0. */
export default function PrintPage() {
  const { data, index } = useTree()
  const { snackbar } = useUi()
  const [params, setParams] = useSearchParams()
  const requested = params.get('p')
  const focusId =
    (requested && index.byId.has(requested) && requested) ||
    (data.tree.root_person_id && index.byId.has(data.tree.root_person_id) && data.tree.root_person_id) ||
    data.persons[0]?.id
  const focus = focusId ? index.byId.get(focusId) : undefined

  const [scope, setScope] = useState<PrintScope>('ancetres')
  const [ancestors, setAncestors] = useState(GENERATIONS)
  const [descendants, setDescendants] = useState(GENERATIONS)
  const [arrangement, setArrangement] = useState<TreeArrangement>(getTreeArrangement)
  /** grand arbre coupé en groupes numérotés (beaucoup moins de feuilles) */
  const [grouped, setGrouped] = useState(true)
  const [several, setSeveral] = useState(true)
  const [orientation, setOrientation] = useState<Orientation>('auto')
  /** taille choisie avec « moins / plus de feuilles » (largeur d'une carte) ; oubliée quand l'arbre à imprimer change */
  const [wanted, setWanted] = useState<{ key: string; card: number } | null>(null)
  const [withPlan, setWithPlan] = useState(true)
  const [paper, setPaper] = useState<PaperSize>('A4')
  const [title, setTitle] = useState(data.tree.name)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState<string | null>(null)

  const layouts = useMemo(
    () => (focusId ? printLayouts(index, focusId, { scope, ancestors, descendants, arrangement }) : null),
    [index, focusId, scope, ancestors, descendants, arrangement],
  )
  const layout = layouts ? ((grouped && layouts.grouped) || layouts.plain) : null
  const shownTitle = useDeferredValue(title.trim() || data.tree.name)
  const words = useMemo(() => {
    const now = new Date()
    const kind = PRINT_SCOPES[scope].subtitle
    return {
      title: shownTitle,
      subtitle: focus && kind ? `${kind} ${fullName(focus)}` : '',
      footer: `Imprimé le ${now.getDate() === 1 ? '1er' : now.getDate()} ${MOIS[now.getMonth()]} ${now.getFullYear()}`,
    }
  }, [shownTitle, scope, focus])

  const sizes = useMemo(() => (layout && several ? mosaicSizes(layout, words, orientation) : []), [layout, several, words, orientation])
  const sizeKey = `${focusId}|${scope}|${ancestors}|${descendants}|${arrangement}|${grouped}`
  const picked = wanted?.key === sizeKey ? sizes.findLastIndex((s) => s.cardWidthMm <= wanted.card + 0.01) : -1
  const sizeAt = wanted?.key === sizeKey ? Math.max(0, picked) : defaultSize(sizes)
  const size = sizes[sizeAt]
  const mosaic = useMemo(() => (layout && size ? buildMosaic(layout, index, size, words) : null), [layout, index, size, words])
  const single = useMemo(() => (layout && !several ? treeToSvg(layout, index, { ...words, paper }) : null), [layout, several, index, words, paper])
  const singleUrl = useMemo(() => (single ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(single.svg)}` : ''), [single])

  const cardWidth = mosaic?.size.cardWidthMm ?? single?.cardWidthMm ?? Infinity
  const tooSmall = cardWidth < READABLE_CARD
  const biggerPaper = single && tooSmall ? papers.find((p) => PAPERS[p][0] > PAPERS[paper][0] && cardWidth * (PAPERS[p][0] / PAPERS[paper][0]) >= READABLE_CARD) : undefined
  const readableSize = sizes.find((s) => s.cardWidthMm >= READABLE_CARD)
  // une génération de moins que ce qui est vraiment dessiné (« toutes » n'a pas de nombre)
  const highest = layout ? -layout.nodes.reduce((m, n) => Math.min(m, n.generation), 0) : 0
  const lowest = layout ? layout.nodes.reduce((m, n) => Math.max(m, n.generation), 0) : 0
  const resize = (to: number) => setWanted({ key: sizeKey, card: sizes[to].cardWidthMm })
  /** pages du PDF : le plan d'abord, il sort en premier de l'imprimante */
  const pageCount = mosaic ? mosaic.count + (mosaic.plan && withPlan ? 1 : 0) : 1

  async function output(share: boolean) {
    const pages = mosaic
      ? [...(mosaic.plan && withPlan ? [mosaic.plan] : []), ...Array.from({ length: mosaic.count }, (_, i) => mosaic.sheet(i + 1))]
      : single ? [single.svg] : []
    if (!pages.length) return
    const name = `${words.title} - ${mosaic ? `${mosaic.count} feuille${mosaic.count > 1 ? 's' : ''} A4` : paper}`
    setBusy(true)
    setSaved(null)
    try {
      if (share) return await shareSvgPdf(pages, name)
      const dest = await saveSvgPdf(pages, name, 'Enregistrer l’arbre à imprimer')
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

  if (!focus || !layout) {
    return (
      <>
        <TopAppBar title="Imprimer l’arbre" backTo={`/arbre/${data.tree.id}/decouvrir`} />
        <main className="page narrow">
          <p className="supporting-text">Ajoutez une personne à l’arbre pour pouvoir l’imprimer.</p>
        </main>
      </>
    )
  }

  return (
    <>
      <TopAppBar title="Imprimer l’arbre" backTo={`/arbre/${data.tree.id}/decouvrir`} />
      <main className="page print-page">
        <aside className="print-options">
          <div className="field">
            <span>À partir de</span>
            <strong className="print-focus" {...personTarget(focus.id)}>{fullName(focus)}</strong>
            <PersonSearch placeholder="Choisir quelqu’un d’autre" onPick={(id) => setParams({ p: id }, { replace: true })} />
          </div>
          <fieldset className="quality-picker">
            <legend>Que faut-il imprimer ?</legend>
            {(Object.keys(PRINT_SCOPES) as PrintScope[]).map((s) => (
              <label key={s} className={scope === s ? 'merge-choice on' : 'merge-choice'}>
                <input type="radio" name="scope" checked={scope === s} onChange={() => setScope(s)} />
                <span>
                  <strong>{PRINT_SCOPES[s].label}</strong>{'\u00a0'}: {PRINT_SCOPES[s].help}
                </span>
              </label>
            ))}
          </fieldset>
          {usesAncestors(scope) && (
            <label className="field">
              <span>Jusqu’où remonter ?</span>
              <select value={ancestors} onChange={(e) => setAncestors(Number(e.target.value))}>
                <option value={1}>Parents</option>
                <option value={2}>Grands-parents</option>
                <option value={3}>Arrière-grands-parents</option>
                {[4, 5, 6, 7, 8, 9, 10].map((n) => <option key={n} value={n}>{n} générations</option>)}
                <option value={Infinity}>Toutes les générations</option>
              </select>
            </label>
          )}
          {usesDescendants(scope) && (
            <label className="field">
              <span>Jusqu’où descendre ?</span>
              <select value={descendants} onChange={(e) => setDescendants(Number(e.target.value))}>
                <option value={1}>Enfants</option>
                <option value={2}>Petits-enfants</option>
                <option value={3}>Arrière-petits-enfants</option>
                {[4, 5, 6].map((n) => <option key={n} value={n}>{n} générations</option>)}
                <option value={Infinity}>Toutes les générations</option>
              </select>
            </label>
          )}
          {canUseDates(scope) && (
            <div className="field">
              <span>Ranger l’arbre par</span>
              <Segmented label="Ranger l’arbre par" options={ARRANGEMENTS} value={arrangement} onChange={setArrangement} />
              {arrangement === 'dates' && !layout.scale && (
                <small className="supporting-text">Aucune date dans cette famille : l’arbre reste rangé par générations.</small>
              )}
            </div>
          )}
          {layouts?.grouped && (
            <div className="field">
              <span>Disposition</span>
              <Segmented
                label="Disposition"
                options={[{ value: 'groupes', label: 'En groupes' }, { value: 'tenant', label: 'D’un seul tenant' }]}
                value={grouped ? 'groupes' : 'tenant'}
                onChange={(v) => setGrouped(v === 'groupes')}
              />
              <small className="supporting-text">
                {grouped
                  ? `Un arbre aussi grand serait surtout très long. Il est coupé en ${layouts.grouped.titles!.length} groupes numérotés : «\u00a0suite : groupe 5\u00a0» sur une carte dit où la famille continue.`
                  : 'Toutes les générations se suivent sans coupure, mais il faut beaucoup plus de feuilles.'}
              </small>
            </div>
          )}
          <label className="field">
            <span>Titre</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <div className="field">
            <span>Imprimer sur</span>
            <Segmented
              label="Imprimer sur"
              options={[{ value: 'a4', label: 'Feuilles A4' }, { value: 'une', label: 'Une affiche' }]}
              value={several ? 'a4' : 'une'}
              onChange={(v) => setSeveral(v === 'a4')}
            />
            <small className="supporting-text">
              {several ? 'Des feuilles ordinaires, à coller ensemble pour faire un grand arbre.' : 'Une seule feuille, chez vous ou chez un imprimeur.'}
            </small>
          </div>
          {mosaic && (
            <>
              <div className="field">
                <span>Taille de l’arbre</span>
                <div className="print-size">
                  <button className="tonal" onClick={() => resize(sizeAt - 1)} disabled={sizeAt <= 0} title="Arbre plus petit, moins de feuilles">
                    <Icon name="zoom-out" />
                    Plus petit
                  </button>
                  <button className="tonal" onClick={() => resize(sizeAt + 1)} disabled={sizeAt >= sizes.length - 1} title="Arbre plus grand, plus de feuilles">
                    <Icon name="zoom-in" />
                    Plus grand
                  </button>
                </div>
                <p className="print-total" aria-live="polite">
                  <strong>{mosaic.count} feuille{mosaic.count > 1 ? 's' : ''} A4</strong> pour {layout.persons.toLocaleString('fr')} personne{layout.persons > 1 ? 's' : ''}.{' '}
                  {mosaic.count > 1 ? 'Une fois assemblé' : 'Dimensions'}{'\u00a0'}: {length(mosaic.width)} de large, {length(mosaic.height)} de haut.
                </p>
              </div>
              <div className="field">
                <span>Sens des feuilles</span>
                <Segmented label="Sens des feuilles" options={ORIENTATIONS} value={orientation} onChange={setOrientation} />
              </div>
              {mosaic.plan && (
                <label className="switch-row">
                  <span>Ajouter une feuille « Plan d’assemblage »</span>
                  <input type="checkbox" role="switch" className="switch" checked={withPlan} onChange={(e) => setWithPlan(e.target.checked)} />
                </label>
              )}
            </>
          )}
          {single && (
            <div className="field">
              <span>Format du papier</span>
              <Segmented label="Format du papier" options={papers.map((p) => ({ value: p, label: p, title: paperHint[p] }))} value={paper} onChange={setPaper} />
              <small className="supporting-text">
                {paperHint[paper]}, {PAPERS[paper][0]} × {PAPERS[paper][1]} mm, {single.landscape ? 'à l’italienne' : 'à la française'}
              </small>
            </div>
          )}
          {tooSmall && (
            <div className="banner print-warning">
              <Icon name="info" />
              <div className="stack">
                <p>Les noms seront très petits.</p>
                {/* la correction en un clic plutôt qu'un conseil à appliquer soi-même */}
                <div className="settings-actions">
                  {mosaic && readableSize && (
                    <button className="tonal" onClick={() => resize(sizes.indexOf(readableSize))}>
                      Agrandir (environ {readableSize.cols * readableSize.rows} feuilles)
                    </button>
                  )}
                  {biggerPaper && (
                    <button className="tonal" onClick={() => setPaper(biggerPaper)}>
                      Passer en {biggerPaper}
                    </button>
                  )}
                  {usesAncestors(scope) && highest > 1 && (
                    <button className="tonal" onClick={() => setAncestors(highest - 1)}>
                      Une génération d’ancêtres de moins
                    </button>
                  )}
                  {usesDescendants(scope) && lowest > 1 && (
                    <button className="tonal" onClick={() => setDescendants(lowest - 1)}>
                      Une génération de descendants de moins
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
          <div className="print-actions">
            {isMobile && (
              <button className="primary" onClick={() => output(true)} disabled={busy}>
                <Icon name="share" />
                {busy ? 'Création du PDF…' : 'Imprimer ou partager…'}
              </button>
            )}
            <button className={isMobile ? 'tonal' : 'primary'} onClick={() => output(false)} disabled={busy}>
              <Icon name="print" />
              {busy ? 'Création du PDF…' : `Enregistrer en PDF (${pageCount} page${pageCount > 1 ? 's' : ''})`}
            </button>
            {saved && !isMobile && (
              <button className="tonal" onClick={() => openPdf(saved).catch((e: Error) => snackbar(e.message))}>
                <Icon name="open" />
                Ouvrir le PDF pour l’imprimer
              </button>
            )}
          </div>
          <p className="supporting-text">
            {mosaic
              ? 'Au moment d’imprimer le PDF, choisissez « Taille réelle » (ou 100 %) et une seule face, pour que les feuilles se raccordent.'
              : 'Le PDF s’imprime chez vous (A4, A3) ou chez un imprimeur ou une boutique de reprographie pour les grands formats.'}
          </p>
        </aside>
        <section className="print-preview" aria-label="Aperçu avant impression">
          {mosaic && <MosaicPreview mosaic={mosaic} />}
          {single && (
            <img
              src={singleUrl}
              alt="Aperçu de l’arbre à imprimer"
              style={{ aspectRatio: `${single.widthMm} / ${single.heightMm}` }}
              className={single.landscape ? 'landscape' : 'portrait'}
            />
          )}
        </section>
      </main>
    </>
  )
}
