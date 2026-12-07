import { expect, it } from 'vitest'
import { regionTile, selectKeralaTiles, withinKochi, withinKerala } from './coverage'

it('switches to Kerala coverage for distant locations', () => {
  expect(withinKochi({ lat: 10.01, lon: 76.34 })).toBe(true)
  const kannur = { lat: 11.87, lon: 75.36 }
  expect(withinKochi(kannur)).toBe(false)
  expect(withinKerala(kannur)).toBe(true)
  expect(withinKerala({ lat: 14, lon: 75 })).toBe(false)
})

it('includes nearby intervening tiles and separates distant origin tiles', () => {
  expect(regionTile(10.05, 76.47)).toBe('40-305')
  const tiles = ['39-305', '40-305', '40-306', '47-301']
  expect(selectKeralaTiles([{ lat: 9.99, lon: 76.31 }, { lat: 10.10, lon: 76.52 }], tiles)).toEqual(['39-305', '40-305', '40-306'])
  expect(selectKeralaTiles([{ lat: 10.10, lon: 76.31 }, { lat: 11.88, lon: 75.32 }], tiles)).toEqual(['40-305', '47-301'])
})
