import { describe, expect, it } from 'vitest'
import { describeRows } from './changes'
import { findRemarkables, shorten } from './highlights'
import { person } from './test-helpers'
import type { Highlight, Person } from './types'

const find = (persons: Person[], highlights?: Highlight[]) => {
  const r = findRemarkables({ persons, highlights })
  const brief = (l: typeof r.suggestions) => l.map((f) => [f.person.id, f.reason, f.text])
  return { ...r, all: brief(r.shown), maybe: brief(r.suggestions) }
}
const noted = (notes: string, extra: Partial<Person> = {}) => person('Jean', 'M', '1890', '', { notes, ...extra })
const pick = (reason: string, extra: Partial<Highlight> = {}): Highlight => ({ tree_id: 't', person_id: 'Jean', reason, hidden: false, text: '', ...extra })

describe('à la guerre', () => {
  it('reprend la première phrase de la note', () => {
    const r = find([noted('Né à la ferme.\nPremière Guerre mondiale, PROUVÉ : au front, blessé à la main (Somme). Il a survécu. Lu par Claude, à vérifier.')])
    expect(r.all).toEqual([['Jean', 'combat', 'Première Guerre mondiale : au front, blessé à la main (Somme)']])
    expect(r.shown[0].certainty).toBe('a-verifier')
  })
  it('un souvenir reste un souvenir, et la suite ne passe pas pour le récit de la guerre', () => {
    const r = find([noted('Guerre d’Algérie (1954-1962), selon la famille. Né en 1940, son âge concorde.')])
    expect(r.all).toEqual([['Jean', 'combat', 'Guerre d’Algérie (1954-1962)']])
    expect(r.shown[0].certainty).toBe('famille')
  })
  it('deux guerres font une seule carte', () => {
    expect(find([noted('Première Guerre mondiale : cuisinier.\nSeconde Guerre mondiale : prisonnier en 1940.')]).all).toHaveLength(1)
  })
  it.each([
    'Première Guerre mondiale : exempté en 1914.',
    'N’a pas fait la guerre de 1914 : réformé.',
    'Service militaire : inconnu, rien ne dit qu’il y est allé.',
    'Avant la guerre, il habitait en ville.',
    'Parrain : Pierre Soldat, de la croix du village.',
  ])('ne se trompe pas : %s', (notes) => {
    const r = find([noted(notes)])
    expect([...r.all, ...r.maybe]).toEqual([])
  })
  it('un indice en plein texte n’est qu’une proposition', () => {
    const r = find([noted('Marié en 1919. Son frère, mort pour la France, était parrain. Il signe.')])
    expect(r.all).toEqual([])
    expect(r.maybe).toEqual([['Jean', 'combat', 'Son frère, mort pour la France, était parrain']])
  })
})

describe('métiers et charges', () => {
  const by = (occupation: string) => find([noted('', { occupation })]).all.map((x) => x[1])
  it('reconnaît les charges et les métiers rares', () => {
    expect(by('Laboureur, maire de Rochefort')).toEqual(['charge'])
    expect(by('Notaire royal')).toEqual(['charge'])
    expect(by('Maître chirurgien')).toEqual(['metier'])
    expect(by('Capitaine d’infanterie')).toEqual(['combat'])
  })
  it('laisse les autres', () => {
    for (const o of ['Cultivateur', 'Maréchal-ferrant', 'Garde champêtre', 'Capitaine au long cours', 'Employé à la mairie', 'Bourgeois']) {
      expect(by(o).filter((r) => r !== 'metier'), o).toEqual([])
    }
  })
  it('un nom ne prouve rien', () => {
    expect(find([person('Jean', 'M', '', '', { first_names: 'Consul', last_name: 'de Lemaire Chevalier' })]).all).toEqual([])
  })
  it('un métier exercé par une seule personne est proposé, si l’arbre en compte assez', () => {
    const farmers = Array.from({ length: 30 }, (_, i) => person(`c${i}`, 'M', '', '', { occupation: 'Cultivateur' }))
    const rare = person('Marie', 'F', '', '', { occupation: 'Plumassière' })
    expect(find([...farmers, rare]).maybe).toEqual([['Marie', 'metier', 'Plumassière']])
    expect(find([rare]).maybe).toEqual([])
    expect(find([...farmers, person('Luc', 'M', '', '', { occupation: 'Sabotier' })]).maybe).toEqual([])
  })
})

it('vies très longues, sauf quand une date est incertaine', () => {
  expect(find([person('Anne', 'F', '3 mars 1803', '1er mai 1900')]).all).toEqual([['Anne', 'longevite', 'A vécu 97 ans, de 1803 à 1900']])
  expect(find([person('Anne', 'F', 'vers 1803', '1900')]).all).toEqual([])
})

it('garde les personnes qui ont une page Wikipédia', () => {
  const p = person('Victor', 'M', '1802', '', { occupation: 'écrivain', wikipedia_url: 'https://fr.wikipedia.org/wiki/X' })
  expect(find([p]).all).toEqual([['Victor', 'metier', 'écrivain'.replace('é', 'É')], ['Victor', 'connu', 'Écrivain']])
})

describe('les choix faits à la main l’emportent', () => {
  const mayor = noted('', { occupation: 'Maire' })
  it('retirer, puis pouvoir remettre', () => {
    const r = find([mayor], [pick('charge', { hidden: true })])
    expect(r.all).toEqual([])
    expect(r.hidden.map((f) => [f.reason, f.detected])).toEqual([['charge', 'Maire']])
  })
  it('changer la phrase, ou garder celle de la fiche', () => {
    expect(find([mayor], [pick('charge', { text: 'Maire vingt ans' })]).all).toEqual([['Jean', 'charge', 'Maire vingt ans']])
    expect(find([mayor], [pick('charge')]).all).toEqual([['Jean', 'charge', 'Maire']])
  })
  it('ajouter quelqu’un, même pour une raison inconnue de cette version', () => {
    const r = find([noted('')], [pick('destin', { text: 'Parti à pied' }), pick('nouvelle', { text: 'Autre' })])
    expect(r.all).toEqual([['Jean', 'destin', 'Parti à pied'], ['Jean', 'nouvelle', 'Autre']])
    expect(r.shown.every((f) => f.manual && !f.detected)).toBe(true)
  })
})

it('coupe une longue phrase à un mot entier', () => {
  expect(shorten('un deux trois', 9)).toBe('un deux…')
})

it('l’aperçu se lit en clair', () => {
  const row = (after: Partial<Highlight> | null, before: Partial<Highlight> | null = null) =>
    describeRows([{ tbl: 'highlights', op: before ? (after ? 'update' : 'delete') : 'insert', key: {}, before, after }], {
      tree: { id: 't', name: '', root_person_id: null, created_at: '' }, persons: [person('Jean', 'M')], parentLinks: [], unions: [], documents: [], documentPersons: [],
    })[0]
  const base = pick('charge', { text: 'Maire' })
  expect(row(base).title).toBe('Jean Test sera dans « Maires et notables »')
  expect(row(base).fields).toEqual([{ label: 'Pourquoi', before: '', after: 'Maire' }])
  expect(row({ ...base, hidden: true }).title).toBe('Jean Test ne sera plus dans « Maires et notables »')
  expect(row(null, base).title).toContain('décide de nouveau seule')
})
