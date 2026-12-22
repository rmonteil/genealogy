import { describe, expect, it } from 'vitest'
import type { Place, PlaceHit } from './api'
import { GEOCODE_METHOD, isStale, locate, parsePlace, parseWithTree, suggest, usualCountries } from './geocode'

const hit = (label: string, country: string, kind = 'village', extra: Partial<PlaceHit> = {}): PlaceHit => ({
  lat: 1, lon: 2, label, name: label.split(',')[0], category: 'place', kind, country, ...extra,
})

/** Faux service : répond par question exacte (« pays|recherche »), et note ce qui a été demandé. */
function service(answers: Record<string, PlaceHit[]>) {
  const asked: string[] = []
  return {
    asked,
    search: async (query: string, countries: string) => {
      asked.push(`${countries}|${query}`)
      return answers[`${countries}|${query}`] ?? []
    },
  }
}

describe('lecture d’un lieu', () => {
  const read = (s: string) => {
    const p = parsePlace(s)
    return [p.towns.join('+'), p.spots.join('+'), p.region ?? '', p.countries.join()].join('|')
  }
  it('sépare hameau, commune, région et pays', () => {
    expect(read('hameau Bosco, Locana (province de Turin, Italie)')).toBe('locana|bosco|turin|it')
    expect(read('Saint-Géry - Lieu Dit Lafon, Lot (F)')).toBe('saint gery|lafon|lot|fr')
    expect(read('Cahors (Lot), paroisse Saint-Thomas')).toBe('cahors||lot|fr')
    expect(read('12 rue Haute - Luxembourg ville')).toBe('luxembourg|12 rue haute||lu')
    expect(read('Arlon, Belgique W (prov de Luxembourg)')).toBe('arlon||luxembourg|be')
    expect(read('Echternach LUXEMBOURG')).toBe('echternach|||lu')
    expect(read('Sarrebourg-Moselle-Lorraine-France')).toBe('sarrebourg||moselle|fr')
    expect(read('Paris-IVème (Paris)')).toBe('paris|paris 4e arrondissement|paris|fr')
  })
  it('écarte les remarques et garde les noms qui ressemblent à des lieux-dits', () => {
    expect(read('Évry (Essonne), en maison de retraite')).toBe('evry||essonne|fr')
    expect(read('Aurillac (Cantal) [natif de]')).toBe('aurillac||cantal|fr')
    expect(read('Créteil (Seine, auj. Val-de-Marne)')).toBe('creteil||val de marne|fr')
    expect(read('Saint-Martin(-Labouval), Lot')).toBe('saint martin labouval||lot|fr')
    expect(read('Château-du-Loir (Sarthe)')).toBe('chateau du loir||sarthe|fr')
    expect(read('Turin (Italie)')).toBe('turin|||it')
    expect(read('Metz (Moselle, Allemagne)')).toBe('metz||moselle|fr')
  })
  it('profite des autres lieux de l’arbre quand le pays n’est pas écrit', () => {
    const all = ['Gramat (Lot)', 'Vallières (Moselle)', 'Vallières (Oise)', 'Eischen (Luxembourg)', 'Eischen (Belgique)'].map(parsePlace)
    expect(parseWithTree('Gramat', all)).toMatchObject({ region: 'lot', countries: ['fr'] })
    expect(parseWithTree('Vallières', all)).toMatchObject({ region: null, countries: ['fr'] })
    expect(parseWithTree('Eischen', all)).toMatchObject({ countries: [] })
    expect(usualCountries(all)).toEqual(['fr', 'lu', 'be'])
  })
})

describe('position d’un lieu', () => {
  const locana = hit('Locana, Turin, Piémont, Italie', 'it')

  it('un hameau introuvable se place sur sa commune, jamais sur un homonyme lointain', async () => {
    const s = service({ 'it|locana, turin': [locana], '|bosco': [hit('Bosco, Sulawesi du Sud, Indonésie', 'id')] })
    expect(await locate(parsePlace('hameau Bosco, Locana (province de Turin, Italie)'), s.search)).toEqual({ hit: locana, precision: 'commune' })
    // toutes les questions sont limitées à l'Italie
    expect(s.asked).toEqual(['it|bosco, locana, turin', 'it|locana, turin'])
  })
  it('place le hameau lui-même quand il est connu dans cette commune', async () => {
    const h = hit('Chiesa, Locana, Turin, Piémont, Italie', 'it', 'hamlet')
    const s = service({ 'it|chiesa, locana, turin': [h] })
    expect(await locate(parsePlace('hameau Chiesa, Locana (province de Turin, Italie)'), s.search)).toEqual({ hit: h, precision: '' })
  })
  it('comprend « commune, hameau » comme « hameau, commune »', async () => {
    const h = hit('Le Mas, Assier, Cahors, Lot, France', 'fr', 'hamlet')
    const s = service({ 'fr|le mas, assier, lot': [h] })
    expect((await locate(parsePlace('Assier, Le Mas (Lot)'), s.search))?.hit).toBe(h)
  })
  it('refuse un résultat hors du pays ou de la région, une rue ou un sommet', async () => {
    const s = service({
      'fr|vallieres, moselle': [
        hit('Vallières, Beauvais, Oise, France', 'fr'),
        hit('Vallières, Moselle, Allemagne', 'de'),
        hit('Rue de Vallières, Metz, Moselle, France', 'fr', 'road', { category: 'highway' }),
        hit('Vallières, Metz, Moselle, Grand Est, France', 'fr'),
      ],
    })
    expect((await locate(parsePlace('Vallières (Moselle)'), s.search))?.hit.label).toBe('Vallières, Metz, Moselle, Grand Est, France')
  })
  it('anciens départements et noms italiens', async () => {
    const m = hit('Montreuil, Bobigny, Seine-Saint-Denis, France', 'fr', 'city')
    expect((await locate(parsePlace('Montreuil (Seine)'), service({ 'fr|montreuil, seine': [m] }).search))?.hit).toBe(m)
    expect((await locate(parsePlace('Locana (Piemonte)'), service({ 'it|locana, piemonte': [locana] }).search))?.hit).toBe(locana)
  })
  it('signale une région différente, et renonce entre deux homonymes', async () => {
    const sierck = hit('Sierck, Meurthe-et-Moselle, France', 'fr')
    const s = service({ 'fr|sierck': [sierck] })
    expect(await locate(parsePlace('Sierck (Moselle)'), s.search)).toEqual({ hit: sierck, precision: 'a-verifier' })
    const two = service({ 'fr|sierck': [sierck, hit('Sierck, Orne, France', 'fr', 'village', { lat: 5 })] })
    expect(await locate(parsePlace('Sierck (Moselle)'), two.search)).toBeNull()
  })
  it('nom plus court sur la carte, dans la même région', async () => {
    const h = hit('Saint-Martin, Cahors, Lot, France', 'fr')
    const s = service({ 'fr|saint martin, lot': [h] })
    expect(await locate(parsePlace('Saint-Martin-Labouval (Lot)'), s.search)).toEqual({ hit: h, precision: 'a-verifier' })
  })
  it('sans pays écrit, cherche d’abord dans les pays de la famille', async () => {
    const h = hit('Joinville, Meurthe-et-Moselle, France', 'fr')
    const s = service({ 'fr,it|joinville': [h] })
    expect((await locate(parsePlace('Joinville'), s.search, ['fr', 'it']))?.hit).toBe(h)
    expect(s.asked).toEqual(['fr,it|joinville'])
  })
  it('propose la commune quand le texte entier ne donne rien', async () => {
    const s = service({ 'it|locana, turin': [locana] })
    expect(await suggest('hameau Bosco, Locana (province de Turin, Italie)', s.search)).toEqual([locana])
  })
})

describe('positions déjà enregistrées', () => {
  const place = (label: string, extra: Partial<Place> = {}): Place => ({
    name: '', status: 'trouve', lat: 1, lon: 2, label, precision: '', method: 0, ...extra,
  })
  const locana = parsePlace('Locana (province de Turin, Italie)')
  it('ne cherche de nouveau que les positions douteuses', () => {
    expect(isStale(place('Locana, Turin, Piémont, Italie'), locana)).toBe(false)
    expect(isStale(place('Bosco, Sulawesi du Sud, Indonésie'), locana)).toBe(true)
    expect(isStale(place('Via Locana, Turin, Piémont, Italie'), locana)).toBe(true)
    expect(isStale(place('', { status: 'introuvable' }), locana)).toBe(true)
    expect(isStale(place('', { status: 'introuvable', method: GEOCODE_METHOD }), locana)).toBe(false)
    expect(isStale(place('n’importe où', { status: 'manuel' }), locana)).toBe(false)
  })
})
