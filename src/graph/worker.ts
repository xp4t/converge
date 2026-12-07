import { nearbyKeralaOrigins } from './coverage'
import { loadKeralaGraph } from './kerala'
import { snap, type BuiltNetwork, type Coordinate, type Graph, type TravelMode } from './network'
import { runSearch, type Algorithm, type SearchOptions, type SearchResult } from './search'
import { loadNetwork, type NetworkSource, type RefreshStatus } from './sources'

interface RunRequest {
  type: 'run'
  origins: Coordinate[]
  options: Omit<SearchOptions, 'mode'>
  modes: Algorithm[]
}
export type Request =
  | { type: 'load'; snapshot: string; refresh?: boolean }
  | (RunRequest & ({ graph: Graph } | { kerala: { base: string; travel: TravelMode } }))

export interface KeralaView {
  coordinates: Float64Array
  nodes: number
  edges: number
  date: string
  regional: boolean
}
export type Reply =
  | { type: 'progress'; message: string; nodes?: number; edges?: number }
  | { type: 'network'; network: BuiltNetwork; source: NetworkSource }
  | { type: 'kerala'; view: KeralaView }
  | { type: 'refresh'; status: RefreshStatus }
  | { type: 'result'; result: SearchResult; snaps: ReturnType<typeof snap>[] }
  | { type: 'done' }
  | { type: 'error'; message: string }

const worker = self as unknown as DedicatedWorkerGlobalScope
const send = (message: Reply, transfer: Transferable[] = []) => worker.postMessage(message, transfer)
const progress = (message: string, nodes?: number, edges?: number) => send({ type: 'progress', message, nodes, edges })

async function search(request: Extract<Request, { type: 'run' }>) {
  const [first, ...remaining] = request.modes
  if (!first) { send({ type: 'done' }); return }
  let selected = 'kerala' in request
    ? await loadKeralaGraph(request.kerala.base, request.origins, request.kerala.travel, progress, nearbyKeralaOrigins(request.origins))
    : { graph: request.graph, date: '', regional: false }

  const prepare = (graph: Graph) => {
    const snaps = request.origins.map(origin => snap(graph, origin))
    const origins = snaps.map(origin => origin?.node ?? -1)
    const traceInterval = 'kerala' in request ? Math.max(1, Math.ceil(graph.ids.length * request.origins.length / 175_000)) : 1
    return { snaps, run: (mode: Algorithm) => runSearch(graph, origins, { ...request.options, mode, traceInterval }) }
  }

  progress('Searching the road network')
  let prepared = prepare(selected.graph)
  let firstResult = prepared.run(first)

  if ('kerala' in request && selected.regional && !firstResult.meeting) {
    progress('Checking the statewide road network for a connection')
    selected = await loadKeralaGraph(request.kerala.base, request.origins, request.kerala.travel, progress, false)
    prepared = prepare(selected.graph)
    firstResult = prepared.run(first)
  }

  if ('kerala' in request) {
    const { graph, date, regional } = selected
    const coordinates = graph.coordinates.slice()
    const used = new Uint8Array(graph.ids.length)
    for (let edge = 0; edge < graph.to.length; edge++) {
      used[graph.from[edge]] = 1
      used[graph.to[edge]] = 1
    }
    const view = { coordinates, nodes: used.reduce((total, value) => total + value, 0), edges: graph.to.length, date, regional }
    send({ type: 'kerala', view }, [coordinates.buffer])
  }

  const postResult = (result: SearchResult) => {
    const transfer = [result.trace.entries.buffer, result.trace.costs.buffer, result.trace.relaxations.buffer, ...(result.meeting?.routes.map(route => route.nodes.buffer) ?? [])]
    send({ type: 'result', result, snaps: prepared.snaps }, transfer)
  }
  postResult(firstResult)
  for (const mode of remaining) postResult(prepared.run(mode))
  send({ type: 'done' })
}

worker.onmessage = ({ data }: MessageEvent<Request>) => {
  const fail = (error: unknown) => send({ type: 'error', message: error instanceof Error ? error.message : 'The worker could not complete this operation.' })
  if (data.type === 'load') {
    void loadNetwork(data.snapshot, progress,
      (network, source) => send({ type: 'network', network, source }),
      status => send({ type: 'refresh', status }), data.refresh,
    ).catch(fail)
  } else {
    void search(data).catch(fail)
  }
}
