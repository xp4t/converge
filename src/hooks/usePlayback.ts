import { useCallback, useEffect, useRef, useState } from 'react'
import type { SearchResult } from '../graph/search'

export type PlaybackFrame = { cursor: number; reveal: number }
export type PlaybackListener = (frame: PlaybackFrame) => void
export const speeds = [0.25, 0.5, 1, 2, 5, 10]

export function usePlayback() {
  const [running, setRunning] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [cursor, setCursor] = useState(0)
  const [reveal, setReveal] = useState(0)
  const [trace, setTrace] = useState<SearchResult>()
  const currentTrace = useRef<SearchResult | undefined>(undefined)
  const playing = useRef(false)
  const frame = useRef<PlaybackFrame>({ cursor: 0, reveal: 0 })
  const listeners = useRef(new Set<PlaybackListener>())

  const publish = useCallback((next: PlaybackFrame, update = true) => {
    frame.current = next
    if (update) { setCursor(Math.floor(next.cursor)); setReveal(next.reveal) }
    for (const listener of listeners.current) listener(next)
  }, [])

  const changePlaying = useCallback((play: boolean) => {
    playing.current = play
    setRunning(play)
  }, [])

  const subscribe = useCallback((listener: PlaybackListener) => {
    listeners.current.add(listener)
    listener(frame.current)
    return () => { listeners.current.delete(listener) }
  }, [])

  const begin = useCallback((result: SearchResult | undefined, play = false) => {
    const count = result?.trace.count ?? 0
    currentTrace.current = result
    setTrace(result)
    changePlaying(play && count > 0)
    publish({ cursor: play ? 0 : count, reveal: play || !result ? 0 : 1 })
  }, [publish, changePlaying])

  const scrub = useCallback((position: number) => {
    const count = currentTrace.current?.trace.count ?? 0
    const value = Math.min(count, Math.max(0, position))
    changePlaying(false)
    publish({ cursor: value, reveal: count > 0 && value === count ? 1 : 0 })
  }, [publish, changePlaying])

  const step = useCallback(() => scrub(Math.floor(frame.current.cursor) + 1), [scrub])
  const skip = useCallback(() => scrub(currentTrace.current?.trace.count ?? 0), [scrub])

  const toggle = useCallback(() => {
    const count = currentTrace.current?.trace.count ?? 0
    if (!count) return
    if (playing.current) {
      changePlaying(false)
      publish(frame.current)
      return
    }
    if (frame.current.cursor >= count && frame.current.reveal >= 1) publish({ cursor: 0, reveal: 0 })
    changePlaying(true)
  }, [publish, changePlaying])

  useEffect(() => {
    if (!running || !trace) return
    const count = trace.trace.count
    let animation = 0, last = 0, updated = 0
    const tick = (now: number) => {
      if (!playing.current || currentTrace.current !== trace) return
      const dt = last ? Math.max(0, Math.min(50, now - last)) : 0
      last = now
      const previous = frame.current
      const rate = Math.max(0.13, count / 13_000) * speed
      const position = Math.min(count, previous.cursor + Math.min(dt * rate, 3000))
      const reveal = position >= count ? Math.min(1, previous.reveal + dt * speed / 640) : 0
      const finished = position >= count && reveal >= 1
      publish({ cursor: position, reveal }, now - updated >= 66 || finished)
      if (now - updated >= 66) updated = now
      if (finished) changePlaying(false)
      else animation = requestAnimationFrame(tick)
    }
    animation = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(animation)
  }, [running, trace, speed, publish, changePlaying])

  return { cursor, reveal, running, speed, setSpeed, begin, subscribe, toggle, scrub, step, skip }
}
