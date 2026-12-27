import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { feature } from 'topojson-client'
import { useEffect, useMemo, useRef, useState } from 'react'
import Avatar from '../components/Avatar'
import Icon from '../components/Icon'
import Modal from '../components/Modal'
import { ViewChoice } from '../components/Choices'
import ZoomActions from '../components/ZoomActions'
import PersonSheet, { pageClass } from '../components/PersonSheet'
import SidePane from '../components/SidePane'
import TopAppBar from '../components/TopAppBar'
import { useUi } from '../components/ui'
import { forgetPlace, listPlaces, saveFoundPlace, searchPlace, setPlace, tileUrlTemplate, type Place, type PlaceSuggestion } from '../lib/api'
import { fullName, yearOf } from '../lib/family'
import { GEOCODE_METHOD, isStale, locate, parsePlace, parseWithTree, suggest, usualCountries, type Search } from '../lib/geocode'
import { ancestorsOf, EVENT_LABEL, placeGroups, placeKey, yearsOf, type EventKind, type PlaceGroup } from '../lib/places'
import { perTree } from '../lib/perTree'
import { isSite } from '../lib/site'
import { personTarget } from '../lib/personShortcuts'
import { useSheet } from '../lib/sheet'
import { useTree } from '../lib/TreeContext'
import type { TreeData } from '../lib/types'

const KINDS: EventKind[] = ['naissance', 'mariage', 'residence', 'deces']
const KIND_FILTER_LABEL: Record<EventKind, string> = { naissance: 'Naissances', mariage: 'Mariages', residence: 'Lieux de vie', deces: 'Décès' }

/** tous les lieux de l'arbre : gardés tant que l'arbre ne change pas */
const groupsOf = perTree((data: TreeData) => placeGroups(data))

/** Les hameaux d'une même commune posent les mêmes questions : on ne les envoie qu'une fois. */
const asked = new Map<string, ReturnType<Search>>()
const search: Search = (query, countries) => {
  const key = `${countries}|${query}`
  let answer = asked.get(key)
  if (!answer) {
    answer = searchPlace(query, countries)
    asked.set(key, answer)
    answer.catch(() => asked.delete(key))
  }
  return answer
}

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

/**
 * Carte des lieux de la famille : naissances, mariages, lieux de vie et décès.
 * Les positions des lieux et les morceaux de carte déjà vus restent sur l'ordinateur :
 * la carte s'affiche aussi sans Internet (fond simplifié du monde pour les zones jamais vues).
 */
export default function MapPage() {
  const { data, index, canEdit } = useTree()
  const { snackbar } = useUi()
  const sheet = useSheet()

  const [kinds, setKinds] = useState<Set<EventKind>>(() => new Set(KINDS))
  const [scope, setScope] = useState<'tous' | 'ancetres'>('tous')
  const [places, setPlaces] = useState<Map<string, Place>>(new Map())
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [offline, setOffline] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)
  const [fixing, setFixing] = useState<PlaceGroup | null>(null)
  /** lieu en train d'être placé à la main : le repère reste au milieu, on déplace la carte dessous */
  const [placing, setPlacing] = useState<PlaceGroup | null>(null)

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

  /** Recherche automatique d'un lieu, avec ce que le reste de l'arbre dit de sa région. */
  const find = useMemo(() => {
    const parsed = allGroups.map((g) => parsePlace(g.name))
    const usual = usualCountries(parsed)
    return {
      parse: (g: PlaceGroup) => parseWithTree(g.name, parsed),
      /** `replace` : oublie aussi une position choisie à la main (seulement une fois la réponse reçue) */
      async run(g: PlaceGroup, replace = false): Promise<Place> {
        const found = await locate(parseWithTree(g.name, parsed), search, usual)
        if (replace) await forgetPlace(g.name)
        return saveFoundPlace(g.name, found?.hit ?? null, found?.precision ?? '', GEOCODE_METHOD)
      },
    }
  }, [allGroups])

  // positions connues, puis recherche des lieux nouveaux, un par un
  const namesKey = allGroups.map((g) => g.key).join('|')
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const known = await listPlaces(allGroups.map((g) => g.name))
      if (cancelled) return
      const map = new Map(known.map((p) => [placeKey(p.name), p]))
      setPlaces(new Map(map))
      if (isSite) return
      // les lieux nouveaux d'abord, puis les positions douteuses trouvées par une ancienne version
      const fresh = allGroups.filter((g) => !map.has(g.key))
      const doubtful = allGroups.filter((g) => map.has(g.key) && isStale(map.get(g.key)!, find.parse(g)))
      const todo = [...fresh, ...doubtful]
      if (!todo.length) return
      setOffline(null)
      setProgress({ done: 0, total: todo.length })
      for (const [i, g] of todo.entries()) {
        try {
          const p = await find.run(g)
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

  /** Position corrigée : on la montre. */
  const placed = (g: PlaceGroup, p: Place) => {
    setPlaces((prev) => new Map(prev).set(g.key, p))
    snackbar(p.lat != null ? `« ${g.name} » est placé sur la carte.` : `« ${g.name} » reste introuvable.`)
    if (p.lat != null) {
      setSelected(g.key)
      map.current?.flyTo([p.lat, p.lon!], Math.max(map.current.getZoom(), 10), { duration: 0.6 })
    }
  }

  const placeHere = async () => {
    const at = map.current?.getCenter().wrap()
    if (!at || !placing) return
    try {
      const p = await setPlace(placing.name, { lat: at.lat, lon: at.lng, label: '' })
      setPlacing(null)
      placed(placing, p)
    } catch (e) {
      snackbar((e as Error).message)
    }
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
        title="Carte"
        actions={
          <ZoomActions onOut={() => map.current?.zoomOut()} onIn={() => map.current?.zoomIn()} onAll={fitAll} />
        }
      />
      <div className={pageClass(sheet)}>
        <SidePane
          options="Lieux et filtres"
          shown={selected}
          head={groups.length > 0 && (
            <p className="supporting-text">
              {located.length.toLocaleString('fr-FR')} lieu{located.length > 1 ? 'x' : ''} sur la carte
              {waiting.length > 0 && `, ${waiting.length.toLocaleString('fr-FR')} encore à chercher`}. Touchez un rond pour voir qui y a vécu.
            </p>
          )}
        >
          {root && (
            <ViewChoice
              label="Qui voir sur la carte"
              value={scope}
              onChange={setScope}
              options={[
                { value: 'tous', label: 'Toute la famille' },
                { value: 'ancetres', label: `Les ancêtres de ${fullName(root)}` },
              ]}
            />
          )}
          <div className="chip-row" role="group" aria-label="Événements affichés">
            {KINDS.map((k) => (
              <button key={k} className={kinds.has(k) ? 'chip on' : 'chip'} aria-pressed={kinds.has(k)} onClick={() => toggleKind(k)}>
                {kinds.has(k) && <Icon name="check" size={18} />}
                {KIND_FILTER_LABEL[k]}
              </button>
            ))}
          </div>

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
              onPerson={sheet.open}
              onFix={canEdit ? () => setFixing(current) : undefined}
            />
          ) : groups.length === 0 ? (
            <div className="empty-state">
              <Icon name="map" size={48} />
              <h2>Aucun lieu pour le moment</h2>
              <p className="supporting-text">
                Indiquez les lieux de naissance, de mariage, de vie ou de décès dans les fiches : ils apparaîtront sur cette carte.
              </p>
            </div>
          ) : (
            <>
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
                            {p?.precision === 'a-verifier' && 'Position à vérifier · '}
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
        </SidePane>
        <div className="map-stage">
          <div className="map-canvas" ref={mapEl} />
          {placing && (
            <>
              <span className="map-pin" aria-hidden>
                <Icon name="place" size={56} />
              </span>
              <div className="map-placing" role="region" aria-label="Placer le lieu à la main">
                <p>
                  Déplacez la carte pour amener la pointe du repère sur <strong>{placing.name}</strong>.
                </p>
                <div className="map-placing-actions">
                  <button className="text" onClick={() => setPlacing(null)}>
                    Annuler
                  </button>
                  <button className="primary" onClick={placeHere}>
                    <Icon name="check" />
                    Placer ici
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
        <PersonSheet sheet={sheet} />
      </div>

      {fixing && (
        <FixPlaceDialog
          group={fixing}
          findAgain={() => find.run(fixing, true)}
          onClose={() => setFixing(null)}
          onByHand={() => {
            const p = places.get(fixing.key)
            setFixing(null)
            setPlacing(fixing)
            if (p?.lat != null) map.current?.setView([p.lat, p.lon!], Math.max(map.current.getZoom(), 10))
          }}
          onDone={(p) => {
            setFixing(null)
            placed(fixing, p)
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
      {place?.status === 'manuel' && <p className="supporting-text">Position choisie à la main.</p>}
      {place?.precision && (
        <p className="place-note">
          <Icon name="info" size={20} />
          {place.precision === 'commune'
            ? 'Endroit précis introuvable : placé sur la commune.'
            : 'Le nom ou la région trouvés sont un peu différents : position à vérifier.'}
        </p>
      )}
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
                <button key={p.id} className="list-item" {...personTarget(p.id)} onClick={() => onPerson(p.id)} title="Ouvrir la fiche">
                  <Avatar person={p} size={40} />
                  <span className="text">
                    <span className="headline">{fullName(p)}</span>
                    {e.address && <span className="supporting">{e.address}</span>}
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

function FixPlaceDialog({
  group,
  findAgain,
  onClose,
  onByHand,
  onDone,
}: {
  group: PlaceGroup
  findAgain: () => Promise<Place>
  onClose: () => void
  onByHand: () => void
  onDone: (p: Place) => void
}) {
  const [query, setQuery] = useState(group.name)
  const [results, setResults] = useState<PlaceSuggestion[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = async () => {
    setBusy(true)
    setError(null)
    try {
      setResults(await suggest(query, search))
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
    <Modal title="Où se trouve ce lieu ?" onClose={onClose}>
      <form
        className="fix-place"
        onSubmit={(e) => {
          e.preventDefault()
          void run()
        }}
      >
        <p className="supporting-text">
          <strong>{group.name}</strong>
        </p>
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
        <button type="button" className="tonal" onClick={onByHand}>
          <Icon name="place" />
          Placer moi-même sur la carte
        </button>
        <button
          type="button"
          className="text"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              onDone(await findAgain())
            } catch (e) {
              setError((e as Error).message)
              setBusy(false)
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
