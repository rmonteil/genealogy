import { describe, expect, it } from 'vitest'
import { searchLinks } from './searchLinks'
import type { Person } from './types'

const p: Person = {
  id: 'p', tree_id: 't', first_names: 'Jean David', last_name: 'Monteil', birth_name: '', sex: 'M',
  birth_date: '25/02/1888', birth_place: 'Cardaillac (46)', death_date: '1950', death_place: '',
  is_deceased: true, occupation: '', notes: '', photo_document_id: null, wikipedia_url: '',
}

describe('liens de recherche', () => {
  it('pré-remplit Geneanet et FamilySearch', () => {
    const [g, f] = searchLinks(p).map((l) => new URL(l.url))
    expect(g.host).toBe('www.geneanet.org')
    expect(g.searchParams.get('nom')).toBe('Monteil')
    expect(g.searchParams.get('prenom')).toBe('Jean')
    expect(g.searchParams.get('place__0__')).toBe('Cardaillac')
    expect(f.searchParams.get('q.surname')).toBe('Monteil')
    expect(f.searchParams.get('q.birthLikeDate.from')).toBe('1886')
    expect(f.searchParams.get('q.deathLikeDate.to')).toBe('1951')
  })
  it('préfère le nom de naissance et ne fait rien sans nom', () => {
    expect(new URL(searchLinks({ ...p, birth_name: 'Périé' })[0].url).searchParams.get('nom')).toBe('Périé')
    expect(searchLinks({ ...p, last_name: '', birth_name: '' })).toEqual([])
  })
})
