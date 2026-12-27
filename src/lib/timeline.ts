import { parseDate, type ParsedDate } from './dates'
import { childrenSorted, fullName, orderedParents, partners, unionBetween, type FamilyIndex } from './family'
import { describeStays, staysOf, TERRITORY_LABEL, type Stay } from './countries'
import { eventsDuring, type Origin } from './history'
import type { DocumentRow, UnionKind } from './types'

export type TimelineKind = 'naissance' | 'residence' | 'union' | 'enfant' | 'deces' | 'famille' | 'document' | 'histoire'

export interface TimelineItem {
  key: string
  kind: TimelineKind
  year: number
  /** date telle que saisie (vide pour un événement historique) */
  date: string
  /** tri à l'intérieur d'une année (mois, jour) */
  order: number
  title: string
  detail: string
  /** âge de la personne ce jour-là, s'il est connu */
  age: number | null
  /** personne liée (enfant, conjoint…) pour ouvrir sa fiche */
  otherId?: string
  documentId?: string
  /** période : année de fin */
  end?: number
  /** événement historique : d'où il vient */
  origin?: Origin
  /** l'origine en toutes lettres : « France », « Monde », « Monde · Italie » (vu d'Italie) */
  originText?: string
  /** événement historique secondaire */
  minor?: boolean
}

export const originLabel = (o: Origin) => (o === 'monde' ? 'Monde' : o === 'europe' ? 'Europe' : TERRITORY_LABEL[o])

/** Ce que l'on a choisi de voir de l'histoire ; `hidden` : les origines éteintes. */
export interface HistoryChoice {
  on: boolean
  all: boolean
  hidden: ReadonlySet<Origin>
}

export function chosenItems(items: TimelineItem[], c: HistoryChoice): TimelineItem[] {
  return items.filter((i) => !i.origin || (c.on && (c.all || !i.minor) && !c.hidden.has(i.origin)))
}

/** Origines présentes dans une frise : le monde, l'Europe, puis les pays dans l'ordre de la vie. */
export function originsOf(items: TimelineItem[]): Origin[] {
  const found = new Set(items.flatMap((i) => i.origin ?? []))
  const shared = (['monde', 'europe'] as const).filter((o) => found.has(o))
  return [...shared, ...[...found].filter((o) => o !== 'monde' && o !== 'europe')]
}

const unionWord: Record<UnionKind, string> = { mariage: 'Mariage', pacs: 'PACS', union: 'Union', autre: 'Union' }

function ageAt(birth: ParsedDate, at: ParsedDate): number | null {
  if (!birth.year || !at.year) return null
  let age = at.year - birth.year
  if (birth.month && at.month && (at.month < birth.month || (at.month === birth.month && birth.day && at.day && at.day < birth.day))) age -= 1
  return age >= 0 ? age : null
}

/** Pays successifs d'une vie, entre les années de la frise (vide si aucune date n'est connue). */
function staysBetween(index: FamilyIndex, personId: string, years: number[], now = new Date().getFullYear()): Stay[] {
  const p = index.byId.get(personId)
  if (!p) return []
  const from = parseDate(p.birth_date).year ?? Math.min(...years)
  const to = parseDate(p.death_date).year ?? (p.is_deceased ? Math.max(from, ...years) : now)
  return Number.isFinite(from) && Number.isFinite(to) && from <= to ? staysOf(index, personId, from, to) : []
}

/** Explique d'où viennent les événements historiques de la frise ; vide pour une vie passée en France. */
export function historyNote(index: FamilyIndex, personId: string, items: TimelineItem[]): string {
  return describeStays(staysBetween(index, personId, items.filter((i) => i.kind !== 'histoire').map((i) => i.year)))
}

/**
 * Événements de la vie d'une personne (naissance, unions, enfants, deuils, documents datés)
 * et, en option, les grands événements historiques survenus pendant sa vie.
 */
export function lifeTimeline(
  index: FamilyIndex,
  personId: string,
  documents: DocumentRow[],
  opts: { history: boolean; now?: number } = { history: true },
): TimelineItem[] {
  const p = index.byId.get(personId)
  if (!p) return []
  const birth = parseDate(p.birth_date)
  const death = parseDate(p.death_date)
  const items: TimelineItem[] = []
  const push = (kind: TimelineKind, raw: string, title: string, detail = '', extra: Partial<TimelineItem> = {}) => {
    const d = parseDate(raw)
    if (!d.year) return
    items.push({
      key: `${kind}-${items.length}`,
      kind,
      year: d.year,
      date: raw.trim(),
      order: (d.month ?? 0) * 40 + (d.day ?? 0),
      title,
      detail,
      age: ageAt(birth, d),
      ...extra,
    })
  }
  const at = (place: string) => (place ? `à ${place}` : '')

  push('naissance', p.birth_date, `Naissance${p.birth_place ? ` à ${p.birth_place}` : ''}`, '', { age: null })

  for (const mateId of partners(index, personId)) {
    const mate = index.byId.get(mateId)!
    const u = unionBetween(index, personId, mateId)
    if (u?.date) push('union', u.date, `${unionWord[u.kind]} avec ${fullName(mate)}`, at(u.place), { otherId: mateId })
    if (mate.death_date && (!p.death_date || (parseDate(mate.death_date).year ?? 0) <= (death.year ?? 9999))) {
      push('famille', mate.death_date, `Décès de ${mate.sex === 'F' ? 'son épouse' : 'son époux'} ${fullName(mate)}`, at(mate.death_place), { otherId: mateId })
    }
  }
  for (const kid of childrenSorted(index, personId)) {
    const c = index.byId.get(kid)!
    push('enfant', c.birth_date, `Naissance de ${c.sex === 'F' ? 'sa fille' : c.sex === 'M' ? 'son fils' : 'son enfant'} ${c.first_names || fullName(c)}`, at(c.birth_place), { otherId: kid })
  }
  const [father, mother] = orderedParents(index, personId)
  for (const [pid, word] of [[father, 'son père'], [mother, 'sa mère']] as const) {
    const parent = pid ? index.byId.get(pid) : undefined
    if (!parent?.death_date) continue
    const dy = parseDate(parent.death_date).year ?? 0
    if (birth.year && dy < birth.year) continue
    if (death.year && dy > death.year) continue
    push('famille', parent.death_date, `Décès de ${word} ${fullName(parent)}`, at(parent.death_place), { otherId: parent.id })
  }
  for (const r of index.homesOf.get(personId) ?? []) {
    push('residence', r.date, r.place ? `Vit à ${r.place}` : 'Lieu de vie', r.address)
  }
  for (const doc of documents) {
    if (doc.doc_date) push('document', doc.doc_date, doc.title || 'Document', doc.description, { documentId: doc.id })
  }
  push('deces', p.death_date, `Décès${p.death_place ? ` à ${p.death_place}` : ''}`)

  if (opts.history) {
    const stays = staysBetween(index, personId, items.map((i) => i.year), opts.now)
    for (const h of eventsDuring(stays)) {
      const age = birth.year && h.year >= birth.year ? h.year - birth.year : null
      let detail = h.detail
      if (/guerre/i.test(h.title) && h.drafted !== false && p.sex === 'M' && age !== null && age >= 18 && age <= 45) {
        detail = `${detail ? `${detail} ` : ''}Il avait l’âge d’être mobilisé.`
      }
      items.push({
        key: `h${h.year}-${h.origin}-${h.title}`,
        kind: 'histoire',
        year: h.year,
        end: h.end,
        date: '',
        order: -1,
        title: h.title,
        detail,
        age,
        origin: h.origin,
        originText: h.origin === 'monde' && h.country ? `Monde · ${TERRITORY_LABEL[h.country]}` : originLabel(h.origin),
        minor: h.minor,
      })
    }
  }
  return items.sort((a, b) => a.year - b.year || a.order - b.order)
}
