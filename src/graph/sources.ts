import { buildGraphs, travelModes, type BuiltNetwork, type OsmData } from './network'

export const bounds = { south: 9.915, west: 76.23, north: 10.09, east: 76.39 }
const bbox = Object.values(bounds).join(',')
const highways = 'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|pedestrian|cycleway|footway|path|track|steps|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link'
export const overpassQuery = `[out:json][timeout:30];way[highway~"^(${highways})$"](${bbox});out body;>;out skel qt;node[barrier](9.900,76.215,10.105,76.405);out body;`
const urls = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter']
const maxAge = 7 * 24 * 60 * 60 * 1000
const retryInterval = 10 * 60 * 1000
const cacheKey = 'kochi-directed-v3'

export async function readGzip<T>(url: string): Promise<T> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Dataset request failed (${response.status})`)
  const bytes = await response.arrayBuffer()
  // A static host may already have decoded a correctly labelled HTTP response.
  if (new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 2))[0] !== 0x1f) {
    return JSON.parse(new TextDecoder().decode(bytes)) as T
  }
  const unpacked = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(unpacked).json() as Promise<T>
}

type StoredNetwork = { source: 'snapshot' | 'overpass'; network: BuiltNetwork; saved: number }
export type RefreshStatus = 'ready' | 'unavailable' | 'uncached'
export type NetworkSource = 'snapshot' | 'overpass' | 'cache'
export type NetworkProgress = (message: string, nodes?: number, edges?: number) => void

function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('converge-roads', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('graphs')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function cache<T>(key: string, value?: T): Promise<T | undefined> {
  const db = await database()
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const transaction = db.transaction('graphs', value === undefined ? 'readonly' : 'readwrite')
      const store = transaction.objectStore('graphs')
      const request = value === undefined ? store.get(key) : store.put(value, key)
      transaction.oncomplete = () => resolve(value === undefined ? request.result as T | undefined : value)
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error)
    })
  } finally { db.close() }
}

async function fetchNetwork(endpoint: string): Promise<OsmData> {
  const url = endpoint + '?' + new URLSearchParams({ data: overpassQuery })
  const response = await fetch(url, { signal: AbortSignal.timeout(40_000) })
  if (!response.ok) throw new Error(`Overpass returned ${response.status}`)
  const result = await response.json() as OsmData
  if (!Array.isArray(result?.elements) || result.elements.length < 1000) throw new Error('Overpass returned an incomplete network')
  return result
}

function isUsableNetwork(network: BuiltNetwork) {
  return travelModes.every(mode => {
    const graph = network?.graphs?.[mode]
    return graph?.to?.length > 0 && graph.seconds?.length === graph.to.length && graph.seconds.every(Number.isFinite)
  })
}

function buildNetwork(osm: OsmData, onProgress?: NetworkProgress) {
  if (osm.remark || osm.elements.some(element => element.type === 'node' &&
    (!Number.isFinite(element.lat) || !Number.isFinite(element.lon)))) {
    throw new Error('OpenStreetMap returned incomplete road data')
  }
  const network = buildGraphs(osm, (mode, nodes, edges) => onProgress?.(`Building ${mode} graph`, nodes, edges))
  if (!isUsableNetwork(network)) throw new Error('OpenStreetMap returned an unusable road network')
  return network
}

export async function loadNetwork(
  snapshot: string,
  onProgress: NetworkProgress,
  onReady: (network: BuiltNetwork, source: NetworkSource) => void,
  onRefresh: (status: RefreshStatus) => void,
  refresh = false,
) {
  let hasLocalNetwork = false
  if (!refresh) {
    onProgress('Checking the local road cache')
    const cached = await cache<StoredNetwork>(cacheKey).catch(() => undefined)
    const stored = cached && isUsableNetwork(cached.network) ? cached : undefined
    if (stored) {
      onReady(stored.network, stored.source === 'overpass' ? 'cache' : 'snapshot')
      hasLocalNetwork = true
    } else {
      onProgress('Reading the bundled OpenStreetMap snapshot')
      const network = await readGzip<OsmData>(snapshot).then(osm => buildNetwork(osm, onProgress)).catch(() => undefined)
      if (network) {
        onReady(network, 'snapshot')
        hasLocalNetwork = true
        await cache(cacheKey, { network, source: 'snapshot', saved: Date.now() } satisfies StoredNetwork).catch(() => {})
      }
    }

    if (hasLocalNetwork) {
      if (stored?.source === 'overpass' && Date.now() - stored.saved < maxAge) return
      const attempt = await cache<number>('last-overpass-attempt').catch(() => 0)
      if (attempt && Date.now() - attempt < retryInterval) return
    }
  }

  const showLiveNetwork = refresh || !hasLocalNetwork
  if (showLiveNetwork) onProgress('Requesting the Kochi network from Overpass')
  void cache('last-overpass-attempt', Date.now()).catch(() => {})
  for (const endpoint of urls) {
    let network: BuiltNetwork
    try {
      const osm = await fetchNetwork(endpoint)
      network = buildNetwork(osm, showLiveNetwork ? onProgress : undefined)
    } catch {
      // Public endpoints may be busy or rate-limited. Try the second endpoint once.
      continue
    }
    if (showLiveNetwork) onReady(network, 'overpass')
    const saved = await cache(cacheKey, { network, source: 'overpass', saved: Date.now() } satisfies StoredNetwork).catch(() => undefined)
    onRefresh(saved ? 'ready' : 'uncached')
    return
  }
  if (!refresh && !hasLocalNetwork) throw new Error('Road data is unavailable. Try loading the road network again.')
  onRefresh('unavailable')
}
