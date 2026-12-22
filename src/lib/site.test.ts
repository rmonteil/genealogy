import { beforeAll, describe, expect, it } from 'vitest'
import { person } from './test-helpers'
import type { SiteBundle } from './site'

const bundle: SiteBundle = {
  format: 2,
  generated_at: '2026-12-21',
  living: 'nom',
  tree: {
    tree: { id: 't', name: 'Famille', root_person_id: 'a', created_at: '' },
    persons: [person('a', 'M', '1888', '1950', { birth_place: 'Cardaillac (Lot)' })],
    parentLinks: [],
    unions: [],
    documents: [],
    documentPersons: [],
  },
  sources: { sources: [], citations: [] },
  readings: [
    { id: 'r1', tree_id: 't', document_id: 'd', tool: 'Claude', text: 'ancienne', status: 'a-verifier', created_at: '2026-01-01' },
    { id: 'r2', tree_id: 't', document_id: 'd', tool: 'Claude', text: 'récente', status: 'verifiee', created_at: '2026-06-01' },
  ],
  places: [{ name: 'Cardaillac (Lot)', status: 'trouve', lat: 44.68, lon: 2.01, label: 'Cardaillac, Lot', precision: '', method: 1 }],
  private: ['vivant'],
}

let site: typeof import('./site')
beforeAll(async () => {
  // le site lit ses données au chargement du module, comme donnees.js avant l'interface
  ;(globalThis as { window?: unknown }).window = { ARBRE: bundle }
  site = await import('./site')
})

describe('site familial', () => {
  it('se reconnaît à ses données', () => {
    expect(site.isSite).toBe(true)
    expect(site.isPrivate('vivant')).toBe(true)
    expect(site.isPrivate('a')).toBe(false)
  })

  it('répond aux lectures depuis les données exportées', async () => {
    expect(await site.siteCall('load_tree')).toBe(bundle.tree)
    const readings = await site.siteCall<Array<{ id: string }>>('list_document_readings', { document_id: 'd' })
    expect(readings.map((r) => r.id)).toEqual(['r2', 'r1'])
    const places = await site.siteCall<Array<{ name: string; lat: number | null }>>('list_places', { names: [' cardaillac  (lot)', 'Figeac'] })
    expect(places).toEqual([
      expect.objectContaining({ name: ' cardaillac  (lot)', lat: 44.68 }),
      expect.objectContaining({ name: 'Figeac', lat: null, status: 'introuvable' }),
    ])
  })

  it('refuse toute modification', async () => {
    await expect(site.siteCall('update_person', { id: 'a' })).rejects.toThrow(/lecture seule/)
  })

  it('trouve les documents à côté de la page', () => {
    expect(site.siteFileUrl('t/a b.jpg')).toBe('documents/t/a%20b.jpg')
  })
})
