import { withinKerala } from './graph/coverage'
import { readGzip } from './graph/sources'
import type { Coordinate } from './graph/network'

export interface Place extends Coordinate {
  id: string
  name: string
  aliases?: string[]
  kind: string
}

const essentialPlaces: Place[] = [
  { id: 'node/4903755245', name: 'Kalamassery Town Metro Station', aliases: ['കളമശ്ശേരി', 'Kalamassery Metro'], kind: 'station', lat: 10.0581812, lon: 76.3216938 },
  { id: 'way/731817480', name: 'Infopark Kochi', aliases: ['InfoPark Phase 1', 'Info Park Kochi'], kind: 'campus', lat: 10.015181, lon: 76.3635859 },
  { id: 'way/216651733', name: 'Hill Palace, Tripunithura', aliases: ['Hill Palace Museum', 'ഹിൽ പാലസ്'], kind: 'museum', lat: 9.9519381, lon: 76.3613205 },
  { id: 'way/722671018', name: 'Mattancherry Palace', aliases: ['Dutch Palace', 'മട്ടാഞ്ചേരി കൊട്ടാരം'], kind: 'museum', lat: 9.9583507, lon: 76.2591812 },
]

const canonical = (value: string) => value.normalize('NFKC').toLowerCase()
  .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim()

export interface PlaceEntry { place: Place; names: string[] }
export function indexPlaces(places: Place[]): PlaceEntry[] {
  return places.filter(withinKerala).map(place => ({ place, names: [place.name, ...(place.aliases ?? [])].map(canonical).filter(Boolean) }))
}

const placePriority: Record<string, number> = { city: 6, town: 5, village: 3, suburb: 2 }
export function findPlaces(index: PlaceEntry[], text: string, limit = 7) {
  const query = canonical(text)
  if (query.length < 2) return []
  const tokens = query.split(' ')
  const matches: { place: Place; rank: number }[] = []
  for (const { place, names } of index) {
    let rank = 0
    for (const name of names) {
      if (name === query) { rank = 1000; break }
      if (name.startsWith(query)) rank = Math.max(rank, 700 - Math.min(40, name.length - query.length))
      else if (name.includes(query)) rank = Math.max(rank, 500)
      else if (tokens.every(token => name.includes(token))) rank = Math.max(rank, 300)
    }
    if (rank) matches.push({ place, rank: rank + (placePriority[place.kind] ?? 0) })
  }
  return matches.sort((a, b) => b.rank - a.rank || a.place.name.localeCompare(b.place.name)).slice(0, limit).map(item => item.place)
}

let placeIndex: Promise<PlaceEntry[]> | undefined
export function loadPlaceIndex() {
  const url = new URL(import.meta.env.BASE_URL + 'data/kerala/places.json.gz', document.baseURI).href
  placeIndex ??= readGzip<{ places: Place[] }>(url).then(({ places }) => {
    const keys = new Set(essentialPlaces.map(place => canonical(place.name)))
    return indexPlaces([...essentialPlaces, ...places.filter(place => !keys.has(canonical(place.name)))])
  }).catch(error => { placeIndex = undefined; throw error })
  return placeIndex
}

export const fallbackPlaces = indexPlaces(essentialPlaces)
