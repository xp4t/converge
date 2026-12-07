import { useCallback, useEffect, useRef, useState } from 'react'
import type { Algorithm, SearchResult } from '../graph/search'
import type { BuiltNetwork, snap } from '../graph/network'
import type { NetworkSource, RefreshStatus } from '../graph/sources'
import type { KeralaView, Reply, Request } from '../graph/worker'
import type { Participant, RoutingSettings } from '../model'
import { withinKochi } from '../graph/coverage'

export type Results = Partial<Record<Algorithm, SearchResult>>
const createWorker = () => new Worker(new URL('../graph/worker.ts', import.meta.url), { type: 'module' })
const keralaBase = new URL(import.meta.env.BASE_URL + 'data/kerala/', document.baseURI).href
const snapshot = new URL(import.meta.env.BASE_URL + 'data/kochi-network.json.gz', document.baseURI).href

export function useRouting() {
  const loader = useRef<Worker | null>(null)
  const runner = useRef<Worker | null>(null)
  const keralaSelected = useRef(false)
  const [network, setNetwork] = useState<BuiltNetwork>()
  const [source, setSource] = useState<NetworkSource>()
  const [refreshStatus, setRefreshStatus] = useState<RefreshStatus>()
  const [loading, setLoading] = useState(true)
  const [progress, setProgress] = useState<{ message: string; nodes?: number; edges?: number }>({ message: 'Preparing Kochi’s road network' })
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [searchProgress, setSearchProgress] = useState('')
  const [running, setRunning] = useState(false)
  const [kerala, setKerala] = useState<KeralaView>()
  const [results, setResults] = useState<Results>({})
  const [snaps, setSnaps] = useState<ReturnType<typeof snap>[]>([])

  const cancel = useCallback(() => {
    runner.current?.terminate()
    runner.current = null
    setRunning(false)
  }, [])

  const invalidate = useCallback(() => {
    cancel()
    setResults({})
    setSnaps([])
    setKerala(undefined)
    keralaSelected.current = false
    setError('')
  }, [cancel])

  const load = useCallback((refresh = false) => {
    loader.current?.terminate()
    const worker = createWorker()
    loader.current = worker
    setLoading(true)
    setLoadError('')
    setRefreshStatus(undefined)
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (loader.current !== worker) return
      if (data.type === 'progress') setProgress(data)
      if (data.type === 'network') {
        if (!keralaSelected.current) {
          cancel()
          setResults({})
          setSnaps([])
        }
        setNetwork(data.network)
        setSource(data.source)
        setLoading(false)
      }
      if (data.type === 'refresh') { setRefreshStatus(data.status); setLoading(false) }
      if (data.type === 'error') { setLoadError(data.message); setLoading(false) }
    }
    worker.onerror = () => {
      if (loader.current !== worker) return
      setLoading(false)
      setLoadError('The road data worker could not start.')
    }
    worker.postMessage({ type: 'load', snapshot, refresh } satisfies Request)
  }, [cancel])

  useEffect(() => {
    load()
    return () => {
      loader.current?.terminate()
      runner.current?.terminate()
      loader.current = runner.current = null
    }
  }, [load])

  const run = useCallback((people: Participant[], settings: RoutingSettings, modes: Algorithm[], keepComparison = false) => {
    const statewide = people.some(person => !withinKochi(person))
    const selected = network?.graphs[settings.travel]
    if (people.length === 0 || (!statewide && !selected)) return
    cancel()
    keralaSelected.current = statewide
    const worker = createWorker()
    runner.current = worker
    setRunning(true)
    setResults(current => {
      if (!keepComparison) return {}
      const next = { ...current }
      for (const mode of modes) delete next[mode]
      return next
    })
    if (statewide) setSearchProgress('Preparing the Kerala road network')
    setError('')
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (runner.current !== worker) return
      if (data.type === 'progress') setSearchProgress(data.message)
      if (data.type === 'kerala') setKerala(data.view)
      if (data.type === 'result') {
        setResults(current => ({ ...current, [data.result.mode]: data.result }))
        setSnaps(data.snaps)
      }
      if (data.type === 'error') { setError(data.message); cancel() }
      if (data.type === 'done') cancel()
    }
    worker.onerror = () => {
      if (runner.current !== worker) return
      setError('The search worker could not start.')
      cancel()
    }
    const { metric, objective, balance, travel } = settings
    const request = { type: 'run' as const, origins: people, options: { metric, objective, balance }, modes }
    worker.postMessage((statewide ? { ...request, kerala: { base: keralaBase, travel } } : { ...request, graph: selected! }) satisfies Request)
  }, [network, cancel])

  return { network, kerala, source, refreshStatus, loading, progress, searchProgress, loadError, error, running, results, snaps, load, run, invalidate }
}
