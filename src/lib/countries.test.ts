import { describe, expect, it } from 'vitest'
import { describeStays, staysOf, territoryOf, type Territory } from './countries'
import { buildIndex } from './family'
import { eventsDuring, markingEvents } from './history'
import { person } from './test-helpers'
import { chosenItems, historyNote, lifeTimeline, originsOf } from './timeline'

const INGRIA = 'Ingria (province de Turin, Italie)'
const link = (parent_id: string, child_id: string) => ({ tree_id: 't', parent_id, child_id })

describe('pays d’un lieu', () => {
  it.each([
    [INGRIA, 'it'],
    ['Verceil (Italie)', 'it'],
    ['Ingria, Torino, Piemonte', 'it'],
    ['Grevenmacher LUXEMBOURG', 'lu'],
    ['132 Grand Rue - Luxembourg ville', 'lu'],
    ['Udange - Arlon, Belgique W (prov de Luxembourg)', 'be'],
    ['Londres (Royaume-Uni)', 'gb'],
    ['Montréal (Québec, Canada)', 'ca'],
    ['Basse-Terre (Guadeloupe, France)', 'ant'],
    ['Dublin (Irlande)', 'autre'],
    ['Vienne (Autriche)', 'autre'],
    ['Vienne (Isère)', 'fr'],
    ['Cuvry (Moselle)', 'am'],
    ['Haute-Rentgen - Basse-Rentgen, Moselle (Fra)', 'am'],
    ['Buchy-Moselle-Lorraine-France', 'am'],
    ['Metz (Moselle, Allemagne)', 'am'],
    ['Bettainvillers (Meurthe et Moselle)', 'fr'],
    ['Nice (Alpes-Maritimes)', 'sav'],
    ['Rome (Lot)', 'fr'],
    ['Paris 8e', 'fr'],
    ['Paris 13e (place d’Italie)', 'fr'],
    ['Roissy-en-France (Val-d’Oise)', 'fr'],
    ['Allemagne-en-Provence', null],
    ['12 rue de Belgique', null],
    ['Linac', null],
    ['', null],
  ])('%s', (place, expected) => expect(territoryOf(place)).toBe(expected))
})

describe('frise selon le pays', () => {
  const persons = [
    person('italien', 'M', '1842', '1918', { birth_place: INGRIA, death_place: INGRIA }),
    person('emigre', 'M', '20 août 1896', '17 mars 1959', { birth_place: INGRIA, death_place: 'Paris 19e' }),
    person('enfant', 'M', '1929', '1999', { birth_place: INGRIA, death_place: 'Ermont (Val-d’Oise)' }),
    person('sans-lieu', 'F', '1931', '1990'),
    person('mosellan', 'M', '1880', '1950', { birth_place: 'Cuvry (Moselle)', death_place: 'Cuvry (Moselle)' }),
    person('ancien', 'M', '1700', '1760', { birth_place: 'Cuvry (Moselle)' }),
    person('francais', 'M', '1880', '1950', { birth_place: 'Cardaillac (Lot)' }),
    person('lux', 'M', '1890', '1950', { birth_place: 'Grevenmacher (Luxembourg)' }),
    person('lux2', 'M', '1890', '1950', { birth_place: 'Grevenmacher' }),
    person('inconnu', 'M', '1880', '1950'),
  ]
  const index = buildIndex({ persons, parentLinks: [link('emigre', 'enfant'), link('enfant', 'sans-lieu')], unions: [] })
  const history = (id: string) => lifeTimeline(index, id, [], { history: true }).filter((i) => i.kind === 'histoire')
  const titles = (id: string) => history(id).map((i) => i.title)
  const note = (id: string) => historyNote(index, id, lifeTimeline(index, id, []))

  it('vie passée en Italie : repères italiens, aucun repère français', () => {
    expect(titles('italien')).toContain('Naissance du royaume d’Italie')
    expect(titles('italien')).not.toContain('Tour Eiffel')
    expect(titles('italien')).not.toContain('Guerre franco-prussienne')
    expect(history('italien').find((i) => i.title === 'Première Guerre mondiale')).toMatchObject({ year: 1915, origin: 'monde', originText: 'Monde · Italie' })
    expect(note('italien')).toBe('Événements choisis d’après les lieux connus de sa vie : en Italie.')
  })
  it('émigré : le pays change, les deux pays quand la date du départ est inconnue', () => {
    expect(staysOf(index, 'emigre', 1896, 1959)).toEqual([
      { from: 1896, to: 1929, territories: ['it'] },
      { from: 1930, to: 1958, territories: ['it', 'fr'] },
      { from: 1959, to: 1959, territories: ['fr'] },
    ])
    expect(titles('emigre')).toEqual(expect.arrayContaining(['Mussolini au pouvoir', 'Front populaire', 'République italienne']))
    expect(titles('emigre')).not.toContain('Séparation des Églises et de l’État')
    const ww2 = history('emigre').filter((i) => i.title === 'Seconde Guerre mondiale')
    expect(ww2).toHaveLength(1)
    expect(ww2[0].originText).toBe('Monde')
    expect(note('emigre')).toContain('en Italie jusqu’en 1929, puis en France à partir de 1959. Date du départ inconnue')
  })
  it('Moselle annexée : ni école Jules Ferry ni loi de 1905, retour à la France en 1919', () => {
    const t = titles('mosellan')
    expect(t).toContain('Code civil allemand')
    expect(t).toContain('Retour de l’Alsace-Moselle à la France')
    expect(t).not.toContain('École gratuite, laïque et obligatoire')
    expect(t).not.toContain('Séparation des Églises et de l’État')
    expect(note('ancien')).toBe('')
  })
  it('arrivée en Moselle après 1945 : une vie en France', () => {
    const late = person('tardif', 'F', '1931', '1980', { birth_place: 'Briey (Meurthe-et-Moselle)', death_place: 'Metz (Moselle)' })
    expect(staysOf(buildIndex({ persons: [late], parentLinks: [], unions: [] }), 'tardif', 1931, 1980)).toEqual([{ from: 1931, to: 1980, territories: ['fr'] }])
  })
  it('pays neutre : pas de mobilisation', () => {
    expect(history('lux').find((i) => i.title === 'Première Guerre mondiale')!.detail).not.toContain('mobilisé')
  })
  it('un lieu sans pays prend celui écrit ailleurs dans l’arbre', () => {
    expect(titles('lux2')).toEqual(titles('lux'))
  })
  it('sans lieu : ceux des parents, sinon la France, sans mention de pays', () => {
    expect(staysOf(index, 'sans-lieu', 1931, 1990)[0].territories).toEqual(['fr'])
    expect(note('inconnu')).toBe('')
    expect(new Set(history('francais').map((i) => i.originText))).toEqual(new Set(['Monde · France', 'Monde', 'Europe', 'France']))
    expect(titles('inconnu')).toEqual(titles('francais'))
  })
  it('pays sans liste propre : seulement les repères mondiaux', () => {
    const events = eventsDuring([{ from: 1900, to: 1950, territories: ['autre'] }])
    expect(events.filter((e) => !e.minor).map((e) => e.title)).toEqual(['Première Guerre mondiale', 'Grippe espagnole', 'Grande crise économique', 'Seconde Guerre mondiale'])
  })
  it('décrit un séjour unique', () => {
    expect(describeStays([{ from: 1800, to: 1850, territories: ['fr'] }])).toBe('')
  })
  it('période récente : crises et fin de l’URSS, partout', () => {
    for (const t of ['fr', 'it', 'es', 'ca', 'gb', 'ant', 'autre'] as const) {
      const found = eventsDuring([{ from: 1950, to: 2025, territories: [t] }]).map((e) => e.title)
      expect(found).toEqual(expect.arrayContaining(['Premier choc pétrolier', 'Fin de l’URSS', 'Crise financière mondiale']))
      expect(new Set(found).size).toBe(found.length)
    }
  })
  it('repères européens : une seule fois, et seulement en Europe', () => {
    const rome = (territories: Territory[]) => eventsDuring([{ from: 1950, to: 1960, territories }]).filter((e) => e.title === 'Traité de Rome')
    expect(rome(['it', 'fr'])).toHaveLength(1)
    expect(rome(['ca'])).toHaveLength(0)
    expect(rome(['es'])).toHaveLength(0)
  })
  it('Guadeloupe : ses propres repères, sans ceux de la métropole', () => {
    const found = eventsDuring([{ from: 1840, to: 1910, territories: ['ant'] }]).map((e) => e.title)
    expect(found).toEqual(expect.arrayContaining(['Abolition de l’esclavage', 'Éruption de la montagne Pelée']))
    expect(found).not.toContain('Guerre franco-prussienne')
  })
  it('choix de l’affichage : principaux ou tous, origines éteintes', () => {
    const items = lifeTimeline(index, 'enfant', [])
    expect(originsOf(items)).toEqual(['monde', 'europe', 'it', 'fr'])
    const main = chosenItems(items, { on: true, all: false, hidden: new Set() })
    const all = chosenItems(items, { on: true, all: true, hidden: new Set() })
    expect(all.length).toBeGreaterThan(main.length)
    expect(chosenItems(items, { on: true, all: true, hidden: new Set(['it']) }).some((i) => i.origin === 'it')).toBe(false)
    expect(chosenItems(items, { on: false, all: true, hidden: new Set() }).every((i) => i.kind !== 'histoire')).toBe(true)
  })
  it('récit : au plus huit repères, les mondiaux gardés jusqu’à aujourd’hui', () => {
    const found = markingEvents([{ from: 1935, to: 2024, territories: ['fr'] }]).map((e) => e.title)
    expect(found.length).toBeLessThanOrEqual(8)
    expect(found).toEqual(expect.arrayContaining(['Seconde Guerre mondiale', 'Crise financière mondiale']))
  })
})
