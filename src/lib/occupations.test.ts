import { describe, expect, it } from 'vitest'
import { countTrades, tradesOf } from './occupations'

const names = (s: string) => tradesOf(s).map((t) => t.name)

describe('métiers d’une fiche', () => {
  it('féminin, pluriel, majuscules et accents', () => {
    for (const s of ['Cultivatrice', 'cultivateurs', 'CULTIVATEUR', 'Cultivatrices']) expect(names(s)).toEqual(['cultivateur'])
    expect(names('Meunière')).toEqual(['meunier'])
    expect(names('Marchande fruitière')).toEqual(['marchand fruitier'])
    expect(names('Employée de commerce (1915), commerçante')).toEqual(['employé de commerce', 'commerçant'])
    expect(tradesOf('epicier')[0].key).toBe(tradesOf('Épicière')[0].key)
    expect(names('Bourgeois')).toEqual(names('Bourgeoise'))
  })
  it('laisse de côté le statut, le lieu et la date', () => {
    expect(names('Cultivateur Propriétaire')).toEqual(['cultivateur'])
    expect(names('Cultivateur, propriétaire')).toEqual(['cultivateur'])
    expect(names('Propriétaire')).toEqual(['propriétaire'])
    expect(names('Notaire royal à Cahors')).toEqual(['notaire'])
    expect(names('Meunier au Moulin Neuf (Lot)')).toEqual(['meunier'])
    expect(names('Échevin de justice en 1569')).toEqual(['échevin'])
    expect(names('Échevin en 1569 et 1580')).toEqual(['échevin'])
    expect(names('Maître cordonnier')).toEqual(['cordonnier'])
    expect(names('Sans profession')).toEqual([])
  })
  it('sépare plusieurs métiers', () => {
    expect(names('Brassier et cultivateur')).toEqual(['brassier', 'cultivateur'])
    expect(names('Brassier Cultivateur')).toEqual(['brassier', 'cultivateur'])
    expect(names('Charpentier, puis garde champêtre')).toEqual(['charpentier', 'garde champêtre'])
    expect(names('Tisserand -Travailleur')).toEqual(['tisserand', 'travailleur'])
  })
  it('ne confond pas des métiers différents', () => {
    expect(names('Tailleur de pierre')).toEqual(['tailleur de pierre'])
    expect(names('Facteur aux chemins de fer')).toEqual(['facteur aux chemins de fer'])
    expect(names('Garçon meunier')).toEqual(['garçon meunier'])
    expect(names('Maître échevin')).toEqual(['maître échevin'])
    expect(names('Maître d’école')).toEqual(["maître d'école"])
    expect(names('Ouvrière agricole')).toEqual(['ouvrier agricole'])
    expect(names('Ménagère')).toEqual(['ménagère'])
    expect(names('Marchand boulanger')).toEqual(['marchand boulanger'])
    const all = ['Laboureur', 'Cultivateur', 'Fermier', 'Agriculteur', 'Journalier', 'Manouvrier']
    expect(countTrades(all)).toHaveLength(all.length)
  })
})

it('compte les groupes et garde les formes d’origine', () => {
  expect(countTrades(['Cultivatrice', 'Cultivatrice', 'Cultivateur propriétaire', 'Brassier et cultivateur', 'Lingère', ''])).toEqual([
    {
      label: 'Cultivateur',
      count: 4,
      forms: [
        { label: 'Cultivatrice', count: 2 },
        { label: 'Brassier et cultivateur', count: 1 },
        { label: 'Cultivateur propriétaire', count: 1 },
      ],
    },
    { label: 'Brassier', count: 1, forms: [{ label: 'Brassier et cultivateur', count: 1 }] },
    { label: 'Lingère', count: 1, forms: [{ label: 'Lingère', count: 1 }] },
  ])
})
