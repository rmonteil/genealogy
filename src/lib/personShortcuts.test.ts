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

  it('propose les pistes de la personne, sans dépasser six entrées', () => {
    const showLeads = vi.fn()
    expect(labels({ leads: 0, showLeads }).main).not.toContain('Voir sa piste')
    const { main, more } = labels({ leads: 2, showLeads })
    expect(main).toEqual(['Voir sa fiche', 'Voir dans l’arbre', 'Voir ses lignées', 'Voir ses pistes (2)', 'Ajouter un proche', 'Modifier'])
    expect(more[0]).toBe('Ajouter des documents')
    personShortcuts(context({ leads: 1, showLeads })).main.find((i) => i.label === 'Voir sa piste')!.onSelect!()
    expect(showLeads).toHaveBeenCalled()
  })

  it('ne propose pas d’aller là où l’on est déjà', () => {
    expect(labels({ pathname: '/arbre/t/personne/moi' }).main).not.toContain('Voir sa fiche')
    expect(labels({ pathname: '/arbre/t', centerId: 'moi' }).main).not.toContain('Voir dans l’arbre')
    expect(labels({ pathname: '/arbre/t', centerId: 'pere' }).main).toContain('Mettre au centre de l’arbre')
    expect(labels({ pathname: '/arbre/t/lignees', centerId: 'moi' }).main).toEqual(expect.not.arrayContaining(['Voir ses lignées']))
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
