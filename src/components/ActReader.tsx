import LongText from './LongText'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type KeyboardEvent } from 'react'
import { claudeStatus, correctReading, isSite, listDocumentReadings, readDocumentWithClaude, setReadingStatus, translateWithClaude, type DocumentReading, type Zone } from '../lib/api'
import { correctedLayout, lineShape, parseDescription, parseLayout, parseReading, proposals, replaceInReading, translateReading, withTranslation, wordSpan, type Line, type Word } from '../lib/actText'
import { formatWhen } from '../lib/changes'
import { pageLabel } from '../lib/docPages'
import { explain } from '../lib/glossary'
import { inLanguage } from '../lib/language'
import { useTree } from '../lib/TreeContext'
import type { DocumentRow } from '../lib/types'
import { offsetX, useZoomPan } from '../lib/useZoomPan'
import { useChangePreview } from './ChangePreview'
import Icon from './Icon'
import Modal from './Modal'
import { withReading } from './ReadingDialog'
import { useUi } from './ui'

/** Un mot (ou seulement sa ligne) montré des deux côtés. */
interface Spot {
  line: number
  /** rang du mot dans la ligne, -1 pour la ligne entière */
  word: number
}

interface Look {
  contrast: number
  brightness: number
  negative: boolean
  /** quarts de tour vers la droite, puis redressement fin en degrés */
  turns: number
  tilt: number
}
const PLAIN: Look = { contrast: 100, brightness: 100, negative: false, turns: 0, tilt: 0 }
const PRESETS: Array<{ label: string; look: Pick<Look, 'contrast' | 'brightness' | 'negative'> }> = [
  { label: 'Normale', look: { contrast: 100, brightness: 100, negative: false } },
  { label: 'Encre pâle', look: { contrast: 220, brightness: 85, negative: false } },
  { label: 'Page sombre', look: { contrast: 150, brightness: 150, negative: false } },
  { label: 'Blanc sur noir', look: { contrast: 140, brightness: 100, negative: true } },
]

/** Le réglage de l'image est retenu sur cet appareil : il ne change pas le document. */
function useLook(id: string): [Look, (l: Look) => void] {
  const key = `acte.image.${id}`
  const stored = (): Look => {
    try {
      return { ...PLAIN, ...JSON.parse(localStorage.getItem(key) ?? '{}') }
    } catch {
      return PLAIN
    }
  }
  const [look, setLook] = useState(stored)
  // une autre page de l'acte a ses propres réglages
  const [shown, setShown] = useState(id)
  if (shown !== id) {
    setShown(id)
    setLook(stored())
  }
  return [
    look,
    (l) => {
      setLook(l)
      try {
        if (JSON.stringify(l) === JSON.stringify(PLAIN)) localStorage.removeItem(key)
        else localStorage.setItem(key, JSON.stringify(l))
      } catch {
        // stockage plein ou interdit : le réglage vaut pour cette fois
      }
    },
  ]
}

const same = (a: Spot | null, b: Spot | null) => a?.line === b?.line && a?.word === b?.word

/**
 * Lire un acte : l'image d'un côté, le texte de l'autre. Le mot survolé, touché ou choisi au clavier est montré
 * des deux côtés ; quand sa place exacte n'est pas sûre, seule sa ligne l'est (voir docs/LECTURE-ACTES.md).
 */
export default function ActReader({ doc, src, canEdit, translated = false, pages = [], onPage, onClose }: {
  doc: DocumentRow
  src: string
  canEdit: boolean
  /** s'ouvre sur la traduction (ou le français courant) */
  translated?: boolean
  /** les pages du même acte, s'il en a plusieurs (src/lib/docPages.ts) */
  pages?: DocumentRow[]
  onPage?: (id: string) => void
  onClose: () => void
}) {
  const { snackbar } = useUi()
  const { change } = useChangePreview()
  const { reload } = useTree()

  // ---------- textes disponibles ----------
  const [readings, setReadings] = useState<DocumentReading[] | null>(null)
  const [claude, setClaude] = useState(false)
  const [busy, setBusy] = useState<'lecture' | 'traduction' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [tab, setTab] = useState<'acte' | 'francais'>(translated ? 'francais' : 'acte')
  /** traduction de la fiche, pas encore enregistrée */
  const [fresh, setFresh] = useState('')
  useEffect(() => {
    let live = true
    setReadings(null)
    setPicked(null)
    setFresh('')
    setError(null)
    claudeStatus().then((c) => live && setClaude(!!c))
    listDocumentReadings(doc.id)
      .then((l) => live && setReadings(l))
      .catch((e: Error) => {
        if (!live) return
        setReadings([])
        setError(e.message)
      })
    return () => {
      live = false
    }
  }, [doc.id])

  const card = useMemo(() => parseDescription(doc.description), [doc.description])
  const hasCard = card.passages.length > 0
  const reading = picked === 'fiche' ? null : ((readings ?? []).find((r) => r.id === picked) ?? readings?.[0] ?? null)
  const text = useMemo(() => (reading ? parseReading(reading.text) : card), [reading, card])
  const foreign = text.language
  // une lecture sans traduction : celle de la fiche vaut mieux que rien
  const fromCard = !!reading && !text.modern && !!foreign && !!card.modern
  const modern = text.modern || (fromCard ? card.modern : reading ? '' : fresh)
  const lines = useMemo(() => text.passages.flatMap((p) => p.lines), [text])
  const layout = useMemo(() => parseLayout(reading?.layout, lines), [reading, lines])
  const placed = layout.some(Boolean)
  const doubts = useMemo(() => lines.flatMap((l, line) => l.words.flatMap((w, word) => (w.doubt ? [{ line, word }] : []))), [lines])

  // ---------- image ----------
  const scroller = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const [look, setLook] = useLook(doc.id)
  const [tools, setTools] = useState(false)
  const angle = look.turns * 90 + look.tilt
  const rad = (angle * Math.PI) / 180
  const [cos, sin] = [Math.cos(rad), Math.sin(rad)]
  /** image tournée : le rectangle droit qui la contient */
  const box = size && { w: Math.abs(size.w * cos) + Math.abs(size.h * sin), h: Math.abs(size.w * sin) + Math.abs(size.h * cos) }
  const { zoom, zoomRef, zoomAt, show, panHandlers } = useZoomPan(scroller, box?.w, { minZoom: 0.05 })

  /** point de l'image (fractions) vers le dessin tourné (pixels à l'échelle 1) */
  const toBox = ([x, y]: [number, number]): [number, number] => {
    const [dx, dy] = [(x - 0.5) * size!.w, (y - 0.5) * size!.h]
    return [box!.w / 2 + dx * cos - dy * sin, box!.h / 2 + dx * sin + dy * cos]
  }

  const fitWidth = useCallback(() => {
    const el = scroller.current
    if (el && box) show(el.clientWidth / box.w, 0, 0, 0, 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [box?.w, box?.h])
  // au départ, et quand l'image change de sens
  useLayoutEffect(() => {
    fitWidth()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size, look.turns])

  /** Amène une ligne sous les yeux. `closer` : agrandit si l'écriture est trop petite pour être lue. */
  const bringTo = (spot: Spot, closer: boolean) => {
    const el = scroller.current
    const place = layout[spot.line]
    if (!el || !place || !box) return
    const word = lines[spot.line]?.words[spot.word]
    const span = word && wordSpan(place, word)
    const [x1, , x2] = place.at
    const corners = lineShape(place, span ?? undefined).map(toBox)
    const middle = (i: 0 | 1) => (Math.min(...corners.map((c) => c[i])) + Math.max(...corners.map((c) => c[i]))) / 2
    const letters = place.at[4] * size!.h
    const width = (x2 - x1) * size!.w
    let z = zoomRef.current
    if (closer) {
      // la ligne entière si elle reste lisible, sinon des lettres d'au moins 30 px
      const fits = (el.clientWidth * 0.94) / width
      const least = 30 / letters
      const wanted = Math.min(2, Math.max(fits, least))
      if (letters * z < 26 || (width * z > el.clientWidth && fits >= least)) z = wanted
    }
    let cx = middle(0)
    // une ligne qui tient dans la vue reste entière, même quand on suit ses mots
    const all = lineShape(place).map(toBox)
    const [left, right] = [Math.min(...all.map((c) => c[0])), Math.max(...all.map((c) => c[0]))]
    if ((right - left) * z <= el.clientWidth) cx = (left + right) / 2
    else if (!span) cx = left + (el.clientWidth * 0.47) / z
    const cy = middle(1)
    const [mx, my] = [el.clientWidth / 2, el.clientHeight * 0.45]
    if (Math.abs(z - zoomRef.current) > 0.001) show(z, cx, cy, mx, my)
    else
      el.scrollTo({
        left: cx * z + offsetX(el.clientWidth, box.w * z) - mx,
        top: cy * z - my,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      })
  }

  /** La ligne est-elle déjà visible (à peu près) sur l'image ? */
  const visible = (spot: Spot) => {
    const el = scroller.current
    const place = layout[spot.line]
    if (!el || !place || !box) return true
    const word = lines[spot.line]?.words[spot.word]
    const c = lineShape(place, (word && wordSpan(place, word)) ?? undefined).map(toBox)
    const z = zoomRef.current
    const [x, y] = [(c[0][0] + c[2][0]) / 2, (c[0][1] + c[2][1]) / 2]
    const [vx, vy] = [x * z + offsetX(el.clientWidth, box.w * z) - el.scrollLeft, y * z - el.scrollTop]
    return vx > 0 && vx < el.clientWidth && vy > 24 && vy < el.clientHeight - 24
  }

  // ---------- mot montré ----------
  const [chosen, setChosen] = useState<Spot | null>(null)
  const [hover, setHover] = useState<Spot | null>(null)
  const spot = hover ?? chosen
  const pane = useRef<HTMLDivElement>(null)
  const follow = useRef(0)
  useEffect(() => () => clearTimeout(follow.current), [])
  // un autre texte : les rangs ne veulent plus rien dire
  useEffect(() => {
    setChosen(null)
    setHover(null)
  }, [reading?.id, picked])

  const showInText = (s: Spot) =>
{
    const box = pane.current?.getBoundingClientRect()
    const el = pane.current?.querySelector(`[data-line="${s.line}"]${s.word >= 0 ? `[data-word="${s.word}"]` : ''}`)
    if (!box || !el) return
    const r = el.getBoundingClientRect()
    // un mot caché revient au milieu, avec ce qui l'entoure ; une ligne plus haute que la vue, par son début
    if (r.top < box.top || r.bottom > box.bottom) el.scrollIntoView({ block: r.height < box.height ? 'center' : 'start' })
  }

  const choose = (s: Spot, from: 'texte' | 'image') => {
    setChosen(s)
    setHover(null)
    if (from === 'texte') bringTo(s, true)
    // le panneau du mot vient de s'ouvrir et prend de la place : attendre qu'il soit dessiné
    requestAnimationFrame(() => showInText(s))
  }
  const hoverText = (s: Spot | null) => {
    if (same(s, hover)) return
    setHover(s)
    clearTimeout(follow.current)
    // l'image suit la lecture, sans courir après une souris qui ne fait que passer
    if (s && placed) follow.current = window.setTimeout(() => !visible(s) && bringTo(s, false), 250)
  }
  const hoverImage = (s: Spot | null) => {
    if (same(s, hover)) return
    clearTimeout(follow.current)
    setHover(s)
    if (s) showInText(s)
  }

  const spotOf = (target: EventTarget): Spot | null => {
    const el = (target as Element).closest<HTMLElement | SVGElement>('[data-line]')
    return el ? { line: Number(el.dataset.line), word: Number(el.dataset.word ?? -1) } : null
  }
  // seulement quand la souris bouge : une page qui défile dessous ne doit pas changer le mot montré
  const byMouse = (set: (s: Spot | null) => void) => ({
    onPointerMove: (e: PointerEvent) => e.pointerType === 'mouse' && e.buttons === 0 && (e.movementX || e.movementY) && set(spotOf(e.target)),
    onPointerLeave: () => set(null),
  })

  const goLine = (step: number) => {
    const next = chosen ? chosen.line + step : step > 0 ? 0 : lines.length - 1
    if (next >= 0 && next < lines.length) choose({ line: next, word: -1 }, 'texte')
  }
  const goDoubt = () => {
    const at = chosen ? doubts.findIndex((d) => d.line > chosen.line || (d.line === chosen.line && d.word > chosen.word)) : 0
    choose(doubts[Math.max(0, at)], 'texte')
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (e.key === 'ArrowDown') goLine(1)
    else if (e.key === 'ArrowUp') goLine(-1)
    else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && chosen) {
      const word = chosen.word + (e.key === 'ArrowRight' ? 1 : -1)
      if (word < 0 || word >= lines[chosen.line].words.length) return
      choose({ line: chosen.line, word }, 'texte')
    } else return
    e.preventDefault()
  }

  // ---------- actions ----------
  /** Partie de l'image visible en ce moment, en fractions ; rien si toute l'image se voit. */
  const visibleZone = (): Zone | undefined => {
    const el = scroller.current
    if (!el || !box || !size) return undefined
    const z = zoom
    const left = (el.scrollLeft - offsetX(el.clientWidth, box.w * z)) / z
    const top = el.scrollTop / z
    const corners = [[left, top], [left + el.clientWidth / z, top], [left, top + el.clientHeight / z], [left + el.clientWidth / z, top + el.clientHeight / z]]
      .map(([x, y]) => {
        const [dx, dy] = [x - box.w / 2, y - box.h / 2]
        return [(dx * cos + dy * sin) / size.w + 0.5, (-dx * sin + dy * cos) / size.h + 0.5]
      })
    const clip = (v: number) => Math.min(1, Math.max(0, v))
    const [xs, ys] = [corners.map((c) => clip(c[0])), corners.map((c) => clip(c[1]))]
    const [x, y] = [Math.min(...xs), Math.min(...ys)]
    const zone: Zone = [x, y, Math.max(...xs) - x, Math.max(...ys) - y]
    return zone[2] * zone[3] > 0.95 ? undefined : zone
  }

  async function read(zone?: Zone) {
    setBusy('lecture')
    setError(null)
    try {
      const r = await readDocumentWithClaude(doc.id, zone)
      setReadings((old) => [r, ...(old ?? [])])
      setPicked(null)
      await reload()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  /** Garde la traduction dans la fiche du document, par l'aperçu habituel. */
  const keepTranslation = async (translation: string) => {
    const done = await change(
      `Traduction de « ${doc.title || 'Sans titre'} »`,
      [{ op: 'update_document', id: doc.id, values: { description: withTranslation(doc.description, translation) } }],
      { intro: 'La traduction est ajoutée à la fiche du document, à vérifier. La transcription ne change pas.', doneText: 'Traduction ajoutée.' },
    )
    if (done) setFresh('')
  }

  async function translate() {
    setBusy('traduction')
    setError(null)
    try {
      const original = text.passages.map((p) => [p.label && `${p.label} :`, ...p.lines.map((l) => (reading?.text ?? doc.description).slice(l.start, l.end))].filter(Boolean).join('\n')).join('\n\n')
      const translation = await translateWithClaude(doc.title, original)
      if (reading) {
        const next = translateReading(reading.text, translation)
        await correctReading(reading.id, reading.text, next, reading.layout ?? '', `Traduction par Claude de « ${doc.title || 'Sans titre'} »`)
        setReadings((l) => l && l.map((r) => (r.id === reading.id ? { ...r, text: next } : r)))
        await reload()
      } else {
        setFresh(translation)
        setBusy(null)
        await keepTranslation(translation)
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  async function correct(line: number, w: Word, by: string) {
    const sure = proposals(w)
    const label = sure.length === 1 && sure[0] === by ? `Mot confirmé : « ${by} »` : `Mot corrigé : « ${w.text} » devient « ${by} »`
    try {
      if (reading) {
        const next = replaceInReading(reading.text, w, by)
        const places = correctedLayout(layout, line, w, by)
        await correctReading(reading.id, reading.text, next, places, label)
        setReadings((l) => l && l.map((r) => (r.id === reading.id ? { ...r, text: next, layout: places } : r)))
        await reload()
        snackbar('Mot enregistré. Vous pouvez revenir en arrière depuis l’historique.')
      } else {
        // la transcription est dans la fiche du document : même chemin que toute modification de l'arbre
        await change(label, [{ op: 'update_document', id: doc.id, values: { description: replaceInReading(doc.description, w, by) } }], { doneText: 'Mot enregistré.' })
      }
    } catch (e) {
      snackbar((e as Error).message)
    }
  }

  async function toggleVerified() {
    if (!reading) return
    const status = reading.status === 'verifiee' ? 'a-verifier' : 'verifiee'
    try {
      await setReadingStatus(reading.id, status)
      setReadings((l) => l && l.map((r) => (r.id === reading.id ? { ...r, status } : r)))
      snackbar(status === 'verifiee' ? 'Lecture marquée comme relue.' : 'Lecture remise à vérifier.')
      await reload()
    } catch (e) {
      snackbar((e as Error).message)
    }
  }

  const keep = () =>
    reading &&
    change(
      `Lecture de « ${doc.title || 'Sans titre'} »`,
      [{ op: 'update_document', id: doc.id, values: { description: withReading(doc.description, reading.text, reading.status === 'verifiee') } }],
      { intro: 'La lecture est ajoutée à la description du document.', doneText: 'Lecture ajoutée à la description.' },
    )

  const copy = () =>
    navigator.clipboard
      .writeText(tab === 'francais' ? [modern, text.clear].filter(Boolean).join('\n\n') : reading ? reading.text : lines.map((l) => doc.description.slice(l.start, l.end)).join('\n'))
      .then(() => snackbar('Texte copié.'))
      .catch(() => snackbar('Copie impossible.'))

  const word = chosen && lines[chosen.line]?.words[chosen.word]
  const [draft, setDraft] = useState('')
  const place = spot && layout[spot.line]
  const shownWord = spot && lines[spot.line]?.words[spot.word]
  const span = place && shownWord ? wordSpan(place, shownWord) : null
  const points = (shape: Array<[number, number]>) => shape.map(([x, y]) => `${x * size!.w},${y * size!.h}`).join(' ')
  const filter = [
    look.contrast !== 100 && `contrast(${look.contrast}%)`,
    look.brightness !== 100 && `brightness(${look.brightness}%)`,
    look.negative && 'grayscale(1) invert(1)',
  ].filter(Boolean).join(' ')

  const at = pages.findIndex((p) => p.id === doc.id)
  // une correction en cours, ou une lecture par Claude, appartient à la page montrée
  const stay = !!busy || draft !== '' || !!fresh
  let n = -1 // rang de la ligne dans tout l'acte
  return (
    <Modal title={doc.title || 'Acte'} onClose={onClose} full unsaved={draft !== '' || (!!fresh && !reading)} busy={!!busy}>
      <div className="act">
        <section className="act-image" aria-label="Image de l’acte">
          <div className="act-bar">
            <button className="icon-button" onClick={() => zoomAt(zoom / 1.4)} aria-label="Réduire" title="Réduire"><Icon name="zoom-out" /></button>
            <button className="icon-button" onClick={() => zoomAt(zoom * 1.4)} aria-label="Agrandir" title="Agrandir"><Icon name="zoom-in" /></button>
            <button className="icon-button" onClick={fitWidth} aria-label="Toute la largeur" title="Toute la largeur"><Icon name="fit-screen" /></button>
            <button className="icon-button" onClick={() => setLook({ ...look, turns: (look.turns + 1) % 4 })} aria-label="Tourner l’image" title="Tourner l’image"><Icon name="rotate" /></button>
            <button className="tonal" aria-label="Mieux voir l’image" title="Mieux voir l’image" aria-expanded={tools} onClick={() => setTools(!tools)}><Icon name="contrast" /><span className="act-label">Mieux voir</span></button>
          </div>
          {tools && (
            <div className="act-look">
              <div className="chip-row" role="group" aria-label="Aspect de l’image">
                {PRESETS.map((p) => {
                  const on = (['contrast', 'brightness', 'negative'] as const).every((k) => look[k] === p.look[k])
                  return (
                    <button key={p.label} className={on ? 'chip on' : 'chip'} aria-pressed={on} onClick={() => setLook({ ...look, ...p.look })}>{p.label}</button>
                  )
                })}
              </div>
              <label><span>Contraste</span><input type="range" min={50} max={350} step={10} value={look.contrast} onChange={(e) => setLook({ ...look, contrast: Number(e.target.value) })} /></label>
              <label><span>Lumière</span><input type="range" min={40} max={220} step={5} value={look.brightness} onChange={(e) => setLook({ ...look, brightness: Number(e.target.value) })} /></label>
              <label><span>Redresser</span><input type="range" min={-15} max={15} step={0.5} value={look.tilt} onChange={(e) => setLook({ ...look, tilt: Number(e.target.value) })} /></label>
              <p className="supporting-text">
                L’image d’origine n’est pas modifiée.{' '}
                <button className="text" onClick={() => setLook(PLAIN)}><Icon name="undo" />Remettre comme au départ</button>
              </p>
            </div>
          )}
          <div
            className="tree-canvas image-zoom act-canvas"
            ref={scroller}
            tabIndex={0}
            role="region"
            aria-label="Image, à déplacer avec le doigt, la souris ou les flèches"
            {...panHandlers}
          >
            <div style={box ? { width: box.w * zoom, height: box.h * zoom, minWidth: '100%', position: 'relative' } : undefined}>
              <div
                className="act-stage"
                style={
                  size && box
                    ? {
                        width: size.w * zoom,
                        height: size.h * zoom,
                        left: `calc(max(0px, 50% - ${(box.w * zoom) / 2}px) + ${((box.w - size.w) * zoom) / 2}px)`,
                        top: ((box.h - size.h) * zoom) / 2,
                        transform: angle ? `rotate(${angle}deg)` : undefined,
                      }
                    : { visibility: 'hidden' }
                }
              >
                <img
                  src={src}
                  alt={doc.title}
                  draggable={false}
                  style={filter ? { filter } : undefined}
                  onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
                />
                {size && placed && tab === 'acte' && (
                  <svg
                    viewBox={`0 0 ${size.w} ${size.h}`}
                    aria-hidden="true"
                    {...byMouse(hoverImage)}
                    onClick={(e) => {
                      const s = spotOf(e.target)
                      if (s) choose(s, 'image')
                    }}
                  >
                    {place && <polygon className="act-line" points={points(lineShape(place))} />}
                    {place && span && <polygon className="act-word" points={points(lineShape(place, span))} />}
                    {layout.map(
                      (l, i) =>
                        l && (
                          <g key={i}>
                            <polygon className="act-hit" data-line={i} points={points(lineShape(l))} />
                            {lines[i].words.map((w, j) => {
                              const s = wordSpan(l, w)
                              return s && <polygon key={j} className="act-hit" data-line={i} data-word={j} points={points(lineShape(l, s))} />
                            })}
                          </g>
                        ),
                    )}
                  </svg>
                )}
              </div>
            </div>
          </div>
          {at >= 0 && onPage && (
            <div className="act-pages" role="group" aria-label="Pages de l’acte">
              <button className="icon-button" aria-label="Page précédente" title="Page précédente" disabled={stay || at === 0} onClick={() => onPage(pages[at - 1].id)}><Icon name="chevron-left" /></button>
              <span aria-live="polite">{pageLabel(doc)}</span>
              <button className="icon-button" aria-label="Page suivante" title="Page suivante" disabled={stay || at === pages.length - 1} onClick={() => onPage(pages[at + 1].id)}><Icon name="chevron-right" /></button>
            </div>
          )}
        </section>

        <section className="act-side" aria-label="Texte de l’acte">
          <div className="segmented" role="group" aria-label="Texte affiché">
            <button className={tab === 'acte' ? 'on' : ''} aria-pressed={tab === 'acte'} onClick={() => setTab('acte')}>{foreign ? 'Transcription' : 'Texte de l’acte'}</button>
            <button className={tab === 'francais' ? 'on' : ''} aria-pressed={tab === 'francais'} onClick={() => setTab('francais')}>{foreign ? 'Traduction' : 'Français courant'}</button>
          </div>

          <div className="act-scroll" ref={pane}>
            {busy && (
              <p className="reading-wait" role="status">
                <span className="spinner" aria-hidden="true" />
                {busy === 'traduction' ? 'Claude traduit la transcription… cela peut prendre une minute.' : 'Claude lit l’acte et repère chaque ligne… cela peut prendre quelques minutes.'}
              </p>
            )}
            {error && <p className="error-text" role="alert">{error}</p>}
            {readings && (reading || hasCard) && (
              <p className="reading-meta">
                {(reading || /à vérifier/i.test(doc.description)) && !(tab === 'francais' && foreign && !modern) && (
                  /* relire l'original ne dit rien de la traduction */
                  <span className={reading?.status === 'verifiee' && !(tab === 'francais' && foreign) ? 'reading-badge ok' : 'reading-badge'}>
                    {reading?.status === 'verifiee' && !(tab === 'francais' && foreign) ? 'Relu sur l’original' : 'À vérifier'}
                  </span>
                )}
                {foreign && <span>Acte {inLanguage(foreign)}</span>}
                {readings.length + (hasCard ? 1 : 0) > 1 ? (
                  <label className="reading-pick">
                    <span className="visually-hidden">Texte affiché</span>
                    <select value={reading?.id ?? 'fiche'} onChange={(e) => setPicked(e.target.value)}>
                      {readings.map((r) => <option key={r.id} value={r.id}>Lu par {r.tool} {formatWhen(r.created_at)}</option>)}
                      {hasCard && <option value="fiche">Transcription de la fiche</option>}
                    </select>
                  </label>
                ) : reading ? (
                  <span>Lu par {reading.tool} {formatWhen(reading.created_at)}</span>
                ) : (
                  <span>Transcription de la fiche</span>
                )}
              </p>
            )}

            {tab === 'acte' ? (
              <>
                {lines.length > 0 && (
                  <div className="act-text" tabIndex={0} role="group" aria-label="Texte de l’acte, flèches pour avancer" onKeyDown={onKey} {...byMouse(hoverText)}
                    onClick={(e) => {
                      const s = spotOf(e.target)
                      if (s) choose(s, 'texte')
                    }}
                  >
                    {text.passages.map((p, i) => (
                      <div key={i}>
                        {p.label && <h3>{p.label}</h3>}
                        {p.lines.map((l) => {
                          n++
                          return <TextLine key={l.start} line={l} index={n} spot={spot?.line === n ? spot : null} whole={placed || spot?.word === -1} />
                        })}
                      </div>
                    ))}
                  </div>
                )}
                {!placed && readings && !busy && (lines.length > 0 || !claude) && (
                  <p className="supporting-text">
                    {lines.length === 0
                      ? isSite ? 'Pas de transcription pour ce document.' : 'Pas encore de transcription. Sur un ordinateur où Claude Code est installé, l’application peut en proposer une.'
                      : claude && canEdit
                        ? 'Ce texte n’est pas encore relié à l’image. Faites lire l’acte par Claude pour voir chaque ligne des deux côtés.'
                        : 'Ce texte n’est pas relié à l’image : les lignes ne peuvent pas être montrées des deux côtés.'}
                  </p>
                )}
                {lines.length === 0 && claude && canEdit && readings && !busy && (
                  <p className="supporting-text">Claude transcrit l’acte mot à mot, puis le réécrit en français d’aujourd’hui. S’il est dans une autre langue, il le traduit.</p>
                )}
              </>
            ) : modern || (text.clear && !foreign) ? (
              <div className="act-modern">
                {modern && <LongText text={modern} />}
                {text.clear && <><h3>En résumé</h3><LongText text={text.clear} /></>}
                <p className="supporting-text">
                  {foreign ? `Traduit par Claude d’après la transcription${fromCard ? ' de la fiche' : ''}` : 'Écrit par Claude d’après sa lecture'} : en cas de doute, c’est l’acte qui compte.
                </p>
              </div>
            ) : (
              readings && !busy && (
                <p className="supporting-text">
                  {foreign
                    ? claude && canEdit
                      ? 'Pas encore de traduction. Claude peut traduire la transcription, sans relire l’image et sans changer la transcription.'
                      : isSite ? 'Pas de traduction pour ce document.' : 'Pas encore de traduction. Sur un ordinateur où Claude Code est installé, l’application peut en proposer une.'
                    : claude && canEdit
                      ? 'Pas encore de version en français courant. Claude l’écrit en même temps qu’il lit l’acte, et traduit les actes en latin, en italien ou dans une autre langue.'
                      : 'Pas de version en français courant pour ce document.'}
                </p>
              )
            )}
            {tab === 'francais' && text.clear && foreign && !modern && (
              <div className="act-modern"><h3>En résumé</h3><LongText text={text.clear} /></div>
            )}
            {foreign && !busy && readings && claude && canEdit && !text.modern && !fromCard && (
              <div className="act-actions">
                {fresh && !reading ? (
                  <button className="primary" onClick={() => keepTranslation(fresh)}><Icon name="save" />Ajouter la traduction à la fiche</button>
                ) : (
                  <button className="primary" onClick={() => { setTab('francais'); void translate() }}><Icon name="translate" />Traduire en français avec Claude</button>
                )}
              </div>
            )}

            {claude && canEdit && !busy && readings && (
              <div className="act-actions">
                <button className={reading?.layout || foreign ? 'text' : 'primary'} onClick={() => read()}>
                  <Icon name="book" />
                  {reading ? 'Relire avec Claude' : 'Lire l’acte avec Claude'}
                </button>
                <button className="text" onClick={() => read(visibleZone())}>
                  <Icon name="focus" />
                  Lire seulement la partie visible de l’image
                </button>
              </div>
            )}
            {!busy && (reading || hasCard) && (tab === 'acte' || modern || text.clear) && (
              <div className="act-actions">
                <button className="text" onClick={copy}><Icon name="copy" />Copier</button>
                {reading && canEdit && <button className="text" onClick={keep}><Icon name="save" />Ajouter à la description</button>}
                {reading && canEdit && (
                  <button className="tonal" onClick={toggleVerified}>
                    <Icon name="check" />
                    {reading.status === 'verifiee' ? 'Remettre à vérifier' : 'Je l’ai relue sur l’original'}
                  </button>
                )}
              </div>
            )}
          </div>

          {tab === 'acte' && word && (
            <WordPanel
              key={`${chosen.line}.${word.start}.${word.text}`}
              word={word}
              canEdit={canEdit}
              /* la ligne est montrée, mais pas le mot : le dire évite de chercher un repère absent */
              lineOnly={!!layout[chosen.line] && !wordSpan(layout[chosen.line], word)}
              onDraft={setDraft}
              onSave={(by) => correct(chosen.line, word, by)}
              onClose={() => setChosen({ line: chosen.line, word: -1 })}
            />
          )}
          {tab === 'acte' && (lines.length > 1 || doubts.length > 0) && (
            <div className="act-bar act-steps">
              {lines.length > 1 && (
                <>
                  <button className="tonal act-step" aria-label="Ligne d’avant" title="Ligne d’avant" onClick={() => goLine(-1)} disabled={chosen?.line === 0}><Icon name="arrow-up" /><span className="act-label">Avant</span></button>
                  <button className="tonal act-step" aria-label="Ligne suivante" title="Ligne suivante" onClick={() => goLine(1)} disabled={chosen?.line === lines.length - 1}><Icon name="arrow-down" /><span className="act-label">Suivante</span></button>
                </>
              )}
              {doubts.length > 0 && (
                <button className="act-doubts" onClick={goDoubt}>
                  <Icon name="help" />
                  {doubts.length > 1 ? `${doubts.length} mots incertains` : '1 mot incertain'}
                </button>
              )}
            </div>
          )}
        </section>
      </div>
    </Modal>
  )
}

/** `whole` : la ligne entière est teintée, comme sur l'image. Sans image reliée, un mot choisi suffit : la ligne peut faire une page. */
function TextLine({ line, index, spot, whole }: { line: Line; index: number; spot: Spot | null; whole: boolean }) {
  return (
    <p className={spot && whole ? 'act-row on' : 'act-row'} data-line={index}>
      {line.words.map((w, j) => {
        const cls = [w.doubt && 'doubt', !w.doubt && explain(w.text) && 'known', spot?.word === j && 'on'].filter(Boolean).join(' ')
        return (
          <span key={w.start}>
            {j > 0 && ' '}
            <span className={cls || undefined} data-line={index} data-word={j}>{w.text}</span>
          </span>
        )
      })}
    </p>
  )
}

/** Sous le texte : ce que veut dire le mot choisi, et de quoi le confirmer ou le corriger. */
function WordPanel({ word, canEdit, lineOnly, onDraft, onSave, onClose }: {
  word: Word
  canEdit: boolean
  lineOnly: boolean
  onDraft: (text: string) => void
  onSave: (by: string) => Promise<void>
  onClose: () => void
}) {
  const entry = explain(word.text)
  const options = proposals(word)
  const start = word.doubt ? (options[0] ?? '') : word.text
  const [editing, setEditing] = useState(word.doubt === 'illisible')
  const [value, setValue] = useState(start)
  const [saving, setSaving] = useState(false)
  // une saisie en cours se perdrait en fermant l'acte : la fenêtre demande d'abord
  useEffect(() => {
    onDraft(editing && value !== start ? value : '')
    return () => onDraft('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, value])
  const save = async (by: string) => {
    setSaving(true)
    await onSave(by)
    setSaving(false)
  }
  return (
    <div className="act-panel" role="region" aria-label="Mot choisi">
      <div className="act-panel-head">
        <strong>« {word.text} »</strong>
        <button className="icon-button" onClick={onClose} aria-label="Fermer ce mot" title="Fermer ce mot"><Icon name="close" /></button>
      </div>
      {entry && <p>{entry.lang && <em>{entry.lang === 'latin' ? 'Latin. ' : 'Italien. '}</em>}{entry.meaning}</p>}
      {word.doubt && <p className="act-why">{word.doubt === 'illisible' ? 'Ce passage n’a pas pu être lu. Le lisez-vous sur l’image ?' : 'Ce mot a été lu sans certitude. Comparez avec l’image.'}</p>}
      {lineOnly && <p className="supporting-text">La place exacte du mot n’est pas sûre : toute sa ligne est montrée sur l’image.</p>}
      {canEdit && !editing && (
        <div className="act-actions">
          {options.map((o) => (
            <button key={o} className="primary" disabled={saving} onClick={() => save(o)}><Icon name="check" />{options.length > 1 ? `C’est « ${o} »` : 'C’est bien ça'}</button>
          ))}
          <button className={word.doubt ? 'tonal' : 'text'} disabled={saving} onClick={() => setEditing(true)}><Icon name="edit" />{options.length ? 'Corriger' : 'Corriger ce mot'}</button>
        </div>
      )}
      {canEdit && editing && (
        <form
          className="act-fix"
          onSubmit={(e) => {
            e.preventDefault()
            if (value.trim()) void save(value.trim())
          }}
        >
          <label className="field"><span>Ce que vous lisez</span><input value={value} autoFocus autoComplete="off" spellCheck={false} onChange={(e) => setValue(e.target.value)} /></label>
          <button className="primary" disabled={saving || !value.trim() || value.trim() === word.text}>Enregistrer</button>
        </form>
      )}
    </div>
  )
}
