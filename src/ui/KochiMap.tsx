import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import { CircleMarker, MapContainer, Marker, ScaleControl, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import { Crosshair, Layers3, Map as MapIcon, Maximize2, Minimize2, Minus, Plus, Target } from 'lucide-react'
import { loadAtlas, renderAtlas, trackMapCanvases, type AtlasRegion } from './cartography'
import { createSearchCanvas } from './searchCanvas'
import { pointAt, type Coordinate, type Graph, type snap } from '../graph/network'
import type { SearchResult } from '../graph/search'
import type { PlaybackListener } from '../hooks/usePlayback'
import type { Participant } from '../model'
import { keralaBounds, withinKerala, withinKochi } from '../graph/coverage'
import type { Place } from '../places'

const kochi: L.LatLngExpression = [10.008, 76.309]
const extent = L.latLngBounds([keralaBounds.south, keralaBounds.west], [keralaBounds.north, keralaBounds.east])
const overviewZoom = 11

export interface MapProps {
  people: Participant[]
  graph?: Pick<Graph, 'coordinates'>
  result?: SearchResult
  snaps: ReturnType<typeof snap>[]
  complete: boolean
  animating: boolean
  activeOrigin: number
  dark: boolean
  tiles: boolean
  adding: boolean
  placementError: string
  onCancelPlace: () => void
  preview: Place | null
  statewide: boolean
  onRegion: (region: AtlasRegion) => void
  focus: string
  fit: number
  subscribe: (listener: PlaybackListener) => () => void
  onPlace: (coordinate: Coordinate) => void
  onMove: (id: string, coordinate: Coordinate) => void
  onLayers: () => void
  expanded: boolean
  onExpand: () => void
}

function AtlasLayer({ dark, region, onFailure }: { dark: boolean; region: AtlasRegion; onFailure: (region: AtlasRegion) => void }) {
  const map = useMap()
  const [atlas, setAtlas] = useState<{ data: Awaited<ReturnType<typeof loadAtlas>>; region: AtlasRegion }>()
  useEffect(() => {
    let cancelled = false
    void loadAtlas(region).then(data => {
      if (!cancelled) setAtlas({ data, region })
    }).catch(() => { if (!cancelled) onFailure(region) })
    return () => { cancelled = true }
  }, [region, onFailure])

  useEffect(() => {
    if (!atlas) return
    const pane = map.getPane('atlas') ?? map.createPane('atlas')
    pane.style.zIndex = '190'
    pane.style.pointerEvents = 'none'
    const canvas = L.DomUtil.create('canvas', 'map-canvas leaflet-zoom-animated', pane) as HTMLCanvasElement
    return trackMapCanvases(map, [canvas], () => renderAtlas(canvas, map, atlas.data, dark, atlas.region))
  }, [map, dark, atlas])
  return null
}

function TileBasemap({ dark, onFailure }: { dark: boolean; onFailure: () => void }) {
  const url = `https://basemaps.cartocdn.com/${dark ? 'dark_all' : 'light_all'}/{z}/{x}/{y}.png`
  const eventHandlers = useMemo(() => ({ tileerror: onFailure }), [onFailure])
  return <TileLayer
    key={url}
    url={url}
    eventHandlers={eventHandlers}
    attribution='Tiles &copy; <a href="https://carto.com/attributions">CARTO</a>'
    maxNativeZoom={19}
    maxZoom={18}
  />
}

function SearchLayer({ graph, result, people, dark, subscribe }: Pick<MapProps, 'graph' | 'result' | 'people' | 'dark' | 'subscribe'>) {
  const map = useMap()
  useEffect(() => {
    if (!graph || !result || !result.trace.count) return
    const canvas = createSearchCanvas(map, graph.coordinates, people, result, dark)
    const unsubscribe = subscribe(canvas.draw)
    return () => { unsubscribe(); canvas.remove() }
  }, [graph, result, people, dark, subscribe, map])
  return null
}

function originIcon(name: string, color: string) {
  const div = L.DomUtil.create('span', 'pin')
  div.style.setProperty('--pin', color)
  const core = L.DomUtil.create('span', 'pin-core', div)
  core.textContent = name.slice(0, 1).toUpperCase()
  const label = L.DomUtil.create('span', 'pin-label', div)
  label.textContent = name
  return L.divIcon({ html: div, className: 'origin-pin', iconSize: [32, 32], iconAnchor: [16, 16] })
}

function OriginMarker({ person, position, onMove, meters, active }: {
  person: Participant; position: Coordinate; onMove: MapProps['onMove']; meters?: number; active: boolean
}) {
  const marker = useRef<L.Marker>(null)
  const { id, name, color } = person
  const { lat, lon } = position
  const coordinates = useMemo<L.LatLngTuple>(() => [lat, lon], [lat, lon])
  const icon = useMemo(() => originIcon(name, color), [name, color])
  const eventHandlers = useMemo<L.LeafletEventHandlerFnMap>(() => ({ dragend(event) {
    const point = event.target.getLatLng() as L.LatLng
    const destination = { lat: point.lat, lon: point.lng }
    if (!withinKerala(destination)) { event.target.setLatLng(coordinates); return }
    onMove(id, destination)
  } }), [coordinates, id, onMove])

  useEffect(() => {
    marker.current?.getElement()?.classList.toggle('active-origin', active)
  }, [active, icon])

  return <Marker
    ref={marker}
    position={coordinates}
    icon={icon}
    draggable
    title={`${person.name} — ${person.location}`}
    alt={person.name}
    eventHandlers={eventHandlers}
  >
    <Tooltip offset={[8, -19]} direction="top">
      <span>{person.location}</span>
      {meters !== undefined && meters > 15 && <small className="tooltip-note">Snapped {Math.round(meters)} m to the road</small>}
    </Tooltip>
  </Marker>
}

const meetingIcon = L.divIcon({
  className: 'meeting-pin-wrap',
  html: '<span class="meeting-pin"><span></span></span>',
  iconSize: [36, 36],
  iconAnchor: [18, 18],
})

function MapInteractions({ people, result, graph, adding, onPlace, focus, fit, onLayers, expanded, onExpand, preview, onRegion }: MapProps) {
  const map = useMapEvents({
    moveend() {
      const { lat, lng } = map.getCenter()
      const overview = map.getZoom() < overviewZoom
      map.getContainer().classList.toggle('map-overview', overview)
      onRegion(overview || !withinKochi({ lat, lon: lng }) ? 'kerala' : 'kochi')
    },
    click(event) {
      const target = event.originalEvent.target
      if (adding && !(target instanceof Element && target.closest('.map-buttons'))) {
        onPlace({ lat: event.latlng.lat, lon: event.latlng.lng })
      }
    },
  })
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize({ animate: false }))
    observer.observe(map.getContainer())
    return () => observer.disconnect()
  }, [map])

  const meeting = result?.meeting
  const fitRequest = useRef<number>(undefined)
  const fittedMeetings = useRef(new WeakSet<NonNullable<SearchResult['meeting']>>())
  const fitRoutes = useMemo(() => {
    const limits = L.latLngBounds(people.map(person => [person.lat, person.lon]))
    if (meeting && graph) {
      for (const route of meeting.routes) for (const node of route.nodes) {
        const { lat, lon } = pointAt(graph, node)
        limits.extend([lat, lon])
      }
    }
    return () => {
      if (!limits.isValid()) return
      const compact = map.getSize().x < 480
      map.fitBounds(limits, {
        paddingTopLeft: compact ? [33, 51] : [54, 56],
        paddingBottomRight: compact ? [56, 58] : [82, 63],
        maxZoom: 15,
        animate: false,
      })
    }
  }, [map, people, meeting, graph])

  useEffect(() => {
    const newMeeting = graph && meeting && !fittedMeetings.current.has(meeting)
    if (fitRequest.current === fit && !newMeeting) return

    fitRequest.current = fit
    if (newMeeting) fittedMeetings.current.add(meeting)
    if (!preview) fitRoutes()
  }, [fitRoutes, fit, graph, meeting, preview])

  useEffect(() => {
    if (!focus) return
    const selected = people.find(person => person.id === focus)
    if (selected) map.panTo([selected.lat, selected.lon], { animate: true })
  }, [map, focus, people])

  useEffect(() => {
    if (preview) map.setView([preview.lat, preview.lon], Math.max(map.getZoom(), 12.5), { animate: false })
  }, [map, preview])

  return <div className="map-buttons" onDoubleClick={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
    <button type="button" aria-label="Map layers" title="Map layers" onClick={onLayers}><Layers3 size={17} /></button>
    <div className="map-zoom">
      <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => map.setZoom(map.getZoom() + 0.75)}><Plus size={18} /></button>
      <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => map.setZoom(map.getZoom() - 0.75)}><Minus size={18} /></button>
    </div>
    <button type="button" aria-label="Show Kerala" title="Show Kerala" onClick={() => map.fitBounds(extent, { padding: [25, 25], animate: false })}><MapIcon size={16} /></button>
    <button type="button" aria-label="Fit all routes" title="Fit all routes" onClick={fitRoutes}><Crosshair size={17} /></button>
    <button type="button" aria-label={expanded ? 'Exit fullscreen map' : 'Fullscreen map'} title={expanded ? 'Exit fullscreen' : 'Fullscreen map'} onClick={onExpand}>{expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>
  </div>
}

type KochiMapProps = Omit<MapProps, 'expanded' | 'onExpand' | 'tiles' | 'onLayers' | 'onRegion'>

export const KochiMap = memo(function KochiMap(props: KochiMapProps) {
  const { people, complete, result, dark, adding, onMove, snaps, animating, activeOrigin, preview, onCancelPlace, placementError, statewide } = props
  const meeting = complete ? result?.meeting : null
  const wrap = useRef<HTMLDivElement>(null)
  const [viewRegion, setViewRegion] = useState<AtlasRegion>('kochi')
  const [failedAtlas, setFailedAtlas] = useState<Partial<Record<AtlasRegion, boolean>>>({})
  const region = statewide ? 'kerala' : viewRegion
  const atlasFailed = !!failedAtlas[region]
  const [tiles, setTiles] = useState(false)
  const [layers, setLayers] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [fallback, setFallback] = useState(false)
  const onAtlasFailure = useCallback((region: AtlasRegion) => setFailedAtlas(current => ({ ...current, [region]: true })), [])
  const onTileFailure = useCallback(() => setTiles(false), [])
  const showTiles = tiles || atlasFailed
  const onExpand = () => {
    if (document.fullscreenElement === wrap.current) { void document.exitFullscreen(); return }
    if (fallback) { setFallback(false); return }
    const root = wrap.current
    if (root?.requestFullscreen) void root.requestFullscreen().catch(() => setFallback(true))
    else setFallback(true)
  }
  useEffect(() => {
    const change = () => setExpanded(document.fullscreenElement === wrap.current)
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setFallback(false) }
    document.addEventListener('fullscreenchange', change)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('fullscreenchange', change)
      document.removeEventListener('keydown', escape)
    }
  }, [])
  return <div ref={wrap} className={`map-wrap ${dark ? 'map-dark' : ''} ${adding ? 'map-placing' : ''} ${animating ? 'map-searching' : ''} ${fallback ? 'expanded-map' : ''}`}>
    <MapContainer center={kochi} zoom={12.65} minZoom={6.75} maxZoom={18} zoomSnap={0.25} zoomDelta={0.75}
      zoomControl={false} scrollWheelZoom={false} maxBounds={extent.pad(0.25)} attributionControl={false} className="kochi-map">
      <AtlasLayer dark={dark} region={region} onFailure={onAtlasFailure} />
      {showTiles && <TileBasemap dark={dark} onFailure={onTileFailure} />}
      <SearchLayer {...props} />
      <MapInteractions {...props} onRegion={setViewRegion} tiles={tiles} expanded={expanded || fallback} onExpand={onExpand} onLayers={() => setLayers(current => !current)} />
      {people.map((person, index) => <OriginMarker key={person.id} person={person} position={snaps[index] ?? person}
        onMove={onMove} meters={snaps[index]?.meters} active={activeOrigin < 0 || activeOrigin === index} />)}
      {meeting && <Marker position={[meeting.lat, meeting.lon]} icon={meetingIcon} title="Optimal meeting point">
        <Tooltip direction="top" offset={[0, -17]}>{meeting.name || 'Optimal meeting point'}
          <small className="tooltip-note">{meeting.lat.toFixed(5)}°, {meeting.lon.toFixed(5)}°</small>
        </Tooltip>
      </Marker>}
      {preview && <CircleMarker center={[preview.lat, preview.lon]} radius={8} pathOptions={{ color: '#253832', weight: 3, fillColor: '#f8f6ec', fillOpacity: 1 }}>
        <Tooltip direction="top">{preview.name}</Tooltip>
      </CircleMarker>}
      <ScaleControl position="bottomleft" imperial={false} />
    </MapContainer>
    {layers && <div className="layer-menu">
      <strong>Map style</strong>
      <button type="button" disabled={atlasFailed} aria-pressed={!showTiles} onClick={() => { setTiles(false); setLayers(false) }}>{region === 'kochi' ? 'Kochi atlas' : 'Kerala atlas'}</button>
      <button type="button" aria-pressed={showTiles} onClick={() => { setTiles(true); setLayers(false) }}>CARTO streets</button>
    </div>}
    <div className="map-stamp"><span className="map-north">↑</span><div><strong>{region === 'kochi' ? 'KOCHI' : 'KERALA'}</strong><span>{region === 'kochi' ? 'KERALA, INDIA' : 'INDIA'}</span></div></div>
    {adding && <div className="map-instruction">
      <Target size={16} /><span role="status">{placementError || 'Click the map to place the participant.'}</span>
      <button type="button" aria-label="Cancel map placement" onClick={onCancelPlace}>Cancel</button>
    </div>}
    <div className="map-legend" aria-label="Map legend">
      {complete && meeting ? <><span><i className="legend-route" /> Shortest route</span><span><i className="legend-meet" /> Meeting point</span></>
        : <><span><i className="legend-route" /> Settled path</span><span><i className="legend-front" /> {result && result.trace.interval > 1 ? 'Sampled relaxations' : 'Frontier'}</span></>}
    </div>
    <div className="map-credit"><a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>{showTiles && <> · <a href="https://carto.com/attributions">CARTO</a></>}</div>
  </div>
})

export function meetingName(name: string, coordinate: Coordinate) {
  const region = [
    { title: 'Palarivattom', lat: 10.006, lon: 76.305 },
    { title: 'Vyttila', lat: 9.967, lon: 76.320 },
    { title: 'Kakkanad', lat: 10.025, lon: 76.347 },
    { title: 'Kadavanthra', lat: 9.967, lon: 76.303 },
    { title: 'Edappally', lat: 10.024, lon: 76.311 },
    { title: 'Ernakulam', lat: 9.984, lon: 76.288 },
    { title: 'Kaloor', lat: 9.998, lon: 76.294 },
  ].map(place => ({ ...place, distance: Math.hypot(place.lat - coordinate.lat, place.lon - coordinate.lon) * 110_000 }))
    .sort((a, b) => a.distance - b.distance)[0]
  return { title: name || (region.distance < 2500 ? `Near ${region.title}` : 'Road network junction'), subtitle: region.distance < 2200 ? `${region.title}, Kochi` : withinKochi(coordinate) ? 'Kochi, Kerala' : 'Kerala, India' }
}
