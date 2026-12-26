import { describe, expect, it, vi } from 'vitest'
import { buildIndex } from './family'
import { personShortcuts, type ShortcutContext } from './personShortcuts'
import { person } from './test-helpers'

const persons = [person('pere', 'M'), person('moi', 'F')]
const index = buildIndex({
  persons,
  parentLinks: [{ tree_id: 't', parent_id: 'pere', child_id: 'moi' }],
  unions: [],
})
const context = (o: Partial<ShortcutContext> = {}): ShortcutContext => ({
  person: persons[1],
  index,
  canEdit: true,
  treeUrl: '/arbre/t',
  pathname: '/arbre/t/statistiques',
  go: vi.fn(),
  showSheet: vi.fn(),
  center: vi.fn(),
  edit: vi.fn(),
  addDocuments: vi.fn(),
  addRelative: vi.fn(),
  highlight: vi.fn(),
  searchDeath: vi.fn(),
  remove: vi.fn(),
  ...o,
})
const labels = (o?: Partial<ShortcutContext>) => {
  const { main, more } = personShortcuts(context(o))
  return { main: main.map((i) => i.label), more: more.map((i) => i.label) }
}

describe('raccourcis d’une personne', () => {
  it('reste court, avec la suppression seulement dans « Plus d’actions »', () => {
    const { main, more } = labels()
    expect(main).toEqual(['Voir sa fiche', 'Voir dans l’arbre', 'Voir ses lignées', 'Ajouter un proche', 'Ajouter des documents', 'Modifier'])
    expect(more.at(-1)).toBe('Supprimer de l’arbre')
  })

  it('ne propose pas la fiche déjà ouverte à côté du dessin', () => {
    expect(labels({ pathname: '/arbre/t', showSheet: undefined }).main).not.toContain('Voir sa fiche')
  })

  it('propose les pistes de la personne, sans dépasser six entrées', () => {
    const showLeads = vi.fn()
    expect(labels({ leads: 0, showLeads }).main).not.toContain('Voir sa piste')
    const { main, more } = labels({ leads: 2, showLeads })
    expect(main).toEqual(['Voir sa fiche', 'Voir dans l’arbre', 'Voir ses lignées', 'Voir ses pistes (2)', 'Ajouter un proche', 'Modifier'])
    expect(more[0]).toBe('Ajouter des documents')
    personShortcuts(context({ leads: 1, showLeads })).main.find((i) => i.label === 'Voir sa piste')!.onSelect!()
    expect(showLeads).toHaveBeenCalled()
  })

  it('propose les oncles, tantes et cousins quand il y en a, sans dépasser six entrées', () => {
    const showCousins = vi.fn()
    expect(labels({ showCousins }).main).not.toContain('Voir ses oncles, tantes et cousins')
    const people = [person('gp', 'M'), person('oncle', 'M'), ...persons]
    const link = (parent_id: string, child_id: string) => ({ tree_id: 't', parent_id, child_id })
    const wide = buildIndex({ persons: people, parentLinks: [link('gp', 'pere'), link('gp', 'oncle'), link('pere', 'moi')], unions: [] })
    const own = { index: wide, showCousins }
    expect(labels(own).main).toEqual(['Voir sa fiche', 'Voir dans l’arbre', 'Voir ses oncles, tantes et cousins', 'Voir ses lignées', 'Ajouter un proche', 'Modifier'])
    const both = labels({ ...own, leads: 1, showLeads: vi.fn() })
    expect(both.main).toHaveLength(6)
    expect(both.more.slice(0, 2)).toEqual(['Voir ses lignées', 'Ajouter des documents'])
    personShortcuts(context(own)).main[2].onSelect!()
    expect(showCousins).toHaveBeenCalled()
  })

  it('propose les frères et sœurs quand il y en a, sans dépasser six entrées', () => {
    const showSiblings = vi.fn()
    expect(labels({ showSiblings }).main).not.toContain('Voir ses frères et sœurs')
    const link = (parent_id: string, child_id: string) => ({ tree_id: 't', parent_id, child_id })
    const wide = buildIndex({
      persons: [person('gp', 'M'), person('oncle', 'M'), person('soeur', 'F'), ...persons],
      parentLinks: [link('gp', 'pere'), link('gp', 'oncle'), link('pere', 'moi'), link('pere', 'soeur')],
      unions: [],
    })
    const own = { index: wide, showSiblings }
    expect(labels(own).main).toEqual(['Voir sa fiche', 'Voir dans l’arbre', 'Voir ses frères et sœurs', 'Voir ses lignées', 'Ajouter un proche', 'Modifier'])
    const full = labels({ ...own, showCousins: vi.fn(), leads: 1, showLeads: vi.fn() })
    expect(full.main).toHaveLength(6)
    expect(full.more.slice(0, 3)).toEqual(['Modifier', 'Voir ses lignées', 'Ajouter des documents'])
    personShortcuts(context(own)).main[2].onSelect!()
    expect(showSiblings).toHaveBeenCalled()
  })

  it('depuis l’arbre complet, propose la vue habituelle, même pour la personne au centre', () => {
    expect(labels({ pathname: '/arbre/t', centerId: 'moi', otherView: true }).main).toContain('Voir ses ancêtres et descendants')
  })

  it('ne propose pas d’aller là où l’on est déjà', () => {
    expect(labels({ pathname: '/arbre/t/personne/moi' }).main).not.toContain('Voir sa fiche')
    expect(labels({ pathname: '/arbre/t', centerId: 'moi' }).main).not.toContain('Voir dans l’arbre')
    expect(labels({ pathname: '/arbre/t', centerId: 'pere' }).main).toContain('Mettre au centre de l’arbre')
    expect(labels({ pathname: '/arbre/t/lignees', centerId: 'moi' }).main).toEqual(expect.not.arrayContaining(['Voir ses lignées']))
  })

  it('propose la recherche avec l’IA seulement quand elle est possible', () => {
    expect(labels().more).not.toContain('Chercher avec l’IA…')
    expect(labels({ research: vi.fn() }).more).toContain('Chercher avec l’IA…')
  })

  it('propose d’ouvrir l’arbre sur cette personne, sauf si c’est déjà elle', () => {
    expect(labels().more).not.toContain('Ouvrir l’arbre sur cette personne')
    const openOn = vi.fn()
    personShortcuts(context({ openOn })).more.find((i) => i.label === 'Ouvrir l’arbre sur cette personne')!.onSelect!()
    expect(openOn).toHaveBeenCalled()
  })

  it('ne propose pas un parent déjà connu', () => {
    const c = context()
    const add = personShortcuts(c).main.find((i) => i.label === 'Ajouter un proche')!
    expect(add.items!.map((i) => i.label)).toEqual(['Sa mère', 'Un conjoint', 'Un enfant'])
    add.items![0].onSelect!()
    expect(c.addRelative).toHaveBeenCalledWith('mother')
  })

  it('site familial : rien qui modifie, imprime ou envoie', () => {
    expect(labels({ canEdit: false })).toEqual({
      main: ['Voir sa fiche', 'Voir dans l’arbre', 'Voir ses lignées'],
      more: ['Lien de parenté avec…', 'Statistiques de sa branche'],
    })
  })
})
