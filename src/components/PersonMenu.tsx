import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { closeOnBack } from '../lib/dialogs'
import { isMobile } from '../lib/api'
import { fullName, lifeSpan } from '../lib/family'
import type { PlaceholderKind } from '../lib/layout'
import { leadsAbout } from '../lib/leads'
import { getShowSiblings, setShowSiblings } from '../lib/preferences'
import { trailStep, trailTo } from '../lib/navigation'
import { maybeLiving } from '../lib/research'
import { researchAvailable } from '../lib/ResearchContext'
import { personAt, personShortcuts, removalTexts } from '../lib/personShortcuts'
import { useSheet, withSheet } from '../lib/sheet'
import { useTree } from '../lib/TreeContext'
import AddRelativeDialog from './AddRelativeDialog'
import { useChangePreview } from './ChangePreview'
import { UploadDialog } from './documents'
import HighlightDialog from './highlights'
import InseeSearchDialog from './InseeSearchDialog'
import { useLeads } from './leads'
import { MenuList, type MenuItem } from './Menu'
import Modal from './Modal'
import PersonForm, { toInput } from './PersonForm'
import ResearchDialog from './ResearchDialog'

/** durée d'un appui long (ms) et déplacement (px) au-delà duquel c'est un glissement */
const LONG_PRESS = 500
const PRESS_MOVE = 10

type Task = { personId: string } & ({ kind: 'edit' | 'upload' | 'highlight' | 'insee' | 'research' } | { kind: 'relative'; relative: PlaceholderKind })

interface Opened {
  personId: string
  /** point de l'écran où ouvrir le menu */
  x: number
  y: number
  /** ouvert au clavier : la première entrée est choisie d'avance */
  keyboard: boolean
  /** numéro de l'ouverture : un nouveau menu repart de zéro */
  n: number
}

interface Actions {
  edit: (personId: string) => void
  addDocuments: (personId: string) => void
  addRelative: (personId: string, kind: PlaceholderKind) => void
  highlight: (personId: string) => void
  searchDeath: (personId: string) => void
  research: (personId: string) => void
}

const Ctx = createContext<Actions | null>(null)

/** Fenêtres pour agir sur une personne (modifier, ajouter…), les mêmes depuis la fiche et depuis le clic droit. */
export function usePersonActions(): Actions {
  const v = useContext(Ctx)
  if (!v) throw new Error('usePersonActions hors de PersonMenuProvider')
  return v
}

/** Raccourcis d'une personne pour l'écran ouvert. */
export function usePersonShortcuts(personId: string | undefined): { main: MenuItem[]; more: MenuItem[] } {
  const { data, index, canEdit } = useTree()
  const { change } = useChangePreview()
  const actions = usePersonActions()
  const navigate = useNavigate()
  const location = useLocation()
  const person = personId ? index.byId.get(personId) : undefined
  const leads = useLeads()
  const sheet = useSheet()
  if (!person) return { main: [], more: [] }

  const treeUrl = `/arbre/${data.tree.id}`
  const { pathname, search } = location
  const params = new URLSearchParams(search)
  const known = (id: string | null) => (id && index.byId.has(id) ? id : undefined)
  const centerId =
    pathname === treeUrl || pathname === `${treeUrl}/lignees`
      ? known(params.get('p')) ?? known(data.tree.root_person_id) ?? data.persons[0]?.id
      : undefined

  /** « complet » ou « cousins » : l'arbre ouvert n'est pas la vue habituelle */
  const view = pathname === treeUrl ? params.get('vue') : null
  const fromTree = pathname === treeUrl ? trailTo(location, centerId, person.id) : undefined

  return personShortcuts({
    person,
    index,
    canEdit,
    treeUrl,
    pathname,
    centerId,
    showSheet: sheet.id === person.id ? undefined : () => {
      closeDialogs()
      sheet.open(person.id)
    },
    // déjà affichées : rien à proposer
    leads: pathname === treeUrl && centerId === person.id && params.has('pistes') ? 0 : leadsAbout(leads, person.id).length,
    showLeads: () => {
      closeDialogs()
      navigate(`${treeUrl}?p=${person.id}&pistes=1`, { state: fromTree })
    },
    showCousins:
      view === 'cousins' && centerId === person.id
        ? undefined
        : () => {
            closeDialogs()
            navigate(`${treeUrl}?p=${person.id}&vue=cousins`, { state: fromTree })
          },
    showSiblings:
      pathname === treeUrl && centerId === person.id && view !== 'complet' && getShowSiblings()
        ? undefined
        : () => {
            closeDialogs()
            setShowSiblings(true)
            navigate(`${treeUrl}?p=${person.id}&fratrie=1`, { state: fromTree })
          },
    otherView: view !== null,
    go: (to) => {
      closeDialogs()
      if (to !== pathname + search) navigate(to)
    },
    center: (path) => {
      closeDialogs()
      if (pathname !== path) return navigate(`${path}?p=${person.id}`)
      if (view) return navigate({ search: withSheet(`?p=${person.id}`, sheet.id && person.id) }, { state: fromTree })
      // même écran : une étape de plus dans « Revenir à… », comme un appui sur la personne
      params.set('p', person.id)
      if (sheet.id) params.set('fiche', person.id)
      const step = trailStep(location, centerId, person.id)
      if (step === 'back') navigate(-1)
      else navigate({ search: `?${params}` }, { state: step })
    },
    edit: () => actions.edit(person.id),
    addDocuments: () => actions.addDocuments(person.id),
    addRelative: (kind) => actions.addRelative(person.id, kind),
    highlight: () => actions.highlight(person.id),
    openOn:
      data.tree.root_person_id === person.id
        ? undefined
        : () =>
            void change(`${fullName(person)} affiché à l’ouverture`, [{ op: 'set_root_person', person_id: person.id }], {
              doneText: `${fullName(person)} s’affichera à l’ouverture de l’arbre.`,
            }),
    searchDeath: () => actions.searchDeath(person.id),
    research: researchAvailable && !maybeLiving(person, index) ? () => actions.research(person.id) : undefined,
    remove: async () => {
      const { title, options } = removalTexts(person)
      const done = await change(title, [{ op: 'delete_person', id: person.id }], options)
      // sa fiche, sa frise ou son histoire n'existent plus
      if (!done) return
      if (sheet.id === person.id) sheet.close()
      else if (pathname.startsWith(`${treeUrl}/personne/${person.id}`)) navigate(treeUrl)
    },
  })
}

/**
 * Raccourcis au clic droit sur une personne, où qu'elle soit affichée : un seul écouteur pour toute l'application,
 * les écrans marquent seulement leurs éléments avec `personTarget`. Au doigt : appui long. Au clavier : touche Menu ou Maj + F10.
 */
export default function PersonMenuProvider({ children }: { children: ReactNode }) {
  const [opened, setOpened] = useState<Opened | null>(null)
  const [task, setTask] = useState<Task | null>(null)
  const trigger = useRef<Element | null>(null)
  const count = useRef(0)

  const actions = useMemo<Actions>(
    () => ({
      edit: (personId) => setTask({ kind: 'edit', personId }),
      addDocuments: (personId) => setTask({ kind: 'upload', personId }),
      addRelative: (personId, relative) => setTask({ kind: 'relative', personId, relative }),
      highlight: (personId) => setTask({ kind: 'highlight', personId }),
      searchDeath: (personId) => setTask({ kind: 'insee', personId }),
      research: (personId) => setTask({ kind: 'research', personId }),
    }),
    [],
  )

  const open = useCallback((host: Element, x: number, y: number, keyboard = false) => {
    trigger.current = host
    setOpened({ personId: host.getAttribute('data-person')!, x, y, keyboard, n: ++count.current })
  }, [])

  useEffect(() => {
    let press: { id: number; x: number; y: number; timer: number } | null = null
    /** l'appui long vient d'ouvrir le menu : le relâchement du doigt ne doit rien choisir */
    let swallow = false
    let pointerId = 0
    /** du texte de cette personne était déjà sélectionné : le clic droit garde le menu habituel (« Copier ») */
    let selecting = false

    const cancel = () => {
      if (press) clearTimeout(press.timer)
      press = null
    }
    /** Le menu prend la suite du geste : le dessin (useZoomPan) ne doit plus suivre ce doigt ou cette souris. */
    const openFrom = (host: Element, x: number, y: number) => {
      cancel()
      host.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId }))
      open(host, x, y)
    }
    const onDown = (e: PointerEvent) => {
      pointerId = e.pointerId
      const host = personAt(e.target)
      const second = press !== null
      cancel()
      swallow = false
      if (second || e.pointerType === 'mouse' || !e.isPrimary || !host) return
      const { clientX: x, clientY: y } = e
      const timer = window.setTimeout(() => {
        // l'écran a pu changer pendant l'appui
        if (!host.isConnected) return cancel()
        swallow = true
        openFrom(host, x, y)
      }, LONG_PRESS)
      press = { id: e.pointerId, x, y, timer }
    }
    // avant `contextmenu` : WebKit efface la sélection au clic droit
    const onMouseDown = (e: MouseEvent) => {
      const host = personAt(e.target)
      const selection = getSelection()
      selecting = !!host && !!selection && !selection.isCollapsed && selection.getRangeAt(0).intersectsNode(host)
    }
    const onMove = (e: PointerEvent) => {
      if (press && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > PRESS_MOVE) cancel()
    }
    const onUp = () => {
      cancel()
      // le clic suit aussitôt le relâchement ; passé ce délai, il n'y en aura pas
      if (swallow) setTimeout(() => (swallow = false), 300)
    }
    const onClick = (e: MouseEvent) => {
      if (!swallow) return
      swallow = false
      e.preventDefault()
      e.stopPropagation()
    }
    const onContextMenu = (e: MouseEvent) => {
      // Android envoie aussi cet événement pendant l'appui long, avant ou après notre minuterie
      if (swallow || press) {
        e.preventDefault()
        return
      }
      const inMenu = e.target instanceof Element ? e.target.closest<HTMLDialogElement>('.context-menu') : null
      if (inMenu) {
        e.preventDefault()
        // clic droit à côté du menu ouvert : sur une autre personne, le menu passe à elle
        if (e.target !== inMenu) return
        inMenu.close()
        setOpened(null)
        const under = document.elementsFromPoint(e.clientX, e.clientY).map(personAt).find(Boolean)
        if (under) open(under, e.clientX, e.clientY)
        return
      }
      const host = personAt(e.target)
      if (!host || selecting) return
      e.preventDefault()
      openFrom(host, e.clientX, e.clientY)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return
      const host = personAt(document.activeElement)
      if (!host) return
      e.preventDefault()
      const r = host.getBoundingClientRect()
      open(host, r.left + Math.min(r.width / 2, 48), r.top + r.height / 2, true)
    }
    const options = { capture: true } as const
    addEventListener('pointerdown', onDown, options)
    addEventListener('mousedown', onMouseDown, options)
    addEventListener('pointermove', onMove, options)
    addEventListener('pointerup', onUp, options)
    addEventListener('pointercancel', cancel, options)
    addEventListener('scroll', cancel, options)
    addEventListener('click', onClick, options)
    addEventListener('contextmenu', onContextMenu, options)
    addEventListener('keydown', onKey, options)
    return () => {
      cancel()
      removeEventListener('pointerdown', onDown, options)
      removeEventListener('mousedown', onMouseDown, options)
      removeEventListener('pointermove', onMove, options)
      removeEventListener('pointerup', onUp, options)
      removeEventListener('pointercancel', cancel, options)
      removeEventListener('scroll', cancel, options)
      removeEventListener('click', onClick, options)
      removeEventListener('contextmenu', onContextMenu, options)
      removeEventListener('keydown', onKey, options)
    }
  }, [open])

  const close = () => {
    setOpened(null)
    const el = trigger.current
    // un élément qui ne reçoit pas le focus (une ligne) : le bouton qu'il contient
    const target = el?.matches('a, button, [tabindex]') ? el : el?.querySelector('a, button')
    ;(target as HTMLElement | null | undefined)?.focus({ preventScroll: true })
  }

  return (
    <Ctx.Provider value={actions}>
      {children}
      {opened && <ContextMenu key={opened.n} at={opened} onClose={close} />}
      {task && <TaskDialog task={task} onClose={() => setTask(null)} />}
    </Ctx.Provider>
  )
}

/** Marge gardée entre le menu et le bord de la fenêtre. */
const EDGE = 8

/**
 * Le menu lui-même : une `<dialog>`, pour passer au-dessus d'une fenêtre déjà ouverte et rendre le reste inactif.
 * Près de la souris ; en bas de l'écran sur téléphone (src/index.css).
 */
function ContextMenu({ at, onClose }: { at: Opened; onClose: () => void }) {
  const { index } = useTree()
  const { main, more } = usePersonShortcuts(at.personId)
  const person = index.byId.get(at.personId)
  const ref = useRef<HTMLDialogElement>(null)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })

  useLayoutEffect(() => {
    const d = ref.current
    if (!d) return
    if (!d.open) d.showModal()
    if (!at.keyboard) d.querySelector<HTMLElement>('[role="menu"]')?.focus()
    // la place dépend de la taille, connue seulement maintenant
    const place = () => {
      const { offsetWidth: w, offsetHeight: h } = d
      d.style.setProperty('--menu-x', `${Math.max(EDGE, Math.min(at.x, innerWidth - w - EDGE))}px`)
      d.style.setProperty('--menu-y', `${Math.max(EDGE, Math.min(at.y, innerHeight - h - EDGE))}px`)
    }
    place()
    // un sous-menu plus long doit rester entier à l'écran
    const ro = new ResizeObserver(place)
    ro.observe(d)
    return () => ro.disconnect()
  }, [at])
  useEffect(() => (isMobile ? closeOnBack(() => close.current()) : undefined), [])

  if (!person) return null

  const dismiss = () => {
    // fermée tout de suite : tant qu'elle est ouverte, rien d'autre ne peut recevoir le focus
    ref.current?.close()
    onClose()
  }
  const select = (it: MenuItem) => {
    dismiss()
    const run = () => it.onSelect?.()
    // sur téléphone, fermer le menu retire son étape de l'historique : on attend que ce soit fait pour aller ailleurs
    if (isMobile) addEventListener('popstate', () => setTimeout(run), { once: true })
    else run()
  }

  return (
    <dialog
      ref={ref}
      className="context-menu"
      aria-label={`Raccourcis pour ${fullName(person)}`}
      onCancel={(e) => {
        e.preventDefault()
        dismiss()
      }}
      onClick={(e) => e.target === ref.current && dismiss()}
    >
      <div className="context-menu-body">
        <p className="context-menu-title">
          <strong>{fullName(person)}</strong>
          {lifeSpan(person) && <span>{lifeSpan(person)}</span>}
        </p>
        <MenuList items={[...main, { label: 'Plus d’actions', icon: 'more', items: more }]} label={`Raccourcis pour ${fullName(person)}`} onDone={select} />
      </div>
    </dialog>
  )
}

/** On part vers un autre écran depuis une fenêtre (un document…) : elle se ferme comme avec sa croix. */
function closeDialogs() {
  for (const d of document.querySelectorAll('dialog[open]:not(.context-menu)')) d.dispatchEvent(new Event('cancel', { cancelable: true }))
}

function TaskDialog({ task, onClose }: { task: Task; onClose: () => void }) {
  const { index } = useTree()
  const { change } = useChangePreview()
  const person = index.byId.get(task.personId)
  if (!person) return null
  if (task.kind === 'upload') return <UploadDialog personIds={[person.id]} onClose={onClose} />
  if (task.kind === 'highlight') return <HighlightDialog person={person} onClose={onClose} />
  if (task.kind === 'research') return <ResearchDialog personId={person.id} onClose={onClose} />
  if (task.kind === 'relative') return <AddRelativeDialog kind={task.relative} relativeId={person.id} onClose={onClose} onDone={onClose} />
  if (task.kind === 'insee') {
    return (
      <InseeSearchDialog
        person={person}
        onClose={onClose}
        onApply={async (values, label) => {
          // l'aperçu habituel, puis l'enregistrement dans l'historique (annulable)
          onClose()
          await change(label, [{ op: 'update_person', id: person.id, values }], {
            intro: 'Informations reprises du fichier des décès de l’INSEE.',
            doneText: 'Fiche complétée avec le fichier des décès.',
          })
        }}
      />
    )
  }
  return (
    <Modal title={`Modifier ${fullName(person)}`} onClose={onClose} wide>
      <PersonForm
        initial={person}
        submitLabel="Enregistrer"
        onCancel={onClose}
        onSubmit={async (v) => {
          if (await change(`Fiche de ${fullName(person)}`, [{ op: 'update_person', id: person.id, values: toInput(v) }])) onClose()
        }}
      />
    </Modal>
  )
}
