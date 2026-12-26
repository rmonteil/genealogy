import type { ShownFacts } from './cardFacts'

/** Préférences d'affichage, gardées sur l'appareil. */
export type Theme = 'light' | 'dark' | 'system'

/**
 * Tailles d'affichage proposées : taille du texte de base en px. Tout suit : textes (en rem), boutons, icônes et
 * espaces (`--u` et `--s`, src/styles/m3.css), cartes de l'arbre (`cardZoom`). Le rang est enregistré : ajouter à la fin.
 */
export const TEXT_SIZES = [
  { px: 16, label: 'Petit' },
  { px: 18, label: 'Moyen' },
  { px: 20, label: 'Grand' },
  { px: 23, label: 'Très grand' },
  { px: 28, label: 'Maximum' },
] as const
/** Sur un téléphone étroit, le texte s'arrête à cette part de la largeur : au-delà, les mots ne tiennent plus. */
const WIDTH_SHARE = 6.38
/** Une taille que l'écran ne peut pas donner (plus grande que la limite déjà atteinte par la précédente) n'est pas proposée. */
export const sizeFits = (i: number) => i === 0 || TEXT_SIZES[i - 1].px < (innerWidth * WIDTH_SHARE) / 100
/** Taille de départ, et celle pour laquelle les dimensions des écrans et des cartes sont écrites. */
const DEFAULT_SIZE = 1
/** Texte des cartes de l'arbre, avant agrandissement du dessin. */
export const CARD_TEXT = TEXT_SIZES[DEFAULT_SIZE].px

/** Une dimension écrite pour la taille « Moyen », qui suit la taille choisie (fixe dans les dessins, voir .tree-inner). */
export const scaled = (px: number) => `calc(${px} * var(--u))`

/** Averti quand la taille change au clavier, pour que l'écran Réglages et les dessins suivent. */
const listeners = new Set<() => void>()
export function onTextSizeChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export function getTextSize(): number {
  const i = Number(localStorage.getItem('text.size') ?? DEFAULT_SIZE)
  return Number.isInteger(i) && i >= 0 && i < TEXT_SIZES.length ? i : DEFAULT_SIZE
}

/** Les cartes de l'arbre ont une taille fixe : c'est le dessin entier qu'on agrandit ou réduit. */
export function cardZoom(): number {
  return TEXT_SIZES[getTextSize()].px / CARD_TEXT
}

export function setTextSize(i: number) {
  localStorage.setItem('text.size', String(i))
  applyPreferences()
  listeners.forEach((f) => f())
}

/** Contraste renforcé : textes secondaires plus foncés, contours plus nets. */
export function getStrongContrast(): boolean {
  return localStorage.getItem('contrast') === 'fort'
}

export function setStrongContrast(on: boolean) {
  localStorage.setItem('contrast', on ? 'fort' : 'normal')
  applyPreferences()
}

export function getTheme(): Theme {
  const t = localStorage.getItem('theme')
  return t === 'light' || t === 'dark' ? t : 'system'
}

export function setTheme(t: Theme) {
  localStorage.setItem('theme', t)
  applyPreferences()
}

/** Place des cartes de l'arbre : une rangée par génération, l'année de naissance, ou de la naissance au décès. */
export type TreeArrangement = 'generations' | 'dates' | 'vies'

export function getTreeArrangement(): TreeArrangement {
  const a = localStorage.getItem('tree.arrangement')
  return a === 'dates' || a === 'vies' ? a : 'generations'
}

export function setTreeArrangement(a: TreeArrangement) {
  localStorage.setItem('tree.arrangement', a)
}

/** Pistes dessinées dans l'arbre : non, tant qu'on ne l'a pas demandé. */
export function getShowLeads(): boolean {
  return localStorage.getItem('tree.leads') === '1'
}

export function setShowLeads(on: boolean) {
  localStorage.setItem('tree.leads', on ? '1' : '0')
}

/** Frères et sœurs de la personne centrale, dans l'arbre : non, tant qu'on ne l'a pas demandé. */
export function getShowSiblings(): boolean {
  return localStorage.getItem('tree.siblings') === '1'
}

const siblingListeners = new Set<() => void>()
/** L'interrupteur se change aussi au clic droit, sans passer par l'écran Arbre. */
export function onShowSiblings(listener: () => void): () => void {
  siblingListeners.add(listener)
  return () => void siblingListeners.delete(listener)
}

export function setShowSiblings(on: boolean) {
  localStorage.setItem('tree.siblings', on ? '1' : '0')
  siblingListeners.forEach((f) => f())
}

/** Écrits en plus sur les cartes de l'arbre : rien, tant qu'on ne l'a pas demandé. */
export function getShownFacts(): ShownFacts {
  return { places: localStorage.getItem('tree.places') === '1', trades: localStorage.getItem('tree.trades') === '1' }
}

export function setShownFacts(show: ShownFacts) {
  localStorage.setItem('tree.places', show.places ? '1' : '0')
  localStorage.setItem('tree.trades', show.trades ? '1' : '0')
}

export function applyPreferences() {
  const root = document.documentElement
  root.style.fontSize = `min(${TEXT_SIZES[getTextSize()].px}px, ${WIDTH_SHARE}vw)`
  if (getStrongContrast()) root.dataset.contrast = 'fort'
  else delete root.dataset.contrast
  const t = getTheme()
  if (t === 'system') delete root.dataset.theme
  else root.dataset.theme = t
}
