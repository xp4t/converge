import { describe, expect, it } from 'vitest'
import { runSearch, type SearchOptions } from './search'
import { makeGraph, type Arc } from './network'
import { MinHeap } from './heap'

const options: SearchOptions = { mode: 'concurrent', metric: 'distance', objective: 'fair', balance: 0.5 }
const arc = (from: number, to: number, meters: number, segment = from * 100 + to): Arc =>
  ({ from, to, meters, seconds: meters * 2, segment })
const graph = (n: number, arcs: Arc[]) =>
  makeGraph(Array.from({ length: n }, (_, i) => ({ lat: 10, lon: 76 + i / 100, id: i })), arcs, Math.max(0, ...arcs.map(a => a.segment + 1)))

describe('binary min-heap', () => {
  it('orders costs and preserves deterministic ordering for tied entries', () => {
    const queue = new MinHeap()
    for (const [cost, node] of [[6, 0], [2, 5], [2, 9], [1, 4], [8, 1]]) queue.push({ cost, node, origin: 0 })
    expect(Array.from({ length: 5 }, () => queue.pop()?.node)).toEqual([4, 5, 9, 0, 1])
    expect(queue.pop()).toBeUndefined()
  })
})

describe('meeting point', () => {
  it('uses weighted directed paths, reconstructs them, and beats exhaustive exploration', () => {
    const fixture = graph(7, [arc(0, 2, 7), arc(0, 3, 2), arc(3, 2, 2), arc(1, 2, 5),
      arc(2, 4, 50), arc(4, 5, 2), arc(5, 6, 2)])
    const concurrent = runSearch(fixture, [0, 1], options)
    const sequential = runSearch(fixture, [0, 1], { ...options, mode: 'sequential' })
    expect(concurrent.meeting?.node).toBe(2)
    expect(concurrent.meeting?.cost).toBe(5)
    expect(concurrent.meeting?.routes.map(route => Array.from(route.nodes))).toEqual([[0, 3, 2], [1, 2]])
    expect(concurrent.meeting?.routes[0]).toMatchObject({ meters: 4, seconds: 8 })
    expect(sequential.meeting?.cost).toBe(5)
    expect(concurrent.stats.settled).toBeLessThan(sequential.stats.settled)
    expect(concurrent.trace.count).toBe(concurrent.stats.settled)
  })

  it('checks combined and balanced bounds beyond the first shared meeting node', () => {
    const fixture = graph(4, [arc(0, 2, 6), arc(1, 2, 6), arc(0, 3, 1), arc(1, 3, 7)])
    for (const choice of [{ objective: 'combined', balance: 0, cost: 8 }, { objective: 'balanced', balance: 0.5, cost: 11 }] as const) {
      const result = runSearch(fixture, [0, 1], { ...options, ...choice })
      const baseline = runSearch(fixture, [0, 1], { ...options, ...choice, mode: 'sequential' })
      expect(result.meeting?.node).toBe(3)
      expect(result.meeting?.cost).toBe(choice.cost)
      expect(result.meeting?.cost).toBe(baseline.meeting?.cost)
    }
    expect(runSearch(fixture, [0, 1], { ...options, objective: 'balanced', balance: 1 }).meeting?.cost).toBe(12)
  })

  it('handles disconnected, unreachable, and invalid origins', () => {
    const fixture = graph(4, [arc(0, 1, 4), arc(2, 3, 1)])
    expect(runSearch(fixture, [0, 3], options).meeting).toBeNull()
    expect(runSearch(fixture, [1, 2], { ...options, mode: 'sequential' }).meeting).toBeNull()
    expect(runSearch(fixture, [1, -1], options).meeting).toBeNull()
    expect(runSearch(fixture, [], options).meeting).toBeNull()
  })

  it('handles equal costs, coincident starts, and queue/examination counters', () => {
    const fixture = graph(5, [arc(0, 2, 2, 0), arc(2, 0, 2, 0), arc(1, 2, 2), arc(0, 3, 2), arc(1, 3, 2)])
    const baseline = runSearch(fixture, [0, 1], { ...options, mode: 'sequential' })
    const concurrent = runSearch(fixture, [0, 1], options)
    expect(concurrent.meeting?.cost).toBe(2)
    expect(concurrent.meeting?.cost).toBe(baseline.meeting?.cost)
    expect(baseline.stats.edges).toBeGreaterThan(baseline.stats.unique)
    expect(baseline.stats.operations).toBe(baseline.stats.pushes + baseline.stats.pops)
    expect(runSearch(fixture, [3, 3], options).meeting?.cost).toBe(0)
  })

  it('matches exhaustive search across seeded directed graphs for all objectives', () => {
    let seed = 9130
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32)
    for (let trial = 0; trial < 36; trial++) {
      const arcs: Arc[] = []
      for (let from = 0; from < 12; from++) for (let to = 0; to < 12; to++) {
        if (from !== to && random() < 0.23) arcs.push({ ...arc(from, to, Math.ceil(random() * 18)), seconds: Math.ceil(random() * 25) })
      }
      const fixture = graph(12, arcs)
      for (const objective of ['fair', 'combined', 'balanced'] as const) {
        for (const metric of ['distance', 'time'] as const) {
          const config = { ...options, objective, metric, balance: trial / 35 }
          const baseline = runSearch(fixture, [0, 1, 2], { ...config, mode: 'sequential' })
          const candidate = runSearch(fixture, [0, 1, 2], config).meeting
          if (baseline.meeting) expect(candidate?.cost).toBeCloseTo(baseline.meeting.cost, 9)
          else expect(candidate).toBeNull()
        }
      }
    }
  })
})

it('keeps the optimization and measured counters exact when playback is sampled', () => {
  const fixture = graph(8, [
    arc(0, 2, 2), arc(1, 2, 3), arc(2, 3, 4),
    arc(3, 4, 5), arc(4, 5, 2), arc(5, 6, 2), arc(6, 7, 2),
  ])
  const config: SearchOptions = { ...options, mode: 'sequential', objective: 'combined' }
  const exact = runSearch(fixture, [0, 1], config)
  const sampled = runSearch(fixture, [0, 1], { ...config, traceInterval: 3 })
  expect(sampled.meeting?.cost).toBe(exact.meeting?.cost)
  expect(sampled.stats.settled).toBe(exact.stats.settled)
  expect(sampled.stats.edges).toBe(exact.stats.edges)
  expect(sampled.trace.count).toBeLessThan(exact.trace.count)
  expect(sampled.trace.interval).toBe(3)
})
