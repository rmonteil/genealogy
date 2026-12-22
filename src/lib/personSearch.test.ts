import { describe, expect, it } from 'vitest'
import { otherSpellings, searchPersons } from './personSearch'
import type { Person } from './types'

const person = (id: string, last_name: string, notes = '') =>
  ({ id, first_names: 'Jean', last_name, birth_name: '', birth_place: '', notes }) as Person

describe('searchPersons', () => {
  const jean = person('1', 'VALMOIS', 'Couvreur.\nAutres orthographes : de Valmoit, Valmoix.\nSource : registre de Turin.')
  const all = [jean, person('2', 'MARTIN', 'Voisin des Valmoit.')]

  it('trouve une personne par une autre orthographe de son nom', () => {
    expect(otherSpellings(jean)).toBe('de Valmoit, Valmoix.')
    expect(searchPersons(all, 'jean valmoit')).toEqual([jean])
    expect(searchPersons(all, 'Valmois')).toEqual([jean])
  })

  it('trouve une femme mariée par son nom de naissance et par son nom d’épouse', () => {
    const lea = { ...person('3', 'MARTIN'), birth_name: 'ROSSI' }
    expect(searchPersons([jean, lea], 'rossi')).toEqual([lea])
    expect(searchPersons([jean, lea], 'martin')).toEqual([lea])
  })

  it('ne cherche pas dans le reste des notes', () => {
    expect(searchPersons(all, 'Turin')).toEqual([])
  })
})
