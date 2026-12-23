/** Préférences d'affichage, gardées sur l'appareil. */
export type Theme = 'light' | 'dark' | 'system'

/** Tailles de texte proposées (taille de base en px ; toute l'échelle M3 est en rem). */
export const TEXT_SIZES = [
  { px: 16, label: 'Normal' },
  { px: 18, label: 'Grand' },
  { px: 20, label: 'Très grand' },
  { px: 23, label: 'Énorme' },
] as const

export function getTextSize(): number {
  const i = Number(localStorage.getItem('text.size') ?? 1)
  return Number.isInteger(i) && i >= 0 && i < TEXT_SIZES.length ? i : 1
}

/** Les cartes de l'arbre sont dessinées pour le texte « Grand » (18 px) : au-delà, c'est l'arbre qu'on agrandit. */
export function cardZoom(): number {
  return Math.max(1, TEXT_SIZES[getTextSize()].px / 18)
}

export function setTextSize(i: number) {
  localStorage.setItem('text.size', String(i))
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

/** Hauteur des cartes de l'arbre : une rangée par génération, ou l'année de naissance. */
export type TreeArrangement = 'generations' | 'dates'

export function getTreeArrangement(): TreeArrangement {
  return localStorage.getItem('tree.arrangement') === 'dates' ? 'dates' : 'generations'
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

export function applyPreferences() {
  const root = document.documentElement
  root.style.fontSize = `${TEXT_SIZES[getTextSize()].px}px`
  const t = getTheme()
  if (t === 'system') delete root.dataset.theme
  else root.dataset.theme = t
}
