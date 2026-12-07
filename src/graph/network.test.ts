import { expect, it } from 'vitest'
import { KeralaGraphBuilder } from './keralaGraph'
import { buildGraphs, haversine, snap, type OsmData } from './network'

const fixture: OsmData = { elements: [
  { type: 'node', id: 1, lat: 10, lon: 76 },
  { type: 'node', id: 2, lat: 10, lon: 76.001, tags: { barrier: 'bollard' } },
  { type: 'node', id: 3, lat: 10, lon: 76.002 },
  { type: 'node', id: 4, lat: 10, lon: 76.003 },
  { type: 'node', id: 5, lat: 10, lon: 76.004 },
  { type: 'node', id: 6, lat: 10, lon: 76.005 },
  { type: 'way', id: 1, nodes: [1, 2], tags: { highway: 'residential', oneway: 'yes', 'oneway:bicycle': 'no' } },
  { type: 'way', id: 2, nodes: [2, 3], tags: { highway: 'residential' } },
  { type: 'way', id: 3, nodes: [3, 4], tags: { highway: 'residential', access: 'private', foot: 'yes' } },
  { type: 'way', id: 4, nodes: [4, 5], tags: { highway: 'cycleway', foot: 'no' } },
  { type: 'way', id: 5, nodes: [3, 6], tags: { highway: 'primary', oneway: '-1', maxspeed: '30' } },
] }

it('preserves one-way rules, barrier and access overrides by travel mode', () => {
  const { walking, cycling, driving } = buildGraphs(fixture).graphs
  const neighbors = (g: typeof walking, node: number) => Array.from(g.to.slice(g.offsets[node], g.offsets[node + 1]))
  expect(neighbors(driving, 0)[0]).toBeGreaterThan(5)
  expect(neighbors(driving, 1)).toEqual([])
  expect(neighbors(driving, 2)[0]).toBeGreaterThan(5)
  expect(neighbors(driving, 5)).toEqual([2])
  expect(neighbors(cycling, 1)).toEqual([0, 2])
  expect(neighbors(cycling, 3)).toEqual([4])
  expect(neighbors(walking, 2)).toEqual([1, 3, 5])
  expect(neighbors(walking, 3)).toEqual([2])
  expect(snap(driving, { lat: 10, lon: 76.004 })?.node).toBe(5)
  expect(snap(driving, { lat: 12, lon: 76 })).toBeNull()
  expect(haversine(10, 76, 10, 76.001)).toBeCloseTo(109.5, 0)
})

it('keeps both sides of a motor barrier as separate dead ends', () => {
  const { driving } = buildGraphs(fixture).graphs
  expect(driving.to[driving.offsets[0]]).not.toBe(driving.to[driving.offsets[2]])
  expect(driving.offsets[2] - driving.offsets[1]).toBe(0)
})

it('requires public access and avoids assuming a direction for alternating traffic', () => {
  const { walking, cycling, driving } = buildGraphs({ elements: [
    { type: 'node', id: 1, lat: 10, lon: 76 },
    { type: 'node', id: 2, lat: 10, lon: 76.001 },
    { type: 'node', id: 3, lat: 10, lon: 76.002 },
    { type: 'way', id: 1, nodes: [1, 2], tags: { highway: 'service', access: 'permit', foot: 'yes' } },
    { type: 'way', id: 2, nodes: [2, 3], tags: { highway: 'residential', oneway: 'alternating', 'oneway:bicycle': 'no' } },
  ] }).graphs
  expect(driving.to.length).toBe(0)
  expect(cycling.to.length).toBe(2)
  expect(walking.to.length).toBe(4)
})

it('does not convert a mapped highway area boundary into a routing connection', () => {
  const { walking } = buildGraphs({ elements: [
    { type: 'node', id: 1, lat: 10, lon: 76 },
    { type: 'node', id: 2, lat: 10, lon: 76.001 },
    { type: 'node', id: 3, lat: 10, lon: 76.002 },
    { type: 'way', id: 1, nodes: [1, 2, 3, 1], tags: { highway: 'pedestrian', area: 'yes' } },
    { type: 'way', id: 2, nodes: [2, 3], tags: { highway: 'footway' } },
  ] }).graphs
  expect(walking.to.length).toBe(2)
})

it('connects Kerala shards by their original nodes and skips main roads repeated in local tiles', () => {
  const a = { type: 'node', id: 12, lat: 10, lon: 76.249 } as const
  const b = { type: 'node', id: 13, lat: 10, lon: 76.25 } as const
  const c = { type: 'node', id: 14, lat: 10, lon: 76.251 } as const
  const d = { type: 'node', id: 15, lat: 10.001, lon: 76.251 } as const
  const primary = { highway: 'primary_link', oneway: 'yes' }
  const first = { type: 'way', id: 16, nodes: [12, 13], tags: primary } as const
  const second = { type: 'way', id: 16, nodes: [13, 14], tags: primary } as const

  const builder = new KeralaGraphBuilder('driving')
  builder.add({ elements: [a, b, { ...first, nodes: [...first.nodes] }] })
  builder.add({ elements: [b, c, { ...second, nodes: [...second.nodes] }] })
  builder.add({ elements: [b, c, d, { ...second, nodes: [...second.nodes] },
    { type: 'way', id: 17, nodes: [14, 15], tags: { highway: 'residential' } },
  ] }, true)

  const graph = builder.finish()
  expect(Array.from(graph.ids)).toEqual([12, 13, 14, 15])
  expect(Array.from(graph.offsets)).toEqual([0, 1, 2, 3, 4])
  expect(Array.from(graph.to)).toEqual([1, 2, 3, 2])
  expect(graph.segment[2]).toBe(graph.segment[3])
  expect(graph.segmentCount).toBe(3)
})

it('splits a barred endpoint across Kerala shards and keeps the reverse segments paired', () => {
  const a = { type: 'node', id: 1, lat: 10, lon: 76 } as const
  const gate = { type: 'node', id: 2, lat: 10, lon: 76.001, tags: { barrier: 'gate' } } as const
  const b = { type: 'node', id: 3, lat: 10, lon: 76.002 } as const
  const road = { highway: 'residential' }
  const builder = new KeralaGraphBuilder('driving')
  builder.add({ elements: [a, gate, { type: 'way', id: 11, nodes: [1, 2], tags: road }] })
  builder.add({ elements: [gate, b, { type: 'way', id: 12, nodes: [2, 3], tags: road }] })
  const graph = builder.finish()
  expect(Array.from(graph.ids)).toEqual([1, 2, 2, 3])
  expect(Array.from(graph.snappable)).toEqual([1, 0, 0, 1])
  expect(Array.from(graph.to)).toEqual([1, 0, 3, 2])
  expect(Array.from(graph.segment)).toEqual([0, 0, 1, 1])
})
