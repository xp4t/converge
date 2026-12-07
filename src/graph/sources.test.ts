import { afterEach, expect, it, vi } from 'vitest'
import type { OsmData } from './network'
import { loadNetwork } from './sources'

const snapshot = '/kochi-network.json.gz'
const osm: OsmData = {
  elements: [
    ...Array.from({ length: 1000 }, (_, id) => ({ type: 'node' as const, id, lat: 10, lon: 76 + id / 100_000 })),
    { type: 'way', id: 1001, nodes: Array.from({ length: 1000 }, (_, id) => id), tags: { highway: 'residential' } },
  ],
}

afterEach(() => vi.unstubAllGlobals())

it.each([
  ['unavailable', () => new Response(null, { status: 503 })],
  ['undecodable', () => new Response('Invalid snapshot')],
  ['empty', () => Response.json({ elements: [] })],
])('opens a live network when the bundled snapshot is %s', async (_, snapshotResponse) => {
  vi.stubGlobal('indexedDB', undefined)
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url === snapshot ? snapshotResponse() : Response.json(osm)))
  const onReady = vi.fn()
  const onRefresh = vi.fn()

  await loadNetwork(snapshot, vi.fn(), onReady, onRefresh)

  expect(onReady).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ graphs: expect.any(Object) }), 'overpass')
  expect(onRefresh).toHaveBeenCalledExactlyOnceWith('uncached')
})

it('tries both live endpoints before reporting a recoverable error', async () => {
  vi.stubGlobal('indexedDB', undefined)
  const fetch = vi.fn(async () => new Response(null, { status: 503 }))
  vi.stubGlobal('fetch', fetch)
  const onReady = vi.fn()

  await expect(loadNetwork(snapshot, vi.fn(), onReady, vi.fn())).rejects.toThrow('Try loading the road network again')

  expect(fetch).toHaveBeenCalledTimes(3)
  expect(onReady).not.toHaveBeenCalled()
})

it('rejects live responses that build empty graphs or invalid travel costs', async () => {
  vi.stubGlobal('indexedDB', undefined)
  const nodes = osm.elements.filter(element => element.type === 'node')
  const fetch = vi.fn()
    .mockImplementationOnce(async () => Response.json({ elements: nodes }))
    .mockImplementationOnce(async () => Response.json({
      elements: osm.elements.map(element => element.type === 'node' ? { ...element, lat: undefined } : element),
    }))
  vi.stubGlobal('fetch', fetch)
  const onReady = vi.fn()
  const onRefresh = vi.fn()

  await loadNetwork(snapshot, vi.fn(), onReady, onRefresh, true)

  expect(fetch).toHaveBeenCalledTimes(2)
  expect(onReady).not.toHaveBeenCalled()
  expect(onRefresh).toHaveBeenCalledExactlyOnceWith('unavailable')
})
