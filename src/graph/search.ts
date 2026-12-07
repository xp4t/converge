import { MinHeap, type QueueEntry } from './heap'
import { pointAt, type Coordinate, type Graph } from './network'

export type Algorithm = 'sequential' | 'concurrent'
export type Metric = 'distance' | 'time'
export type Objective = 'fair' | 'combined' | 'balanced'
export interface SearchOptions { mode: Algorithm; metric: Metric; objective: Objective; balance: number; traceInterval?: number }
export interface SearchStats {
  settled: number
  edges: number
  unique: number
  operations: number
  pushes: number
  pops: number
  peak: number
  elapsed: number
  candidates: number
  early: boolean
}
export interface Route { nodes: Uint32Array; meters: number; seconds: number }
export interface Meeting extends Coordinate { node: number; cost: number; name: string; routes: Route[] }
export interface Trace { count: number; entries: Int32Array; costs: Float64Array; relaxations: Uint32Array; interval: number }
export interface SearchResult { mode: Algorithm; stats: SearchStats; meeting: Meeting | null; trace: Trace }
export const traceFields = { node: 0, origin: 1, parent: 2, edges: 3, unique: 4, queue: 5, operations: 6, candidates: 7, relaxed: 8, peak: 9, candidate: 10, relaxEnd: 11, settled: 12 } as const
export const traceStride = Object.keys(traceFields).length

function score(sum: number, min: number, max: number, objective: Objective, balance: number) {
  if (objective === 'fair') return max
  if (objective === 'combined') return sum
  return sum + balance * (max - min)
}

export function runSearch(graph: Graph, origins: number[], options: SearchOptions): SearchResult {
  const started = performance.now()
  const { mode, metric, objective } = options
  const balance = Math.min(1, Math.max(0, options.balance))
  const stats: SearchStats = { settled: 0, edges: 0, unique: 0, operations: 0, pushes: 0, pops: 0, peak: 0, elapsed: 0, candidates: 0, early: false }
  const count = graph.ids.length
  const interval = Math.max(1, Math.floor(options.traceInterval ?? 1))
  if (!origins.length || origins.some(node => !Number.isInteger(node) || node < 0 || node >= count)) {
    return { mode, stats, meeting: null, trace: { count: 0, entries: new Int32Array(), costs: new Float64Array(), relaxations: new Uint32Array(), interval } }
  }

  const capacity = Math.ceil(count * origins.length / interval) + origins.length + 2
  const entries = new Int32Array(capacity * traceStride)
  const costs = new Float64Array(capacity)
  let recorded = 0
  const relaxations: number[] = []
  const visited = new Uint8Array(graph.segmentCount)
  const shared = new Uint16Array(count)
  const weights = metric === 'time' ? graph.seconds : graph.meters
  const states = origins.map(() => ({
    distance: new Float64Array(count).fill(Infinity),
    parent: new Int32Array(count).fill(-1),
    settled: new Uint8Array(count),
  }))

  let best = Infinity
  let bestNode = -1

  function enqueue(heap: MinHeap, entry: QueueEntry) {
    heap.push(entry)
    stats.pushes++
    stats.operations++
    stats.peak = Math.max(stats.peak, heap.size)
  }

  function seed(heap: MinHeap, origin: number) {
    const node = origins[origin]
    states[origin].distance[node] = 0
    enqueue(heap, { node, origin, cost: 0 })
  }

  function candidate(node: number, floor = Infinity) {
    let sum = 0, minimum = Infinity, maximum = 0
    for (const state of states) {
      const value = state.settled[node] ? state.distance[node] : floor
      sum += value
      minimum = Math.min(minimum, value)
      maximum = Math.max(maximum, value)
    }
    return score(sum, minimum, maximum, objective, balance)
  }

  function settle(heap: MinHeap, entry: QueueEntry) {
    const { origin, node, cost } = entry
    const state = states[origin]
    if (state.settled[node] || cost !== state.distance[node]) return false
    state.settled[node] = 1
    const meetingCandidate = ++shared[node] === origins.length
    if (mode === 'concurrent' && meetingCandidate) {
      const value = candidate(node)
      stats.candidates++
      if (value < best) { best = value; bestNode = node }
    }

    const stop = mode === 'concurrent' && meetingCandidate && objective === 'fair'
    const step = ++stats.settled
    const selected = stop || step === 1 || step % interval === 0 || (mode === 'sequential' && node === origins[origin])
    let relaxed = -1
    if (!stop) {
      for (let edge = graph.offsets[node]; edge < graph.offsets[node + 1]; edge++) {
        stats.edges++
        const segment = graph.segment[edge]
        if (!visited[segment]) { visited[segment] = 1; stats.unique++ }
        const next = graph.to[edge]
        const distance = cost + weights[edge]
        if (distance >= state.distance[next] || state.settled[next]) continue
        state.distance[next] = distance
        state.parent[next] = edge
        relaxed = next
        if (selected) relaxations.push(next)
        enqueue(heap, { origin, node: next, cost: distance })
      }
    }

    if (!selected) return false
    const index = recorded++ * traceStride
    const parent = state.parent[node] < 0 ? -1 : graph.from[state.parent[node]]
    entries[index] = node
    entries[index + traceFields.origin] = origin
    entries[index + traceFields.parent] = parent
    entries[index + traceFields.edges] = stats.edges
    entries[index + traceFields.unique] = stats.unique
    entries[index + traceFields.queue] = heap.size
    entries[index + traceFields.operations] = stats.operations
    entries[index + traceFields.candidates] = stats.candidates
    entries[index + traceFields.relaxed] = relaxed
    entries[index + traceFields.peak] = stats.peak
    entries[index + traceFields.candidate] = Number(mode === 'concurrent' && meetingCandidate)
    entries[index + traceFields.relaxEnd] = relaxations.length
    entries[index + traceFields.settled] = step
    costs[recorded - 1] = cost
    if (stop) stats.early = true
    return stop
  }

  function take(heap: MinHeap) {
    stats.pops++
    stats.operations++
    return heap.pop()!
  }

  if (mode === 'sequential') {
    for (const origin of origins.keys()) {
      const heap = new MinHeap()
      seed(heap, origin)
      while (heap.size) settle(heap, take(heap))
    }
    for (let node = 0; node < count; node++) {
      if (shared[node] !== origins.length) continue
      stats.candidates++
      const value = candidate(node)
      if (value < best) { best = value; bestNode = node }
    }
  } else {
    const heap = new MinHeap()
    for (const origin of origins.keys()) seed(heap, origin)
    let nextBoundCheck = 0
    let boundInterval = 2048
    while (heap.size) {
      const before = stats.settled
      if (settle(heap, take(heap))) break
      if (bestNode < 0 || before === stats.settled || !heap.size) continue
      const floor = heap.peek()!.cost
      // Every unfinished node has a cost component at least as large as the queue minimum.
      // A stale heap entry can only make that lower bound more conservative.
      if (floor >= best) { stats.early = true; break }
      if (stats.settled < nextBoundCheck) continue
      nextBoundCheck = stats.settled + boundInterval
      boundInterval *= 2
      let canImprove = false
      for (let node = 0; node < count; node++) {
        if (shared[node] === origins.length) continue
        // Sum + λ·range is coordinatewise nondecreasing for 0 ≤ λ ≤ 1.
        if (candidate(node, floor) < best) { canImprove = true; break }
      }
      if (!canImprove) { stats.early = true; break }
    }
  }

  let meeting: Meeting | null = null
  if (bestNode >= 0) {
    const routes = states.map(({ parent }) => {
      const path = [bestNode]
      let meters = 0, seconds = 0, node = bestNode
      for (let edge = parent[node]; edge >= 0; edge = parent[node]) {
        meters += graph.meters[edge]
        seconds += graph.seconds[edge]
        node = graph.from[edge]
        path.push(node)
      }
      return { nodes: Uint32Array.from(path.reverse()), meters, seconds }
    })
    meeting = { ...pointAt(graph, bestNode), node: bestNode, cost: best, name: graph.names[bestNode] ?? '', routes }
  }
  const trace = { count: recorded, entries: entries.slice(0, recorded * traceStride), costs: costs.slice(0, recorded), relaxations: Uint32Array.from(relaxations), interval }
  stats.elapsed = performance.now() - started
  return { mode, stats, meeting, trace }
}
