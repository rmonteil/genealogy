/**
 * Départ guidé (src/pages/StartPage.tsx) : ce que la personne sait de sa famille, étape par étape, puis un seul
 * lot de changements à valider. Rien n'est obligatoire, sauf ce qu'il faut pour relier les personnes entre elles.
 */
import { newId, type Op } from './changes'
import { emptyPerson } from '../components/PersonForm'
import { fullName } from './family'
import type { Sex } from './types'

export type Alive = 'vivant' | 'decede' | 'inconnu'

export interface Entry {
  first_names: string
  last_name: string
  sex: Sex
  birth_date: string
  birth_place: string
  alive: Alive
  death_date: string
  death_place: string
}

export type SlotKey = 'moi' | 'pere' | 'mere' | 'pp' | 'pm' | 'mp' | 'mm' | 'conjoint'

export interface Draft {
  people: Record<SlotKey, Entry>
  children: Entry[]
  siblings: Entry[]
  /** les enfants sont aussi ceux du conjoint */
  sharedChildren: boolean
}

export const blank = (sex: Sex = 'U'): Entry => ({ first_names: '', last_name: '', sex, birth_date: '', birth_place: '', alive: 'inconnu', death_date: '', death_place: '' })

export const emptyDraft = (): Draft => ({
  people: {
    moi: { ...blank(), alive: 'vivant' },
    pere: blank('M'),
    mere: blank('F'),
    pp: blank('M'),
    pm: blank('F'),
    mp: blank('M'),
    mm: blank('F'),
    conjoint: blank(),
  },
  children: [],
  siblings: [],
  sharedChildren: true,
})

export const isFilled = (e: Entry) => Boolean(e.first_names.trim() || e.last_name.trim())
/** Une date ou un lieu, mais aucun nom : la saisie serait perdue. */
const isNameless = (e: Entry) => !isFilled(e) && Boolean(e.birth_date.trim() || e.birth_place.trim() || e.death_date.trim() || e.death_place.trim())

export type StepId = 'moi' | 'parents' | 'cote-pere' | 'cote-mere' | 'proches' | 'fin'
export const STEPS: Array<{ id: StepId; title: string; slots: SlotKey[] }> = [
  { id: 'moi', title: 'Vous', slots: ['moi'] },
  { id: 'parents', title: 'Vos parents', slots: ['pere', 'mere'] },
  { id: 'cote-pere', title: 'Les parents de votre père', slots: ['pp', 'pm'] },
  { id: 'cote-mere', title: 'Les parents de votre mère', slots: ['mp', 'mm'] },
  { id: 'proches', title: 'Votre conjoint, vos enfants, vos frères et sœurs', slots: ['conjoint'] },
  { id: 'fin', title: 'Vérifier et enregistrer', slots: [] },
]

/** Ce qui empêche de quitter une étape, ou null. */
export function problem(d: Draft, step: StepId): string | null {
  const p = d.people
  const entries = [...(STEPS.find((s) => s.id === step)?.slots ?? []).map((k) => p[k]), ...(step === 'proches' ? [...d.children, ...d.siblings] : [])]
  if (entries.some(isNameless)) return 'Il manque un nom : écrivez au moins le prénom ou le nom de la personne dont vous avez donné une date ou un lieu.'
  if (step === 'moi' && !isFilled(p.moi)) return 'Écrivez au moins votre prénom ou votre nom.'
  if (step === 'cote-pere' && !isFilled(p.pere) && (isFilled(p.pp) || isFilled(p.pm))) return 'Pour relier ses parents, il faut d’abord au moins le nom de votre père (étape précédente).'
  if (step === 'cote-mere' && !isFilled(p.mere) && (isFilled(p.mp) || isFilled(p.mm))) return 'Pour relier ses parents, il faut d’abord au moins le nom de votre mère (étape « Vos parents »).'
  if (step === 'proches' && d.siblings.some(isFilled) && !isFilled(p.pere) && !isFilled(p.mere)) return 'Pour relier vos frères et sœurs, il faut d’abord au moins le nom d’un de vos parents.'
  return null
}

/** Personnes saisies, dans l'ordre des étapes. */
export function filled(d: Draft): Array<{ role: string; entry: Entry }> {
  const roles: Array<[SlotKey, string]> = [
    ['moi', 'Vous'],
    ['pere', 'Votre père'],
    ['mere', 'Votre mère'],
    ['pp', 'Le père de votre père'],
    ['pm', 'La mère de votre père'],
    ['mp', 'Le père de votre mère'],
    ['mm', 'La mère de votre mère'],
    ['conjoint', 'Votre conjoint ou conjointe'],
  ]
  return [
    ...roles.map(([k, role]) => ({ role, entry: d.people[k] })),
    ...d.children.map((entry) => ({ role: 'Votre enfant', entry })),
    ...d.siblings.map((entry) => ({ role: 'Votre frère ou sœur', entry })),
  ].filter((x) => isFilled(x.entry))
}

/** Tout le départ en un seul lot : personnes, liens, unions, et vous au centre de l'arbre. */
export function startOps(d: Draft): Op[] {
  const ops: Op[] = []
  const add = (e: Entry): string | null => {
    if (!isFilled(e)) return null
    const id = newId()
    const dead = isDead(e)
    ops.push({
      op: 'create_person',
      person: {
        ...emptyPerson(e.sex, e.last_name.trim()),
        id,
        first_names: e.first_names.trim(),
        birth_date: e.birth_date.trim(),
        birth_place: e.birth_place.trim(),
        death_date: dead ? e.death_date.trim() : '',
        death_place: dead ? e.death_place.trim() : '',
        is_deceased: dead,
      },
    })
    return id
  }
  const ids = Object.fromEntries((Object.keys(d.people) as SlotKey[]).map((k) => [k, add(d.people[k])])) as Record<SlotKey, string | null>
  const parent = (p: string | null, c: string | null) => p && c && ops.push({ op: 'add_parent_link', parent_id: p, child_id: c })
  const couple = (a: string | null, b: string | null) => a && b && ops.push({ op: 'add_union', person1_id: a, person2_id: b })
  parent(ids.pere, ids.moi)
  parent(ids.mere, ids.moi)
  parent(ids.pp, ids.pere)
  parent(ids.pm, ids.pere)
  parent(ids.mp, ids.mere)
  parent(ids.mm, ids.mere)
  couple(ids.pere, ids.mere)
  couple(ids.pp, ids.pm)
  couple(ids.mp, ids.mm)
  couple(ids.moi, ids.conjoint)
  for (const c of d.children) {
    const id = add(c)
    parent(ids.moi, id)
    if (d.sharedChildren) parent(ids.conjoint, id)
  }
  for (const s of d.siblings) {
    const id = add(s)
    parent(ids.pere, id)
    parent(ids.mere, id)
  }
  if (ids.moi) ops.push({ op: 'set_root_person', person_id: ids.moi })
  return ops
}

/** Décédée, dit par la personne (une date de décès laissée puis « En vie » choisi ne compte pas). */
export const isDead = (e: Entry) => e.alive === 'decede'

export const entryName = (e: Entry) => fullName({ first_names: e.first_names.trim(), last_name: e.last_name.trim() })

const draftKey = (treeId: string) => `depart.${treeId}`

/** Saisie laissée en cours, gardée sur l'ordinateur seulement. */
export function loadDraft(treeId: string): Draft {
  const fresh = emptyDraft()
  try {
    const saved = JSON.parse(localStorage.getItem(draftKey(treeId)) ?? 'null') as Partial<Draft> | null
    return saved ? { ...fresh, ...saved, people: { ...fresh.people, ...saved.people } } : fresh
  } catch {
    return fresh
  }
}

export function saveDraft(treeId: string, d: Draft | null) {
  if (d) localStorage.setItem(draftKey(treeId), JSON.stringify(d))
  else localStorage.removeItem(draftKey(treeId))
}
