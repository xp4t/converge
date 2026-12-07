import { expect, it } from 'vitest'
import { findPlaces, indexPlaces, type Place } from './places'
const places: Place[] = [
  { id: 'a', name: 'Thiruvananthapuram', aliases: ['തിരുവനന്തപുരം', 'Trivandrum'], kind: 'city', lat: 8.49, lon: 76.95 },
  { id: 'b', name: 'Thiruvananthapuram Central', aliases: ['Trivandrum Central'], kind: 'station', lat: 8.48, lon: 76.95 },
  { id: 'c', name: 'Cochin International Airport', kind: 'airport', lat: 10.15, lon: 76.39 },
]
const index = indexPlaces(places)

it('ranks exact aliases before longer matching places', () => {
  expect(findPlaces(index, ' TRIVANDRUM ').map(place => place.id)).toEqual(['a', 'b'])
})
it('matches Malayalam, reordered keywords and punctuation', () => {
  expect(findPlaces(index, 'തിരുവനന്തപുരം')[0]?.id).toBe('a')
  expect(findPlaces(index, 'airport cochin')[0]?.id).toBe('c')
  expect(findPlaces(index, 'trivandrum-central')[0]?.id).toBe('b')
  expect(findPlaces(index, 'qhvv')).toEqual([])
})

it('excludes off-map facilities bundled through connected OSM relations', () => {
  const outside = { id: 'out', name: 'Agatti ferry terminal', kind: 'ferry_terminal', lat: 10.867671, lon: 72.192418 }
  expect(findPlaces(indexPlaces([outside, ...places]), 'Agatti')).toEqual([])
})
