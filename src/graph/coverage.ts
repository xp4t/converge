import type { Coordinate } from './network'

export const keralaBounds = { south: 8.16, west: 74.78, north: 12.92, east: 77.58 }
const kochiBounds = { south: 9.915, west: 76.23, north: 10.09, east: 76.39 }

function within(point: Coordinate, bounds: typeof keralaBounds) {
  return point.lat >= bounds.south && point.lat <= bounds.north &&
    point.lon >= bounds.west && point.lon <= bounds.east
}

export const withinKochi = (point: Coordinate) => within(point, kochiBounds)
export const withinKerala = (point: Coordinate) => within(point, keralaBounds)

export const regionTile = (lat: number, lon: number) => `${Math.floor(lat * 4)}-${Math.floor(lon * 4)}`

export function nearbyKeralaOrigins(points: Coordinate[]) {
  const lats = points.map(point => point.lat)
  const lons = points.map(point => point.lon)
  return points.length > 0 && Math.max(...lats) - Math.min(...lats) <= 0.18 &&
    Math.max(...lons) - Math.min(...lons) <= 0.18
}

export function selectKeralaTiles(points: Coordinate[], available: string[]) {
  if (!points.length) return []
  const pad = 0.025
  const tiles = new Set<string>()
  const include = (south: number, west: number, north: number, east: number) => {
    for (let row = Math.floor(south * 4); row <= Math.floor(north * 4); row++) {
      for (let column = Math.floor(west * 4); column <= Math.floor(east * 4); column++) {
        tiles.add(`${row}-${column}`)
      }
    }
  }

  const south = Math.min(...points.map(point => point.lat))
  const north = Math.max(...points.map(point => point.lat))
  const west = Math.min(...points.map(point => point.lon))
  const east = Math.max(...points.map(point => point.lon))
  // Load all the local links between nearby origins, and load each origin's
  // nearby links for long-distance runs. The statewide road graph connects them.
  if (north - south <= 0.33 && east - west <= 0.33) {
    include(south - pad, west - pad, north + pad, east + pad)
  } else {
    for (const { lat, lon } of points) include(lat - pad, lon - pad, lat + pad, lon + pad)
  }
  return available.filter(tile => tiles.has(tile)).sort()
}
