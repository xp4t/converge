export const travelModes = ['walking', 'driving', 'cycling'] as const
export type TravelMode = typeof travelModes[number]
export interface Coordinate { lat: number; lon: number }
type Tags = Record<string, string | undefined>
interface OsmNode extends Coordinate { type: 'node'; id: number; tags?: Tags }
interface OsmWay { type: 'way'; id: number; nodes: number[]; tags?: Tags }
export interface OsmData { elements: (OsmNode | OsmWay)[]; remark?: string; osm3s?: { timestamp_osm_base?: string } }
interface RoadNode extends Coordinate { id: number; name?: string; snappable?: boolean }
export interface Arc { from: number; to: number; meters: number; seconds: number; segment: number }
export interface Graph {
  coordinates: Float64Array
  ids: Float64Array
  names: Record<number, string>
  offsets: Uint32Array
  to: Uint32Array
  from: Uint32Array
  meters: Float64Array
  seconds: Float64Array
  segment: Uint32Array
  snappable: Uint8Array
  segmentCount: number
}
export interface BuiltNetwork {
  graphs: Record<TravelMode, Graph>
  date: string
}

const rad = Math.PI / 180
export function haversine(lat: number, lon: number, toLat: number, toLon: number) {
  const a = Math.sin((toLat - lat) * rad / 2) ** 2 +
    Math.cos(lat * rad) * Math.cos(toLat * rad) * Math.sin((toLon - lon) * rad / 2) ** 2
  return 12_742_000 * Math.asin(Math.sqrt(Math.min(1, a)))
}

export function makeGraph(nodes: RoadNode[], arcs: Arc[], segmentCount: number): Graph {
  const coordinates = new Float64Array(nodes.length * 2)
  const ids = new Float64Array(nodes.length)
  const names: Record<number, string> = {}
  const snappable = new Uint8Array(nodes.length)
  nodes.forEach(({ lat, lon, id, name, snappable: usable }, index) => {
    coordinates.set([lat, lon], index * 2)
    ids[index] = id
    if (name) names[index] = name
    snappable[index] = usable === false ? 0 : 1
  })
  const offsets = new Uint32Array(nodes.length + 1)
  for (const arc of arcs) offsets[arc.from + 1]++
  for (let node = 1; node < offsets.length; node++) offsets[node] += offsets[node - 1]
  const cursor = offsets.slice()
  const from = new Uint32Array(arcs.length)
  const to = new Uint32Array(arcs.length)
  const meters = new Float64Array(arcs.length)
  const seconds = new Float64Array(arcs.length)
  const segment = new Uint32Array(arcs.length)
  for (const arc of arcs) {
    const edge = cursor[arc.from]++
    from[edge] = arc.from
    to[edge] = arc.to
    meters[edge] = arc.meters
    seconds[edge] = arc.seconds
    segment[edge] = arc.segment
  }
  return { coordinates, ids, names, offsets, from, to, meters, seconds, segment, snappable, segmentCount }
}

export function pointAt(graph: Pick<Graph, 'coordinates'>, index: number): Coordinate {
  return { lat: graph.coordinates[index * 2], lon: graph.coordinates[index * 2 + 1] }
}

export function snap(graph: Graph, position: Coordinate, radius = 850) {
  let node = -1
  let meters = radius
  const latExtent = radius / 110_000
  const lonExtent = latExtent / Math.cos(position.lat * rad)
  for (let i = 0; i < graph.ids.length; i++) {
    if (!graph.snappable[i] || graph.offsets[i] === graph.offsets[i + 1]) continue
    const lat = graph.coordinates[i * 2], lon = graph.coordinates[i * 2 + 1]
    if (Math.abs(lat - position.lat) > latExtent || Math.abs(lon - position.lon) > lonExtent) continue
    const distance = haversine(position.lat, position.lon, lat, lon)
    if (distance < meters) { meters = distance; node = i }
  }
  return node < 0 ? null : { node, meters, ...pointAt(graph, node) }
}

const permitted = new Set(['yes', 'designated', 'permissive', 'official'])
const refused = new Set(['no', 'private', 'permit', 'customers', 'delivery', 'destination', 'agricultural', 'forestry', 'use_sidepath'])
const localRoads = new Set(['unclassified', 'residential', 'living_street', 'service', 'road', 'track'])
const footRoads = new Set(['footway', 'path', 'pedestrian', 'steps', 'cycleway', 'bridleway'])
const modes: Record<TravelMode, string[]> = {
  walking: ['foot', 'access'],
  driving: ['motorcar', 'motor_vehicle', 'vehicle', 'access'],
  cycling: ['bicycle', 'vehicle', 'access'],
}

function access(tags: Tags, mode: TravelMode) {
  return modes[mode].map(key => tags[key]).find(value => value && (permitted.has(value) || refused.has(value) || value === 'dismount'))
}

export function isAccessible(tags: Tags, mode: TravelMode) {
  const road = tags.highway ?? ''
  if (/^(construction|proposed|abandoned|raceway|platform|corridor)$/.test(road) || ['construction', 'proposed'].includes(tags.status ?? '')) return false
  const rule = access(tags, mode)
  if (rule && refused.has(rule)) return false
  const specific = modes[mode].slice(0, -1).some(key => tags[key] && permitted.has(tags[key]))
  if (specific) return true
  if (mode === 'driving') return !footRoads.has(road)
  if (road.startsWith('motorway') || tags.motorroad === 'yes') return false
  if (mode === 'cycling') return !['steps', 'footway', 'pedestrian', 'bridleway'].includes(road) || rule === 'dismount'
  return road !== 'cycleway'
}

export function barrierBlocks(tags: Tags | undefined, mode: TravelMode) {
  if (!tags?.barrier) return false
  const rule = access(tags, mode)
  if (rule) return refused.has(rule)
  if (['cattle_grid', 'entrance', 'border_control', 'toll_booth', 'height_restrictor'].includes(tags.barrier)) return false
  if (['wall', 'fence', 'block', 'bus_trap', 'jersey_barrier', 'chain'].includes(tags.barrier)) return true
  if (mode === 'driving') return ['bollard', 'gate', 'lift_gate', 'swing_gate', 'cycle_barrier', 'stile', 'kissing_gate'].includes(tags.barrier)
  return mode === 'cycling' && ['stile', 'kissing_gate'].includes(tags.barrier)
}

export function direction(tags: Tags, mode: TravelMode): -1 | 0 | 1 | undefined {
  const specific = mode === 'walking' ? tags['oneway:foot']
    : mode === 'cycling' ? tags['oneway:bicycle'] ?? tags['oneway:vehicle']
    : tags['oneway:motorcar'] ?? tags['oneway:motor_vehicle'] ?? tags['oneway:vehicle']
  const contraflow = mode === 'cycling' && [tags.cycleway, tags['cycleway:left'], tags['cycleway:right']].some(value => value?.startsWith('opposite'))
  const implied = tags.junction === 'roundabout' || tags.highway === 'motorway'
  const value = specific ?? (mode === 'walking' || contraflow ? 'no' : tags.oneway ?? (implied ? 'yes' : 'no'))
  if (value === '-1' || value === 'reverse') return -1
  if (value === 'reversible' || value === 'alternating') return undefined
  return ['yes', '1', 'true'].includes(value) ? 1 : 0
}

export function speed(tags: Tags, mode: TravelMode, forward: boolean) {
  if (mode === 'walking') return tags.highway === 'steps' ? 3 : 4.8
  if (mode === 'cycling') return tags.bicycle === 'dismount' ? 4.8 : tags.highway === 'path' || tags.surface === 'unpaved' ? 12 : 17
  const limit = tags[forward ? 'maxspeed:forward' : 'maxspeed:backward'] ?? tags.maxspeed ?? ''
  const parsed = Number.parseFloat(limit) * (limit.includes('mph') ? 1.609344 : 1)
  const road = (tags.highway ?? '').replace('_link', '')
  const nominal = ({ motorway: 75, trunk: 48, primary: 40, secondary: 34, tertiary: 29 } as Record<string, number>)[road]
    ?? (localRoads.has(road) && (road === 'service' || road === 'track') ? 16 : 24)
  return parsed > 0 ? Math.min(nominal, parsed) : nominal
}

export function buildGraphs(data: OsmData, onProgress?: (mode: TravelMode, nodes: number, edges: number) => void): BuiltNetwork {
  const osmNodes = new Map<number, OsmNode>()
  const ways: OsmWay[] = []
  for (const element of data.elements) {
    if (element.type === 'way' && element.tags?.highway && element.tags.area !== 'yes') ways.push(element)
    if (element.type === 'node' && (!osmNodes.has(element.id) || element.tags)) osmNodes.set(element.id, element)
  }
  const nodes: RoadNode[] = []
  const indices = new Map<number, number>()
  const edgePieces: { from: number; to: number; a: OsmNode; b: OsmNode; meters: number; tags: Tags; segment: number }[] = []
  const segments = new Map<number, number>()
  const nodeCount = osmNodes.size
  let segmentCount = 0
  const getIndex = (node: OsmNode, name?: string) => {
    let id = indices.get(node.id)
    if (id === undefined) {
      id = nodes.length
      indices.set(node.id, id)
      nodes.push({ lat: node.lat, lon: node.lon, id: node.id, name })
    } else if (!nodes[id].name && name) nodes[id].name = name
    return id
  }
  for (const way of ways) {
    const tags = way.tags!
    const name = tags['name:en'] ?? tags.name
    for (let i = 1; i < way.nodes.length; i++) {
      const a = osmNodes.get(way.nodes[i - 1]), b = osmNodes.get(way.nodes[i])
      if (!a || !b || a.id === b.id) continue
      const from = getIndex(a, name), to = getIndex(b, name)
      const left = Math.min(from, to), right = Math.max(from, to)
      const key = left * nodeCount + right
      let segment = segments.get(key)
      if (segment === undefined) { segment = segmentCount++; segments.set(key, segment) }
      edgePieces.push({ from, to, a, b, meters: haversine(a.lat, a.lon, b.lat, b.lon), tags, segment })
    }
  }

  const graphs = {} as BuiltNetwork['graphs']
  for (const mode of travelModes) {
    const modeNodes = nodes.slice()
    const arcs: Arc[] = []
    // Duplicate each blocked endpoint per adjoining segment. A traveller can
    // approach the barrier from either side without passing through it.
    const deadEnds = new Map<number, Map<number, number>>()
    const endpoint = (index: number, node: OsmNode, segment: number) => {
      if (!barrierBlocks(node.tags, mode)) return index
      let connections = deadEnds.get(index)
      if (!connections) { connections = new Map(); deadEnds.set(index, connections) }
      let end = connections.get(segment)
      if (end === undefined) {
        end = modeNodes.length
        connections.set(segment, end)
        modeNodes.push({ ...nodes[index], snappable: false })
      }
      return end
    }
    for (const piece of edgePieces) {
      const { a, b, meters, tags, segment } = piece
      if (!isAccessible(tags, mode)) continue
      const forward = direction(tags, mode)
      if (forward === undefined) continue
      const from = endpoint(piece.from, a, segment), to = endpoint(piece.to, b, segment)
      if (forward >= 0) arcs.push({ from, to, meters, seconds: meters * 3.6 / speed(tags, mode, true), segment })
      if (forward <= 0) arcs.push({ from: to, to: from, meters, seconds: meters * 3.6 / speed(tags, mode, false), segment })
    }
    graphs[mode] = makeGraph(modeNodes, arcs, segmentCount)
    onProgress?.(mode, modeNodes.length, arcs.length)
  }
  return { graphs, date: data.osm3s?.timestamp_osm_base ?? '' }
}
