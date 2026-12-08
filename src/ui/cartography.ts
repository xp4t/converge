import { Browser, DomUtil, type LatLng, type Map as LeafletMap, type ZoomAnimEvent } from 'leaflet'
import { readGzip } from '../graph/sources'

type Label = [string, number, number, string]
interface AtlasData { water: number[][][]; rivers: number[][]; roads: number[][][]; labels: Label[] }

export type AtlasRegion = 'kochi' | 'kerala'
const atlases = new Map<AtlasRegion, Promise<AtlasData>>()
export function loadAtlas(region: AtlasRegion) {
  const saved = atlases.get(region)
  if (saved) return saved
  const filename = region === 'kerala' ? 'kerala/atlas.json.gz' : 'kochi-atlas.json.gz'
  const url = new URL(import.meta.env.BASE_URL + 'data/' + filename, document.baseURI).href
  const loading = readGzip<AtlasData>(url).catch(error => { atlases.delete(region); throw error })
  atlases.set(region, loading)
  return loading
}

export function projector(map: LeafletMap) {
  const scale = 256 * 2 ** map.getZoom()
  const origin = map.getPixelOrigin().add(map.containerPointToLayerPoint([0, 0]))
  const x = (longitude: number) => (longitude / 360 + 0.5) * scale - origin.x
  const y = (latitude: number) => {
    const sine = Math.sin(latitude * Math.PI / 180)
    return (0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)) * scale - origin.y
  }
  return { x, y }
}

export function trackMapCanvases(map: LeafletMap, canvases: HTMLCanvasElement[], redraw: () => void) {
  let drawnZoom = map.getZoom()
  let drawnOrigin = map.getPixelOrigin()

  function reset() {
    const topLeft = map.containerPointToLayerPoint([0, 0])
    drawnZoom = map.getZoom()
    drawnOrigin = map.getPixelOrigin().add(topLeft)
    for (const canvas of canvases) DomUtil.setPosition(canvas, topLeft)
    redraw()
  }

  function transform(center: LatLng, zoom: number) {
    if (!Browser.any3d) return
    const scale = map.getZoomScale(zoom, drawnZoom)
    // Match Leaflet's rounded pixel origin for the destination view.
    const origin = map.project(center, zoom)
      .subtract(map.getSize().divideBy(2))
      .subtract(map.containerPointToLayerPoint([0, 0]))
      .round()
    const offset = drawnOrigin.multiplyBy(scale).subtract(origin)
    for (const canvas of canvases) DomUtil.setTransform(canvas, offset, scale)
  }

  const zoom = () => transform(map.getCenter(), map.getZoom())
  const animate = ({ center, zoom }: ZoomAnimEvent) => transform(center, zoom)
  reset()
  map.on('moveend resize', reset)
  map.on('zoom', zoom)
  map.on('zoomanim', animate)
  return () => {
    map.off('moveend resize', reset)
    map.off('zoom', zoom)
    map.off('zoomanim', animate)
    for (const canvas of canvases) canvas.remove()
  }
}

const displayed: Label[] = [
  ['Kochi', 9.9765, 76.287, 'city'],
  ['Fort Kochi', 9.9647, 76.2423, 'town'],
  ['Mattancherry', 9.9526, 76.260, 'suburb'],
  ['Willingdon Island', 9.941, 76.2695, 'suburb'],
  ['Ernakulam', 9.9909, 76.2832, 'town'],
  ['Thevara', 9.9418, 76.299, 'suburb'],
  ['Vyttila', 9.965, 76.3225, 'suburb'],
  ['Palarivattom', 10.0092, 76.3069, 'suburb'],
  ['Edappally', 10.0322, 76.3033, 'town'],
  ['Kakkanad', 10.029, 76.347, 'suburb'],
  ['Thrikkakara', 10.048, 76.3378, 'suburb'],
  ['Kalamassery', 10.073, 76.3223, 'suburb'],
  ['Thripunithura', 9.9382, 76.3494, 'town'],
  ['Chilavannur Lake', 9.949, 76.3174, 'water'],
  ['Vembanad Lake', 9.9748, 76.265, 'water'],
  ['Arabian Sea', 9.937, 76.221, 'water'],
  ['Kumbalam', 9.919, 76.3161, 'suburb'],
]

const roadExtents = new WeakMap<number[], [number, number, number, number]>()
function measureRoad(road: number[]): [number, number, number, number] {
  let south = Infinity, east = -Infinity, north = -Infinity, west = Infinity
  for (let i = 0; i < road.length; i += 2) {
    south = Math.min(south, road[i])
    north = Math.max(north, road[i])
    west = Math.min(west, road[i + 1])
    east = Math.max(east, road[i + 1])
  }
  const bounds: [number, number, number, number] = [south, east, north, west]
  roadExtents.set(road, bounds)
  return bounds
}

export function renderAtlas(canvas: HTMLCanvasElement, map: LeafletMap, data: AtlasData, dark: boolean, region: AtlasRegion) {
  const { width, height, context: ctx } = canvasContext(canvas, map)
  if (!ctx) return
  const { x, y } = projector(map)
  const line = (coords: number[]) => {
    ctx.moveTo(x(coords[1]), y(coords[0]))
    for (let i = 2; i < coords.length; i += 2) ctx.lineTo(x(coords[i + 1]), y(coords[i]))
  }
  ctx.fillStyle = dark ? '#232e35' : '#e5e5d8'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = dark ? '#17242e' : '#adbec2'
  for (const group of data.water) {
    ctx.beginPath()
    for (const ring of group) { line(ring); ctx.closePath() }
    ctx.fill('evenodd')
  }
  ctx.strokeStyle = dark ? '#17242e' : '#adbec2'
  ctx.lineWidth = map.getZoom() < 13 ? 0.75 : 1.3
  ctx.beginPath()
  for (const river of data.rivers) line(river)
  ctx.stroke()

  const scale = Math.max(0.65, Math.min(2.3, 2 ** (map.getZoom() - 12.6)))
  data.roads.forEach((roads, rank) => {
    ctx.beginPath()
    for (const road of roads) {
      if (region === 'kerala' && map.getZoom() >= 9.5) {
        const bounds = roadExtents.get(road) ?? measureRoad(road)
        if (x(bounds[1]) < -4 || x(bounds[3]) > width + 4 || y(bounds[0]) < -4 || y(bounds[2]) > height + 4) continue
      }
      line(road)
    }
    ctx.lineWidth = [0.65, 1.15, 1.7][rank] * scale
    ctx.strokeStyle = (dark ? ['#35444a', '#45545b', '#66727a'] : ['#f4f2e8', '#fffdf4', '#fffbee'])[rank]
    ctx.stroke()
  })

  const labels = region === 'kerala'
    ? data.labels.filter(label => map.getZoom() >= 10.5 || label[3] === 'city' || label[3] === 'water')
    : [...displayed, ...(map.getZoom() >= 13.5 ? data.labels : [])]
  const used: { x: number; y: number; width: number }[] = []
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (const [label, lat, lon, kind] of labels) {
    const px = x(lon), py = y(lat)
    if (px < 28 || py < 23 || px > width - 28 || py > height - 24) continue
    const shown = kind === 'water' ? label : kind === 'city' ? label.toUpperCase() : label
    const font = kind === 'city' ? '700 15px' : kind === 'town' ? '650 12px' : kind === 'water' ? 'italic 12px' : '550 11px'
    ctx.font = font + ' Inter Variable, sans-serif'
    const textWidth = ctx.measureText(shown).width + 10
    if (used.some(item => Math.abs(item.x - px) < (item.width + textWidth) / 2 && Math.abs(item.y - py) < 18)) continue
    used.push({ x: px, y: py, width: textWidth })
    if (kind !== 'water') {
      ctx.lineWidth = 2.9
      ctx.strokeStyle = dark ? '#232e35' : '#e6e7db'
      ctx.strokeText(shown, px, py)
    }
    ctx.fillStyle = dark ? '#bac9cb' : kind === 'water' ? '#456570' : '#394d4b'
    ctx.fillText(shown, px, py)
  }
}

export function canvasContext(canvas: HTMLCanvasElement, map: LeafletMap) {
  const { x: width, y: height } = map.getSize()
  const pixelRatio = Math.min(devicePixelRatio || 1, 2)
  canvas.width = width * pixelRatio
  canvas.height = height * pixelRatio
  canvas.style.width = width + 'px'
  canvas.style.height = height + 'px'
  const context = canvas.getContext('2d')
  context?.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
  return { width, height, context }
}
