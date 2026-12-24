import { describe, expect, it } from 'vitest'
import { buildIndex } from './family'
import { currentSteps, duration, factOps, maybeLiving, planText, stepText, suggestions, usageText, type FoundFact, type ResearchStep } from './research'
import { person } from './test-helpers'
import type { TreeData } from './types'

const link = (parent_id: string, child_id: string) => ({ tree_id: 't', parent_id, child_id })
const living = { is_deceased: false }
const persons = [
  person('moi', 'F', '1980', '', living),
  person('pere', 'M', '1950', '', living),
  person('mere', 'F', '1952', '2010'),
  person('gp', 'M', '1920', '1990'),
  person('gm', 'F', '1890', '', living),
  person('sansnom', 'F', '', '', { first_names: 'X', last_name: '' }),
]
const parentLinks = [link('pere', 'moi'), link('mere', 'moi'), link('gp', 'pere'), link('sansnom', 'gp'), link('gm', 'mere')]
const index = buildIndex({ persons, parentLinks, unions: [] })
const data = { tree: { id: 't', name: '', root_person_id: 'moi', created_at: '' }, persons, parentLinks, unions: [], documents: [], documentPersons: [] } as TreeData

describe('qui chercher', () => {
  it('ne propose que des ancêtres décédés à qui il manque un parent, les plus proches d’abord', () => {
    expect(suggestions(data, index, []).map((p) => p.id)).toEqual(['mere', 'gp', 'gm'])
    expect(suggestions(data, index, [{ person_id: 'mere', goal: 'parents' }, { person_id: 'gp', goal: 'vie' }]).map((p) => p.id)).toEqual(['gp', 'gm'])
    expect(suggestions(data, index, [], 1)).toHaveLength(1)
    expect(suggestions({ ...data, persons: [] }, buildIndex({ persons: [], parentLinks: [], unions: [] }), [])).toEqual([])
  })

  it('compte comme peut-être vivante une personne sans décès connu', () => {
    const alone = (p: ReturnType<typeof person>, kids: ReturnType<typeof person>[] = []) =>
      maybeLiving(p, buildIndex({ persons: [p, ...kids], parentLinks: kids.map((k) => link(p.id, k.id)), unions: [] }), 2026)
    expect(alone(person('a', 'M', '', '', living))).toBe(true)
    expect(alone(person('a', 'M', '', '', living), [person('b', 'F', '1930')])).toBe(false)
    expect(alone(person('a', 'M', '1927', '', living))).toBe(true)
    expect(alone(person('a', 'M', '1926', '', living))).toBe(false)
  })
})

describe('suivi', () => {
  const plan = { plan_used: null, plan_window: '', plan_resets: null }
  const s = (kind: ResearchStep['kind'], text: string, agent = '', ok: boolean | null = true): ResearchStep => ({ kind, text, agent, ok })
  it('montre où en est chaque enquêteur', () => {
    const steps = [s('enqueteur', 'Livres', '', null), s('enqueteur', 'Registres', '', true), s('cherche', 'a', 'Livres'), s('ouvre', 'https://www.exemple.fr/x', 'Livres', null)]
    expect(currentSteps(steps)).toEqual([{ agent: 'Livres', step: steps[3] }])
    expect(currentSteps([])).toEqual([])
    expect(stepText(steps[3])).toBe('Page : exemple.fr')
  })
  it('dit ce que la recherche a consommé', () => {
    expect(usageText({ searches: 1, pages: 3, tokens: 12_345, ...plan }).replace(/\s/g, ' ')).toBe('1 recherche, 3 pages ouvertes, 12 000 jetons')
    expect(usageText({ searches: 0, pages: 0, tokens: 0, ...plan })).toBe('')
    const used = { searches: 0, pages: 0, tokens: 0, plan_used: 0.94, plan_window: 'seven_day', plan_resets: 1798178400 }
    expect(planText(used, 1798100000_000)).toMatch(/^94 % de la limite de la semaine déjà utilisés, remise à zéro \p{L}+ à \d\d:\d\d$/u)
    expect(planText(used, 1798178400_000)).toBe('')
    expect(duration('2026-01-01T10:00:00Z', '2026-01-01T10:03:10Z')).toBe('3 min')
  })
})

describe('garder un renseignement', () => {
  const fact: FoundFact = {
    field: 'death_date',
    value: '02/03/1990',
    why: '',
    sources: [{ title: 'Relevé', url: 'https://exemple.fr/a', kind: 'releve', extract: 'mort\n en 1990', check: 'inconnue' }],
  }
  it('garde la source, l’ancienne valeur et les notes déjà écrites', () => {
    const [op] = factOps(person('gp', 'M', '1920', '1990', { notes: 'Aimait la pêche.\n', is_deceased: false }), fact)
    expect(op).toEqual({
      op: 'update_person',
      id: 'gp',
      values: {
        death_date: '02/03/1990',
        is_deceased: true,
        notes:
          'Aimait la pêche.\n\nDate du décès : 02/03/1990. Trouvé par l’IA, à vérifier. Avant, la fiche disait : 1990.\nSource : Relevé (relevé), https://exemple.fr/a (adresse non vérifiée) : « mort en 1990 »',
      },
    })
  })
})
