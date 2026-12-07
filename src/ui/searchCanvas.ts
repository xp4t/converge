import { DomUtil, type Map as LeafletMap } from 'leaflet'
import type { PlaybackFrame } from '../hooks/usePlayback'
import { traceFields as fields, traceStride, type SearchResult } from '../graph/search'
import type { Participant } from '../model'
import { canvasContext, projector } from './cartography'

export function createSearchCanvas(map: LeafletMap, coordinates: Float64Array, people: Participant[], result: SearchResult, dark: boolean) {
  const pane = map.getPanes().overlayPane
  const settled = DomUtil.create('canvas', 'map-canvas leaflet-zoom-hide', pane) as HTMLCanvasElement
  const foreground = DomUtil.create('canvas', 'map-canvas leaflet-zoom-hide', pane) as HTMLCanvasElement
  const x = new Float32Array(coordinates.length / 2)
  const y = new Float32Array(x.length)
  const frontiers = people.map(() => new Map<number, number>())
  let drawn = 0, width = 0, height = 0
  let settledContext: CanvasRenderingContext2D | null = null
  let frontContext: CanvasRenderingContext2D | null = null
  let lastFrame: PlaybackFrame = { cursor: 0, reveal: 0 }
  const { entries, count, relaxations, interval } = result.trace
  const move = (context: CanvasRenderingContext2D, a: number, b: number) => {
    context.moveTo(x[a], y[a])
    context.lineTo(x[b], y[b])
  }

  function draw(frame: PlaybackFrame) {
    lastFrame = frame
    if (!settledContext || !frontContext) return
    const ctx = settledContext, front = frontContext
    const target = Math.min(count, Math.floor(frame.cursor))
    front.clearRect(0, 0, width, height)
    if (frame.reveal > 0 && result.meeting) {
      settled.style.opacity = String((1 - frame.reveal) * 0.8)
      result.meeting.routes.forEach((route, i) => {
        const path = route.nodes
        const show = Math.max(0, (path.length - 1) * frame.reveal)
        if (!show) return
        const complete = Math.floor(show)
        front.beginPath()
        front.moveTo(x[path[0]], y[path[0]])
        for (let offset = 1; offset <= complete; offset++) front.lineTo(x[path[offset]], y[path[offset]])
        if (complete + 1 < path.length) {
          const from = path[complete], to = path[complete + 1], fraction = show - complete
          front.lineTo(x[from] + (x[to] - x[from]) * fraction, y[from] + (y[to] - y[from]) * fraction)
        }
        front.lineCap = 'round'
        front.lineJoin = 'round'
        front.lineWidth = 7
        front.strokeStyle = dark ? '#172029' : '#fffdf5'
        front.stroke()
        front.lineWidth = 4.15
        front.strokeStyle = people[i].color
        front.stroke()
      })
      return
    }

    settled.style.opacity = '1'
    if (drawn > target) {
      ctx.clearRect(0, 0, width, height)
      drawn = 0
      for (const frontier of frontiers) frontier.clear()
    }
    if (drawn !== target) {
      const paths = people.map(() => new Path2D())
      for (let i = drawn; i < target; i++) {
        const offset = i * traceStride
        const origin = entries[offset + fields.origin]
        const node = entries[offset + fields.node]
        const parent = entries[offset + fields.parent]
        const frontier = frontiers[origin]
        if (interval > 1) frontier.clear()
        else frontier.delete(node)
        const start = i > 0 ? entries[offset - traceStride + fields.relaxEnd] : 0
        const end = entries[offset + fields.relaxEnd]
        for (let change = start; change < end; change++) frontier.set(relaxations[change], node)
        if (parent < 0) continue
        if ((x[parent] < -5 && x[node] < -5) || (y[parent] < -5 && y[node] < -5) ||
          (x[parent] > width + 5 && x[node] > width + 5) || (y[parent] > height + 5 && y[node] > height + 5)) continue
        paths[origin].moveTo(x[parent], y[parent])
        paths[origin].lineTo(x[node], y[node])
      }
      ctx.globalAlpha = dark ? 0.53 : 0.44
      ctx.lineWidth = 0.95
      ctx.lineCap = 'round'
      paths.forEach((path, index) => { ctx.strokeStyle = people[index].color; ctx.stroke(path) })
      drawn = target
    }

    const active = target ? entries[(target - 1) * traceStride + fields.origin] : -1
    if (target && target < count) for (let origin = 0; origin < people.length; origin++) {
      if (result.mode === 'sequential' && origin !== active) continue
      front.beginPath()
      let samples = 0
      for (const [node, parent] of frontiers[origin]) {
        if (++samples > 270) break
        move(front, parent, node)
      }
      front.lineWidth = 2.5
      front.strokeStyle = people[origin].color
      front.setLineDash([3, 2])
      front.stroke()
      front.setLineDash([])
    }

    if (target && target < count) {
      const at = (target - 1) * traceStride
      const node = entries[at + fields.node]
      const candidate = entries[at + fields.candidate]
      front.fillStyle = candidate ? '#b77a20' : people[active].color
      front.beginPath()
      front.arc(x[node], y[node], candidate ? 5 : 3, 0, 2 * Math.PI)
      front.fill()
    }
  }

  function reproject() {
    const start = map.containerPointToLayerPoint([0, 0])
    DomUtil.setPosition(settled, start)
    DomUtil.setPosition(foreground, start)
    const setup = canvasContext(settled, map)
    settledContext = setup.context
    frontContext = canvasContext(foreground, map).context
    width = setup.width
    height = setup.height
    const project = projector(map)
    for (let i = 0; i < x.length; i++) {
      x[i] = project.x(coordinates[i * 2 + 1])
      y[i] = project.y(coordinates[i * 2])
    }
    drawn = 0
    for (const frontier of frontiers) frontier.clear()
    draw(lastFrame)
  }

  map.on('moveend resize', reproject)
  reproject()
  return {
    draw,
    remove() {
      map.off('moveend resize', reproject)
      settled.remove()
      foreground.remove()
    },
  }
}
