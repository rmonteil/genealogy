import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { feature } from 'topojson-client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Avatar from '../components/Avatar'
import Icon from '../components/Icon'
import Modal from '../components/Modal'
import TopAppBar from '../components/TopAppBar'
import { useUi } from '../components/ui'
import { forgetPlace, listPlaces, locatePlace, searchPlace, setPlace, tileUrlTemplate, type Place, type PlaceSuggestion } from '../lib/api'
import { fullName, yearOf } from '../lib/family'
import { ancestorsOf, EVENT_LABEL, placeGroups, placeKey, yearsOf, type EventKind, type PlaceGroup } from '../lib/places'
import { perTree } from '../lib/perTree'
import { useTree } from '../lib/TreeContext'
import type { TreeData } from '../lib/types'

const KINDS: EventKind[] = ['naissance', 'mariage', 'deces']
const KIND_FILTER_LABEL: Record<EventKind, string> = { naissance: 'Naissances', mariage: 'Mariages', deces: 'Décès' }

/** tous les lieux de l'arbre : gardés tant que l'arbre ne change pas */
const groupsOf = perTree((data: TreeData) => placeGroups(data))

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

/**
 * Carte des lieux de la famille : naissances, mariages et décès.
 * Les positions des lieux et les morceaux de carte déjà vus restent sur l'ordinateur :
 * la carte s'affiche aussi sans Internet (fond simplifié du monde pour les zones jamais vues).
 */
export default function MapPage() {
  const { data, index, canEdit } = useTree()
  const { snackbar } = useUi()
  const navigate = useNavigate()
  const treeUrl = `/arbre/${data.tree.id}`

  const [kinds, setKinds] = useState<Set<EventKind>>(() => new Set(KINDS))
  const [scope, setScope] = useState<'tous' | 'ancetres'>('tous')
  const [places, setPlaces] = useState<Map<string, Place>>(new Map())
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [offline, setOffline] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)
  const [fixing, setFixing] = useState<PlaceGroup | null>(null)

  const root = data.tree.root_person_id ? index.byId.get(data.tree.root_person_id) : undefined

  // tous les lieux de l'arbre (pour les chercher une fois pour toutes)
  const allGroups = groupsOf(data)
  // lieux affichés selon les filtres
  const groups = useMemo(() => {
    const only = scope === 'ancetres' && root ? ancestorsOf(index, root.id) : undefined
    return placeGroups(data, only)
      .map((g) => ({ ...g, events: g.events.filter((e) => kinds.has(e.kind)) }))
      .filter((g) => g.events.length > 0)
  }, [data, index, root, scope, kinds])

  // mémorisé : les ronds de la carte ne sont refaits que si ces lieux changent, pas à chaque affichage du panneau
  const located = useMemo(() => groups.filter((g) => places.get(g.key)?.lat != null), [groups, places])
  const missing = groups.filter((g) => places.get(g.key)?.status === 'introuvable')
  const waiting = groups.filter((g) => !places.has(g.key))

  // positions connues, puis recherche des lieux nouveaux, un par un
  const namesKey = allGroups.map((g) => g.key).join('|')
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const known = await listPlaces(allGroups.map((g) => g.name))
      if (cancelled) return
      const map = new Map(known.map((p) => [placeKey(p.name), p]))
      setPlaces(new Map(map))
      const todo = allGroups.filter((g) => !map.has(g.key))
      if (!todo.length) return
      setOffline(null)
      setProgress({ done: 0, total: todo.length })
      for (const [i, g] of todo.entries()) {
        try {
          const p = await locatePlace(g.name)
          if (cancelled) return
          setPlaces((prev) => new Map(prev).set(g.key, p))
          setProgress({ done: i + 1, total: todo.length })
        } catch (e) {
          if (!cancelled) setOffline((e as Error).message)
          break
        }
      }
      if (!cancelled) setProgress(null)
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [namesKey, retry])

  // ---------- la carte ----------
  const mapEl = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const markers = useRef<L.LayerGroup | null>(null)
  const fitted = useRef(false)

  useEffect(() => {
    const m = L.map(mapEl.current!, { zoomControl: false, worldCopyJump: true, minZoom: 2, maxZoom: 18 }).setView([46.5, 2.5], 5)
    L.control.zoom({ position: 'topright', zoomInTitle: 'Zoomer', zoomOutTitle: 'Dézoomer' }).addTo(m)
    L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(m)
    m.attributionControl.setPrefix(false)
    // fond simplifié du monde, toujours disponible sans Internet. Il a son propre plan, sous celui
    // des tuiles : sinon ses pays opaques recouvrent la carte détaillée et la terre reste un aplat gris.
    m.createPane('fond-simple').style.zIndex = '150'
    // dessiné sur un canevas : des milliers de points de côtes en SVG ralentissaient chaque déplacement
    const simple = L.canvas({ pane: 'fond-simple' })
    let gone = false
    void import('world-atlas/countries-50m.json').then((mod) => {
      // l'écran a pu être quitté avant la fin du chargement
      if (gone) return
      const topo = (mod as { default?: unknown }).default ?? mod
      const t = topo as Parameters<typeof feature>[0] & { objects: { countries: Parameters<typeof feature>[1] } }
      L.geoJSON(feature(t, t.objects.countries) as GeoJSON.FeatureCollection, {
        interactive: false,
        pane: 'fond-simple',
        // accepté par Leaflet pour chaque pays, mais absent de ses types
        ...({ renderer: simple } as object),
        style: { color: cssVar('--md-outline'), weight: 0.8, fillColor: cssVar('--md-surface-container-highest'), fillOpacity: 1 },
      }).addTo(m)
    })
    // carte détaillée d'OpenStreetMap, gardée en cache par l'application
    L.tileLayer(tileUrlTemplate(), {
      maxZoom: 18,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">contributeurs d’OpenStreetMap</a>, fond <a href="https://www.openstreetmap.fr/">OSM France</a>',
      className: 'osm-tiles',
    }).addTo(m)
    markers.current = L.layerGroup().addTo(m)
    map.current = m
    // fenêtre redimensionnée, tablette tournée, panneau qui change de place : la carte reprend toute sa place
    const resized = new ResizeObserver(() => m.invalidateSize())
    resized.observe(mapEl.current!)
    return () => {
      gone = true
      resized.disconnect()
      m.remove()
      map.current = null
    }
  }, [])

  // les ronds des lieux : plus il s'y est passé de choses, plus ils sont grands
  useEffect(() => {
    const layer = markers.current
    if (!layer) return
    layer.clearLayers()
    const primary = cssVar('--md-primary')
    const tertiary = cssVar('--md-tertiary')
    const surface = cssVar('--md-surface')
    // le lieu choisi est dessiné en dernier, par-dessus ses voisins
    const ordered = [...located.filter((g) => g.key !== selected), ...located.filter((g) => g.key === selected)]
    for (const g of ordered) {
      const p = places.get(g.key)!
      const isSel = g.key === selected
      L.circleMarker([p.lat!, p.lon!], {
        radius: 7 + Math.sqrt(g.events.length) * 4,
        color: isSel ? cssVar('--md-on-surface') : surface,
        weight: isSel ? 3 : 2,
        fillColor: isSel ? tertiary : primary,
        fillOpacity: 0.85,
      })
        .bindTooltip(`${g.name} · ${g.events.length} événement${g.events.length > 1 ? 's' : ''}`, { direction: 'top' })
        .on('click', () => setSelected(g.key))
        .addTo(layer)
    }
  }, [located, places, selected])

  // cadrer sur tous les lieux trouvés, une première fois
  const fitAll = () => {
    const pts = located.map((g) => places.get(g.key)!).map((p) => [p.lat!, p.lon!] as [number, number])
    if (pts.length && map.current) map.current.fitBounds(L.latLngBounds(pts), { padding: [48, 48], maxZoom: 11 })
  }
  useEffect(() => {
    if (!fitted.current && located.length && !progress) {
      fitted.current = true
      fitAll()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [located.length, progress])

  const showPlace = (g: PlaceGroup) => {
    setSelected(g.key)
    const p = places.get(g.key)
    if (p?.lat != null) map.current?.flyTo([p.lat, p.lon!], Math.max(map.current.getZoom(), 9), { duration: 0.6 })
  }

  const toggleKind = (k: EventKind) =>
    setKinds((prev) => {
      const next = new Set(prev)
      if (next.has(k)) {
        if (next.size > 1) next.delete(k)
      } else next.add(k)
      return next
    })

  const current = selected ? groups.find((g) => g.key === selected) : undefined

  return (
    <main className="tree-screen">
      <TopAppBar
        title="Carte des lieux"
        actions={
          <button className="icon-button" onClick={fitAll} aria-label="Voir tous les lieux" title="Voir tous les lieux">
            <Icon name="focus" />
          </button>
        }
      />
      <div className="tree-page">
        <aside className="side-pane map-pane">
          <div className="chip-row" role="group" aria-label="Événements affichés">
            {KINDS.map((k) => (
              <button key={k} className={kinds.has(k) ? 'chip on' : 'chip'} aria-pressed={kinds.has(k)} onClick={() => toggleKind(k)}>
                {kinds.has(k) && <Icon name="check" size={18} />}
                {KIND_FILTER_LABEL[k]}
              </button>
            ))}
          </div>
          {root && (
            <label className="field">
              <span>Personnes</span>
              <select value={scope} onChange={(e) => setScope(e.target.value as 'tous' | 'ancetres')}>
                <option value="tous">Toute la famille</option>
                <option value="ancetres">Les ancêtres de {fullName(root)}</option>
              </select>
            </label>
          )}

          {progress && (
            <div className="map-status" role="status">
              <progress max={progress.total} value={progress.done} />
              <span>
                Recherche des lieux sur la carte… {progress.done} sur {progress.total}
              </span>
            </div>
          )}
          {offline && (
            <div className="map-status warn" role="status">
              <span>{offline}</span>
              <button className="text" onClick={() => setRetry((r) => r + 1)}>
                Réessayer
              </button>
            </div>
          )}

          {current ? (
            <PlaceDetails
              group={current}
              place={places.get(current.key)}
              onBack={() => setSelected(null)}
              onPerson={(id) => navigate(`${treeUrl}/personne/${id}`)}
              onFix={canEdit ? () => setFixing(current) : undefined}
            />
          ) : groups.length === 0 ? (
            <div className="empty-state">
              <Icon name="map" size={48} />
              <h2>Aucun lieu pour le moment</h2>
              <p className="supporting-text">
                Indiquez les lieux de naissance, de mariage ou de décès dans les fiches : ils apparaîtront sur cette carte.
              </p>
            </div>
          ) : (
            <>
              <p className="supporting-text">
                {located.length} lieu{located.length > 1 ? 'x' : ''} sur la carte
                {waiting.length > 0 && `, ${waiting.length} encore à chercher`}. Touchez un rond pour voir qui y a vécu.
              </p>
              <ul className="place-list">
                {groups.map((g) => {
                  const p = places.get(g.key)
                  const lost = p?.status === 'introuvable'
                  return (
                    <li key={g.key}>
                      <button
                        className="list-item"
                        disabled={lost && !canEdit}
                        onClick={() => (lost ? setFixing(g) : showPlace(g))}
                        title={lost ? (canEdit ? 'Placer ce lieu sur la carte' : undefined) : 'Voir sur la carte'}
                      >
                        <Icon name={lost ? 'place-off' : 'place'} />
                        <span className="text">
                          <span className="headline">{g.name}</span>
                          <span className="supporting">
                            {lost ? (canEdit ? 'Introuvable : touchez pour le placer' : 'Pas placé sur la carte') : `${g.events.length} événement${g.events.length > 1 ? 's' : ''}`}
                            {!lost && yearsOf(g.events) && ` · ${yearsOf(g.events)}`}
                          </span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
              {missing.length > 0 && canEdit && (
                <p className="supporting-text hint">
                  {missing.length === 1 ? 'Un lieu n’a pas été trouvé.' : `${missing.length} lieux n’ont pas été trouvés.`} Écrire le lieu
                  avec son département ou son pays aide, par exemple « Ingria (Piémont, Italie) ».
                </p>
              )}
            </>
          )}
        </aside>
        <div className="map-canvas" ref={mapEl} />
      </div>

      {fixing && (
        <FixPlaceDialog
          group={fixing}
          onClose={() => setFixing(null)}
          onDone={(p) => {
            setPlaces((prev) => new Map(prev).set(fixing.key, p))
            setFixing(null)
            snackbar(p.lat != null ? `« ${fixing.name} » est placé sur la carte.` : `« ${fixing.name} » reste introuvable.`)
            if (p.lat != null) {
              setSelected(fixing.key)
              map.current?.flyTo([p.lat, p.lon!], 10, { duration: 0.6 })
            }
          }}
        />
      )}
    </main>
  )
}

function PlaceDetails({
  group,
  place,
  onBack,
  onPerson,
  onFix,
}: {
  group: PlaceGroup
  place?: Place
  onBack: () => void
  onPerson: (id: string) => void
  onFix?: () => void
}) {
  const { index } = useTree()
  return (
    <div className="place-details">
      <button className="text" onClick={onBack}>
        <Icon name="back" />
        Tous les lieux
      </button>
      <h2 className="place-title">{group.name}</h2>
      {place?.label && <p className="supporting-text">{place.label}</p>}
      <ul className="place-events">
        {group.events.map((e, i) => {
          const people = e.personIds.map((id) => index.byId.get(id)).filter((p) => p !== undefined)
          const y = yearOf(e.date)
          return (
            <li key={i}>
              <span className={`event-kind kind-${e.kind}`}>
                {EVENT_LABEL[e.kind]}
                {y ? ` · ${e.date.trim().length > 4 ? e.date : y}` : ''}
              </span>
              {people.map((p) => (
                <button key={p.id} className="list-item" onClick={() => onPerson(p.id)} title="Ouvrir la fiche">
                  <Avatar person={p} size={40} />
                  <span className="text">
                    <span className="headline">{fullName(p)}</span>
                  </span>
                </button>
              ))}
            </li>
          )
        })}
      </ul>
      {onFix && (
        <button className="tonal" onClick={onFix}>
          <Icon name="edit" />
          Corriger la position
        </button>
      )}
    </div>
  )
}

function FixPlaceDialog({ group, onClose, onDone }: { group: PlaceGroup; onClose: () => void; onDone: (p: Place) => void }) {
  const [query, setQuery] = useState(group.name)
  const [results, setResults] = useState<PlaceSuggestion[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = async () => {
    setBusy(true)
    setError(null)
    try {
      setResults(await searchPlace(query))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    void run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <Modal title={`Où se trouve « ${group.name} » ?`} onClose={onClose}>
      <form
        className="fix-place"
        onSubmit={(e) => {
          e.preventDefault()
          void run()
        }}
      >
        <p className="supporting-text">
          Précisez le lieu si besoin (avec le département, la région ou le pays), puis choisissez le bon résultat.
        </p>
        <div className="search-row">
          <label className="field grow">
            <span>Lieu à chercher</span>
            <input value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
          </label>
          <button className="primary" type="submit" disabled={busy || !query.trim()}>
            <Icon name="search" />
            Chercher
          </button>
        </div>
        {error && <p className="error-text">{error}</p>}
        {busy && <p className="supporting-text">Recherche…</p>}
        {results && !busy && results.length === 0 && <p className="supporting-text">Aucun résultat. Essayez une autre orthographe.</p>}
        {results && results.length > 0 && (
          <ul className="place-list">
            {results.map((r, i) => (
              <li key={i}>
                <button
                  type="button"
                  className="list-item"
                  onClick={async () => {
                    try {
                      onDone(await setPlace(group.name, r))
                    } catch (e) {
                      setError((e as Error).message)
                    }
                  }}
                >
                  <Icon name="place" />
                  <span className="text">
                    <span className="supporting">{r.label}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          className="text"
          onClick={async () => {
            await forgetPlace(group.name)
            try {
              onDone(await locatePlace(group.name))
            } catch (e) {
              setError((e as Error).message)
            }
          }}
        >
          <Icon name="undo" />
          Chercher de nouveau automatiquement
        </button>
      </form>
    </Modal>
  )
}
