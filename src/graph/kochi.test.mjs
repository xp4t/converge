import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { beforeAll, expect, it } from 'vitest'
import { buildGraphs, snap, travelModes } from './network.ts'
import { initialParticipants } from '../model.ts'
import { runSearch } from './search.ts'

let graphs
beforeAll(() => {
  const path = new URL('../../public/data/kochi-network.json.gz', import.meta.url)
  graphs = buildGraphs(JSON.parse(gunzipSync(readFileSync(path)))).graphs
})

it.each(travelModes)('connects the four verified public access points in the bundled %s graph', travel => {
  const graph = graphs[travel]
  const origins = initialParticipants.map(person => snap(graph, person))
  expect(origins.every(Boolean)).toBe(true)
  const nodes = origins.map(point => point.node)
  const settings = { objective: 'fair', metric: 'time', balance: 0.5 }
  const sequential = runSearch(graph, nodes, { ...settings, mode: 'sequential' })
  const concurrent = runSearch(graph, nodes, { ...settings, mode: 'concurrent' })
  expect(sequential.meeting?.cost).toBeGreaterThan(0)
  expect(concurrent.meeting?.cost).toBeCloseTo(sequential.meeting.cost, 8)
  expect(concurrent.stats.edges).toBeLessThan(sequential.stats.edges)
  expect(concurrent.meeting.routes.map(route => route.nodes[0])).toEqual(nodes)
  expect(concurrent.meeting.routes.every(route => route.nodes.at(-1) === concurrent.meeting.node)).toBe(true)
}, 15000)
