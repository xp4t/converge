import { barrierBlocks, direction, haversine, isAccessible, speed, type Graph, type OsmData, type TravelMode } from './network'

type OsmNode = Extract<OsmData['elements'][number], { type: 'node' }>
const blockSize = 1 << 17
const mainRoads = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary'])

interface NodeBlock {
  ids: Float64Array
  coordinates: Float64Array
  outgoing: Uint32Array
  snappable: Uint8Array
}
interface ArcBlock {
  from: Uint32Array
  to: Uint32Array
  meters: Float64Array
  seconds: Float64Array
}

/** Incremental graph builder. Each decoded extract can be released immediately
 * after its road segments have been copied into compact buffers. */
export class KeralaGraphBuilder {
  private indices = new Map<number, number>()
  private ends = new Map<number, Map<number, number>>()
  private names: Record<number, string> = {}
  private nodes: NodeBlock[] = []
  private arcs: ArcBlock[] = []
  private nodeCount = 0
  private arcCount = 0

  constructor(private mode: TravelMode) {}

  private addNode(node: OsmNode, name: string | undefined, snappable: boolean) {
    const index = this.nodeCount++
    const offset = index % blockSize
    if (offset === 0) this.nodes.push({
      ids: new Float64Array(blockSize),
      coordinates: new Float64Array(blockSize * 2),
      outgoing: new Uint32Array(blockSize),
      snappable: new Uint8Array(blockSize),
    })
    const block = this.nodes[Math.floor(index / blockSize)]
    block.ids[offset] = node.id
    block.coordinates[offset * 2] = node.lat
    block.coordinates[offset * 2 + 1] = node.lon
    block.snappable[offset] = Number(snappable)
    if (name) this.names[index] = name
    return index
  }

  private endpoint(node: OsmNode, neighbor: number, name?: string) {
    if (barrierBlocks(node.tags, this.mode)) {
      let adjoining = this.ends.get(node.id)
      if (!adjoining) { adjoining = new Map(); this.ends.set(node.id, adjoining) }
      let end = adjoining.get(neighbor)
      if (end === undefined) { end = this.addNode(node, name, false); adjoining.set(neighbor, end) }
      return end
    }
    let index = this.indices.get(node.id)
    if (index === undefined) { index = this.addNode(node, name, true); this.indices.set(node.id, index) }
    else if (name && !this.names[index]) this.names[index] = name
    return index
  }

  private addArc(from: number, to: number, meters: number, seconds: number) {
    const index = this.arcCount++
    const offset = index % blockSize
    if (offset === 0) this.arcs.push({
      from: new Uint32Array(blockSize), to: new Uint32Array(blockSize),
      meters: new Float64Array(blockSize), seconds: new Float64Array(blockSize),
    })
    const arc = this.arcs[Math.floor(index / blockSize)]
    arc.from[offset] = from
    arc.to[offset] = to
    arc.meters[offset] = meters
    arc.seconds[offset] = seconds
    this.nodes[Math.floor(from / blockSize)].outgoing[from % blockSize]++
  }

  add(data: OsmData, skipMainRoads = false) {
    const nodes = new Map<number, OsmNode>()
    for (const element of data.elements) {
      if (element.type === 'node' && (!nodes.has(element.id) || element.tags)) nodes.set(element.id, element)
    }
    for (const way of data.elements) {
      if (way.type !== 'way' || !way.tags?.highway || way.tags.area === 'yes') continue
      const { tags } = way
      if (skipMainRoads && mainRoads.has(way.tags.highway.replace(/_link$/, ''))) continue
      if (!isAccessible(tags, this.mode)) continue
      const forward = direction(tags, this.mode)
      if (forward === undefined) continue
      const name = tags['name:en'] ?? tags.name
      const forwardScale = forward >= 0 ? 3.6 / speed(tags, this.mode, true) : 0
      const backwardScale = forward <= 0 ? 3.6 / speed(tags, this.mode, false) : 0
      for (let i = 1; i < way.nodes.length; i++) {
        const a = nodes.get(way.nodes[i - 1]), b = nodes.get(way.nodes[i])
        if (!a || !b || a.id === b.id) continue
        const from = this.endpoint(a, b.id, name), to = this.endpoint(b, a.id, name)
        const meters = haversine(a.lat, a.lon, b.lat, b.lon)
        if (forwardScale) this.addArc(from, to, meters, meters * forwardScale)
        if (backwardScale) this.addArc(to, from, meters, meters * backwardScale)
      }
    }
  }

  finish(): Graph {
    this.indices.clear()
    this.ends.clear()
    const coordinates = new Float64Array(this.nodeCount * 2)
    const ids = new Float64Array(this.nodeCount)
    const snappable = new Uint8Array(this.nodeCount)
    const offsets = new Uint32Array(this.nodeCount + 1)
    for (let i = 0; i < this.nodes.length; i++) {
      const block = this.nodes[i]
      const start = i * blockSize
      const length = Math.min(blockSize, this.nodeCount - start)
      coordinates.set(block.coordinates.subarray(0, length * 2), start * 2)
      ids.set(block.ids.subarray(0, length), start)
      snappable.set(block.snappable.subarray(0, length), start)
      for (let j = 0; j < length; j++) offsets[start + j + 1] = offsets[start + j] + block.outgoing[j]
    }
    this.nodes = []

    const from = new Uint32Array(this.arcCount)
    const to = new Uint32Array(this.arcCount)
    const meters = new Float64Array(this.arcCount)
    const seconds = new Float64Array(this.arcCount)
    const segment = new Uint32Array(this.arcCount)
    const cursor = offsets.slice(0, this.nodeCount)
    for (let i = 0; i < this.arcs.length; i++) {
      const block = this.arcs[i]
      const length = Math.min(blockSize, this.arcCount - i * blockSize)
      for (let j = 0; j < length; j++) {
        const source = block.from[j], edge = cursor[source]++
        from[edge] = source
        to[edge] = block.to[j]
        meters[edge] = block.meters[j]
        seconds[edge] = block.seconds[j]
      }
    }
    this.arcs = []

    // CSR rows have only a few neighboring arcs. Reuse IDs for parallel and
    // reverse arcs without allocating a global hash table of road segments.
    let segmentCount = 0
    for (let source = 0; source < this.nodeCount; source++) {
      const start = offsets[source]
      for (let edge = start; edge < offsets[source + 1]; edge++) {
        const target = to[edge]
        let same = start
        while (same < edge && to[same] !== target) same++
        if (same < edge) { segment[edge] = segment[same]; continue }
        if (target < source) {
          const end = offsets[target + 1]
          same = offsets[target]
          while (same < end && to[same] !== source) same++
          if (same < end) { segment[edge] = segment[same]; continue }
        }
        segment[edge] = segmentCount++
      }
    }
    return { coordinates, ids, names: this.names, offsets, from, to, meters, seconds, segment, snappable, segmentCount }
  }
}
