import { ageBetween, formatDate, parseDate } from './dates'
import { childrenSorted, fullName, orderedParents, partners, siblings, unionBetween, usageText, type FamilyIndex } from './family'
import { staysOf } from './countries'
import { markingEvents } from './history'
import type { DocumentRow, Person, Residence } from './types'

/**
 * « Histoire de vie » : un récit écrit à partir des données de l'arbre, par des modèles de phrases.
 * Tout reste sur l'ordinateur (aucun service en ligne) et le texte suit les données :
 * il change dès qu'une date ou un lien est corrigé.
 */

export interface StorySection {
  title: string
  paragraphs: string[]
}

const ORDINALS = ['premier', 'deuxième', 'troisième', 'quatrième', 'cinquième', 'sixième', 'septième', 'huitième', 'neuvième', 'dixième']
const NUMBERS = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze']

const num = (n: number) => NUMBERS[n] ?? String(n)
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** « le 3 mars 1921 », « en mars 1921 », « en 1921 », « vers 1850 ». */
export function when(raw: string): string {
  const d = parseDate(raw)
  const text = raw.trim()
  if (!d.year) return ''
  if (d.approx) return text.charAt(0).toLowerCase() + text.slice(1)
  if (d.day && d.month) return `le ${formatDate(text)}`
  return `en ${formatDate(text)}`
}

/** « 12 rue Blanche, à Paris », « à Paris » */
const homeText = (r: Residence) => [r.address, r.place && `à ${r.place}`].filter(Boolean).join(', ')

const at = (place: string) => (place.trim() ? ` à ${place.trim()}` : '')

/** Liste en français : « A, B et C ». */
export function enumerate(items: string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} et ${items[items.length - 1]}`
}

function personWithYears(p: Person): string {
  const b = parseDate(p.birth_date).year
  return b ? `${p.first_names || fullName(p)} (${b})` : p.first_names || fullName(p)
}

function withJob(p: Person): string {
  return p.occupation ? `${fullName(p)}, ${p.occupation.toLowerCase()}` : fullName(p)
}

export function lifeStory(index: FamilyIndex, personId: string, documents: DocumentRow[]): StorySection[] {
  const p = index.byId.get(personId)
  if (!p) return []
  const f = p.sex === 'F'
  const il = f ? 'elle' : 'il'
  const Il = cap(il)
  const name = fullName(p)
  const birth = parseDate(p.birth_date)
  const death = parseDate(p.death_date)
  const sections: StorySection[] = []

  // ---------- Naissance et famille d'origine ----------
  const origin: string[] = []
  const [fatherId, motherId] = orderedParents(index, personId)
  const father = fatherId ? index.byId.get(fatherId) : undefined
  const mother = motherId ? index.byId.get(motherId) : undefined
  const parentsText = [father && withJob(father), mother && withJob(mother)].filter(Boolean) as string[]
  const child = p.sex === 'F' ? 'fille' : p.sex === 'M' ? 'fils' : 'enfant'
  let s = `${name}`
  const usage = usageText(p)
  if (usage) s += ` (${usage})`
  s += birth.year || p.birth_place ? ` naît${when(p.birth_date) ? ` ${when(p.birth_date)}` : ''}${at(p.birth_place)}` : ' est'
  if (parentsText.length) s += `${birth.year || p.birth_place ? ',' : ''} ${child} de ${parentsText[0]}${parentsText[1] ? `${parentsText[0].includes(',') ? ',' : ''} et de ${parentsText[1]}` : ''}`
  else if (!birth.year && !p.birth_place) s += ' une personne dont on ne connaît pas encore la naissance'
  origin.push(`${s}.`)

  const sibs = siblings(index, personId)
  if (sibs.length) {
    const all = [personId, ...sibs]
      .map((id) => ({ id, y: parseDate(index.byId.get(id)!.birth_date).year }))
      .sort((a, b) => (a.y ?? 9999) - (b.y ?? 9999))
    const rank = all.findIndex((x) => x.id === personId)
    const allDated = all.every((x) => x.y)
    const total = all.length
    if (allDated && rank >= 0) {
      const pos =
        rank === 0 ? (f ? 'la première' : 'le premier') : rank === total - 1 ? (f ? 'la dernière' : 'le dernier') : `${f ? 'la' : 'le'} ${ORDINALS[rank] ?? `${rank + 1}e`}`
      origin.push(`${Il} est ${pos} d’une fratrie de ${num(total)} enfants.`)
    } else {
      origin.push(`${Il} grandit avec ${sibs.length === 1 ? 'un frère ou une sœur' : `${num(sibs.length)} frères et sœurs`} : ${enumerate(sibs.map((id) => personWithYears(index.byId.get(id)!)))}.`)
    }
  }
  if (p.occupation) origin.push(`${Il} exerce le métier de ${p.occupation.toLowerCase()}.`)
  sections.push({ title: 'Naissance et famille', paragraphs: origin })

  // ---------- Unions et enfants ----------
  const kids = childrenSorted(index, personId)
  const mates = partners(index, personId)
  const family: string[] = []
  for (const mateId of mates) {
    const mate = index.byId.get(mateId)!
    const u = unionBetween(index, personId, mateId)
    const theirKids = kids.filter((k) => (index.parentsOf.get(k) ?? []).includes(mateId))
    let t = ''
    if (u && (u.date || u.place) && u.kind === 'mariage') {
      const age = ageBetween(birth, parseDate(u.date))
      t = `${cap(when(u.date) || 'Un jour')}${at(u.place)}, ${il} épouse ${fullName(mate)}${mate.occupation ? `, ${mate.occupation.toLowerCase()}` : ''}.`
      if (age !== null) t += ` ${Il} a alors ${age} ans.`
    } else if (u?.kind === 'mariage') {
      t = `${Il} épouse ${fullName(mate)}${mate.occupation ? `, ${mate.occupation.toLowerCase()}` : ''}.`
    } else {
      t = `${Il} partage sa vie avec ${fullName(mate)}.`
    }
    if (theirKids.length) {
      t += ` Ensemble, ils ont ${theirKids.length === 1 ? 'un enfant' : `${num(theirKids.length)} enfants`} : ${enumerate(theirKids.map((k) => personWithYears(index.byId.get(k)!)))}.`
    }
    family.push(t)
  }
  const otherKids = kids.filter((k) => !mates.some((m) => (index.parentsOf.get(k) ?? []).includes(m)))
  if (otherKids.length) {
    family.push(`${Il} a ${mates.length ? 'aussi ' : ''}${otherKids.length === 1 ? 'un enfant' : `${num(otherKids.length)} enfants`} : ${enumerate(otherKids.map((k) => personWithYears(index.byId.get(k)!)))}.`)
  }
  if (family.length) sections.push({ title: 'Sa famille', paragraphs: family })

  // ---------- Lieux de vie ----------
  // la même adresse deux fois de suite (deux documents) : une seule phrase, « En 1895 et en 1899 »
  const stays: { where: string; dates: string[] }[] = []
  for (const r of index.homesOf.get(personId) ?? []) {
    const last = stays.at(-1)
    const where = homeText(r)
    const date = when(r.date)
    if (last?.where !== where) stays.push({ where, dates: date ? [date] : [] })
    else if (date && !last.dates.includes(date)) last.dates.push(date)
  }
  const homes = stays.map((s) => `${cap(s.dates.length ? `${enumerate(s.dates)}, ${il}` : il)} habite ${s.where}.`)
  if (homes.length) sections.push({ title: f ? 'Où elle a vécu' : p.sex === 'M' ? 'Où il a vécu' : 'Lieux de vie', paragraphs: homes })

  // ---------- Dans l'histoire ----------
  if (birth.year) {
    const end = death.year ?? (p.is_deceased ? birth.year + 70 : new Date().getFullYear())
    const big = markingEvents(end >= birth.year ? staysOf(index, personId, birth.year, end) : [])
    const lines = big.map((h) => {
      const age = h.year - birth.year!
      const ageText = age < 0 ? `${il} naît pendant cette période` : age === 0 ? 'l’année de sa naissance' : `${il} a ${age} an${age > 1 ? 's' : ''}`
      const mobilised = /guerre/i.test(h.title) && h.drafted !== false && p.sex === 'M' && age >= 18 && age <= 45 ? ` ${Il} a l’âge d’être mobilisé.` : ''
      return `${h.year}${h.end ? `-${h.end}` : ''}, ${h.title} : ${ageText}.${mobilised}`
    })
    if (lines.length) {
      sections.push({ title: 'Dans l’histoire', paragraphs: lines })
    }
  }

  // ---------- Fin de vie ----------
  const end: string[] = []
  const lost = [father && { p: father, w: 'son père' }, mother && { p: mother, w: 'sa mère' }].filter(Boolean) as Array<{ p: Person; w: string }>
  for (const { p: parent, w } of lost) {
    const dd = parseDate(parent.death_date)
    if (!dd.year || (birth.year && dd.year < birth.year) || (death.year && dd.year > death.year)) continue
    const age = ageBetween(birth, dd)
    end.push(`${Il} perd ${w} ${when(parent.death_date)}${age !== null ? `, à ${age} ans` : ''}.`)
  }
  if (death.year || p.death_place) {
    const age = ageBetween(birth, death)
    end.push(`${Il} meurt ${when(p.death_date)}${at(p.death_place)}${age !== null ? `, à l’âge de ${age} ans` : ''}.`.replace(/ {2,}/g, ' '))
    const grand = kids.flatMap((k) => index.childrenOf.get(k) ?? [])
    if (kids.length) {
      end.push(
        `${Il} laisse ${kids.length === 1 ? 'un enfant' : `${num(kids.length)} enfants`}${grand.length ? ` et ${grand.length === 1 ? 'un petit-enfant' : `${num(grand.length)} petits-enfants`} connus dans l’arbre` : ''}.`,
      )
    }
  } else if (p.is_deceased) {
    end.push(`On ne connaît pas encore la date de son décès.`)
  }
  if (end.length) sections.push({ title: p.is_deceased || death.year ? 'Fin de vie' : 'Les siens', paragraphs: end })

  // ---------- Documents ----------
  if (documents.length) {
    const titles = documents.slice(0, 6).map((d) => (d.title ? `« ${d.title} »` : 'un document sans titre'))
    const more = documents.length > 6 ? `, et ${documents.length - 6} autres` : ''
    sections.push({
      title: 'Ses documents',
      paragraphs: [`L’arbre conserve ${documents.length === 1 ? 'un document' : `${num(documents.length)} documents`} sur ${f ? 'elle' : 'lui'} : ${enumerate(titles)}${more}.`],
    })
  }

  // ---------- Notes de la famille ----------
  if (p.notes.trim()) sections.push({ title: 'Ce que la famille raconte', paragraphs: p.notes.trim().split(/\n\s*\n/) })

  return sections
}
