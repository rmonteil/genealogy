import { describe, expect, it } from 'vitest'
import { buildIndex } from './family'
import { ancestorsOf, placeGroups, placeKey, yearsOf } from './places'
import type { Person, Union } from './types'

const person = (id: string, birth_place = '', birth_date = '', death_place = '', death_date = ''): Person => ({
  id, tree_id: 't', first_names: id, last_name: 'X', birth_name: '', sex: 'U', birth_date, birth_place,
  death_date, death_place, is_deceased: false, occupation: '', notes: '', photo_document_id: null, wikipedia_url: '',
})
const union = (a: string, b: string, place: string, date: string): Union => ({
  id: `${a}-${b}`, tree_id: 't', person1_id: a, person2_id: b, kind: 'mariage', date, place, ended: false,
})

describe('lieux de la carte', () => {
  const persons = [
    person('jean', 'Cardaillac', '1888', 'Figeac', '1950'),
    person('elise', ' cardaillac ', '1902'),
    person('enfant', 'Figeac', '1925'),
  ]
  const unions = [union('jean', 'elise', 'Saint-Bressou', '1921')]

  it('regroupe les événements par lieu, sans tenir compte des majuscules', () => {
    const groups = placeGroups({ persons, unions })
    expect(groups.map((g) => g.name)).toEqual(['Cardaillac', 'Figeac', 'Saint-Bressou'])
    expect(groups[0].events.map((e) => e.personIds[0])).toEqual(['jean', 'elise'])
    expect(groups[1].events.map((e) => e.date)).toEqual(['1925', '1950'])
    expect(groups[2].events[0]).toMatchObject({ kind: 'mariage', personIds: ['jean', 'elise'] })
  })

  it('fusionne les orthographes à tirets ou espaces et garde la plus fréquente', () => {
    const ps = [person('a', 'Bettainvillers (Meurthe et Moselle)'), person('b', 'Bettainvillers (Meurthe-et-Moselle)'), person('c', 'Bettainvillers (Meurthe-et-Moselle)')]
    const groups = placeGroups({ persons: ps, unions: [] })
    expect(groups).toHaveLength(1)
    expect(groups[0].name).toBe('Bettainvillers (Meurthe-et-Moselle)')
    expect(groups[0].events).toHaveLength(3)
  })

  it('peut se limiter à certaines personnes', () => {
    const groups = placeGroups({ persons, unions }, new Set(['enfant']))
    expect(groups.map((g) => g.name)).toEqual(['Figeac'])
  })

  it('place aussi les lieux de vie, avec leur adresse', () => {
    const home = { id: 'r', tree_id: 't', person_id: 'enfant', place: 'Saint-Bressou', address: 'le bourg', date: '1950', citation_id: null }
    const groups = placeGroups({ persons, unions, residences: [home] })
    expect(groups.find((g) => g.name === 'Saint-Bressou')!.events[1]).toMatchObject({ kind: 'residence', personIds: ['enfant'], address: 'le bourg' })
  })

  it('trouve les ancêtres', () => {
    const index = buildIndex({
      persons,
      unions,
      parentLinks: [
        { tree_id: 't', parent_id: 'jean', child_id: 'enfant' },
        { tree_id: 't', parent_id: 'elise', child_id: 'enfant' },
      ],
    })
    expect([...ancestorsOf(index, 'enfant')].sort()).toEqual(['elise', 'enfant', 'jean'])
  })

  it('normalise les noms et résume les années', () => {
    expect(placeKey('  Saint-Céré   (Lot) ')).toBe('saint céré (lot)')
    expect(placeKey('Bettainvillers (Meurthe-et-Moselle)')).toBe(placeKey('Bettainvillers (Meurthe et Moselle)'))
    expect(placeKey('L\u2019Isle-Jourdain')).toBe("l'isle jourdain")
    expect(yearsOf([{ kind: 'naissance', date: 'vers 1850', personIds: [] }, { kind: 'deces', date: '1921', personIds: [] }])).toBe('1850 – 1921')
    expect(yearsOf([])).toBe('')
  })
})
