/**
 * Pistes : les personnes que l'écran Recherches propose pour une place précise dans l'arbre
 * (« le père de Jean est peut-être Pierre »). Elles vivent dans l'espace de travail, jamais dans
 * `TreeData` : statistiques, lignées, impression et site familial ne peuvent donc pas les compter.
 */
import { yearOf, type FamilyIndex } from './family'
import type { BirthYear } from './birthYears'
import type { LeadSlot } from './layout'
import type { Candidate, Hypothesis, Person, Relation, Workspace } from './types'

export type LeadRelation = Exclude<Relation, 'autre'>

export interface Lead {
  /** identifiant de la piste (Candidate) */
  id: string
  hypothesis: Hypothesis
  candidate: Candidate
  relation: LeadRelation
  /** personne de l'arbre dont ce serait le père, la mère, le conjoint ou l'enfant */
  subject: Person
  /** la personne proposée ; `inTree` si elle a déjà sa fiche ailleurs dans l'arbre */
  person: Person
  inTree: boolean
}

/** La piste sous forme de fiche, pour l'afficher comme une personne (rien n'est enregistré). */
function asPerson(c: Candidate, relation: LeadRelation): Person {
  const born = yearOf(c.birth_date)
  return {
    id: c.id,
    tree_id: c.tree_id,
    first_names: c.first_names,
    last_name: c.last_name,
    birth_name: '',
    sex: c.sex !== 'U' ? c.sex : relation === 'pere' ? 'M' : relation === 'mere' ? 'F' : 'U',
    birth_date: c.birth_date,
    birth_place: c.birth_place,
    death_date: c.death_date,
    death_place: c.death_place,
    is_deceased: Boolean(c.death_date.trim() || c.death_place.trim() || (born && born < new Date().getFullYear() - 100)),
    occupation: '',
    notes: '',
    photo_document_id: null,
    wikipedia_url: '',
  }
}

/** Ce lien est déjà dans l'arbre : la piste n'a plus rien à montrer. */
function alreadyLinked(index: FamilyIndex, relation: LeadRelation, subject: string, person: string): boolean {
  if (relation === 'enfant') return (index.parentsOf.get(person) ?? []).includes(subject)
  if (relation === 'conjoint') return (index.unionsOf.get(subject) ?? []).some((u) => u.person1_id === person || u.person2_id === person)
  return (index.parentsOf.get(subject) ?? []).includes(person)
}

/** Une hypothèse qui vise une place précise : une personne et un lien (pas « Autre chose »). */
export function hasPlace(h: Hypothesis): boolean {
  return h.relation !== 'autre' && h.person_id !== null
}

/** Pistes encore ouvertes qu'on peut placer dans l'arbre. */
export function openLeads(ws: Workspace, index: FamilyIndex): Lead[] {
  const dismissed = new Set(ws.dismissals.map((d) => d.candidate_id))
  const questions = new Map(ws.hypotheses.filter((h) => h.status === 'ouverte' && hasPlace(h)).map((h) => [h.id, h]))
  return ws.candidates.flatMap((candidate): Lead[] => {
    const hypothesis = questions.get(candidate.hypothesis_id)
    const subject = hypothesis && index.byId.get(hypothesis.person_id!)
    if (!subject || dismissed.has(candidate.id)) return []
    const relation = hypothesis.relation as LeadRelation
    const known = candidate.person_id ? index.byId.get(candidate.person_id) : undefined
    if (known ? known.id === subject.id || alreadyLinked(index, relation, subject.id, known.id) : !`${candidate.first_names}${candidate.last_name}`.trim()) return []
    return [{ id: candidate.id, hypothesis, candidate, relation, subject, person: known ?? asPerson(candidate, relation), inTree: Boolean(known) }]
  })
}

/** Pistes qui parlent de cette personne : ce qu'on cherche pour elle, ou une place où on la propose. */
export function leadsAbout(leads: Lead[], personId: string): Lead[] {
  return leads.filter((l) => l.subject.id === personId || (l.inTree && l.person.id === personId))
}

/** Écarts d'âge habituels, pour placer dans l'arbre par dates une piste sans date. */
const AGE_GAP: Record<LeadRelation, number> = { pere: -30, mere: -27, conjoint: 0, enfant: 28 }

/** Ce qu'il faut à la mise en page pour réserver la place d'une piste. */
export function leadSlots(leads: Lead[], years?: Map<string, BirthYear> | null): LeadSlot[] {
  return leads.map((l) => {
    const slot: LeadSlot = { id: l.id, relation: l.relation, subjectId: l.subject.id, personId: l.inTree ? l.person.id : undefined }
    if (!years) return slot
    const known = l.inTree ? years.get(l.person.id) : undefined
    const written = yearOf(l.person.birth_date)
    const near = years.get(l.subject.id)?.year
    slot.subjectBirth = years.get(l.subject.id)
    if (known) slot.birth = known
    else if (written) slot.birth = { year: written, kind: /^\s*\d/.test(l.person.birth_date) ? 'known' : 'approx' }
    else if (near !== undefined) slot.birth = { year: near + AGE_GAP[l.relation], kind: 'estimated' }
    return slot
  })
}

/** « le père de Jean Martin » */
export function relationPhrase(relation: Relation, subject: string): string {
  const of = /^[aeiouyhàâäéèêëîïôöùûü]/i.test(subject) ? `d’${subject}` : `de ${subject}`
  switch (relation) {
    case 'pere':
      return `le père ${of}`
    case 'mere':
      return `la mère ${of}`
    case 'conjoint':
      return `le conjoint ou la conjointe ${of}`
    case 'enfant':
      return `un enfant ${of}`
    default:
      return ''
  }
}

/** « peut-être la fille de Jean Martin » : le lien proposé, accordé quand on connaît le sexe. */
export function leadPhrase(l: Pick<Lead, 'relation' | 'person'>, subject: string): string {
  const { sex } = l.person
  const base = relationPhrase(l.relation, subject)
  if (sex === 'U') return `peut-être ${base}`
  if (l.relation === 'enfant') return `peut-être ${base.replace('un enfant', sex === 'F' ? 'une fille' : 'un fils')}`
  if (l.relation === 'conjoint') return `peut-être ${base.replace('le conjoint ou la conjointe', sex === 'F' ? 'l’épouse' : 'l’époux')}`
  return `peut-être ${base}`
}
