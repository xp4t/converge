import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowRight, ArrowUpRight, BookOpen, ChevronDown, CircleHelp, Compass, MapPin, Moon, Search, Sun, Target, X } from 'lucide-react'
import { Comparison, LiveLesson, ResultRail } from './ui/Analysis'
import { AlgorithmSelect, LoadingPanel, Playback, Setup, type Editor } from './ui/Controls'
import { KochiMap } from './ui/KochiMap'
import { PlacePicker } from './ui/PlacePicker'
import { withinKerala, withinKochi } from './graph/coverage'
import type { Place } from './places'
import { useRouting } from './hooks/useRouting'
import { usePlayback } from './hooks/usePlayback'
import { traceFields, traceStride } from './graph/search'
import type { Coordinate } from './graph/network'
import { defaultSettings, formatInteger, initialParticipants, modeNames, palette, type Participant, type RoutingSettings } from './model'

function Brand() {
  return <a className="brand" href="#top" aria-label="Converge home">
    <span className="brand-mark"><svg width="25" height="25" viewBox="0 0 25 25" fill="none" aria-hidden="true">
      <path d="M4 4.5 12.5 13M21 4.5 12.5 13M12.5 21v-8" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
      <circle cx="4" cy="4.5" r="2.15" fill="currentColor" /><circle cx="21" cy="4.5" r="2.15" fill="currentColor" />
      <circle cx="12.5" cy="21" r="2.15" fill="currentColor" /><circle cx="12.5" cy="13" r="3" fill="currentColor" />
    </svg></span><span>Converge</span>
  </a>
}

const scrollToSection = (id: string) => {
  document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  history.replaceState(null, '', '#' + id)
}

const sourceLabels = { snapshot: 'OSM snapshot', overpass: 'Live Overpass data', cache: 'Cached Overpass data' }
const graphSize = (graph?: { from: Uint32Array; to: Uint32Array; ids: Float64Array }) => {
  if (!graph) return null
  const active = new Uint8Array(graph.ids.length)
  for (let i = 0; i < graph.to.length; i++) { active[graph.from[i]] = 1; active[graph.to[i]] = 1 }
  return { nodes: active.reduce((sum, value) => sum + value, 0), edges: graph.to.length }
}

export default function App() {
  const routing = useRouting()
  const playback = usePlayback()
  const [people, setPeople] = useState<Participant[]>(initialParticipants)
  const [settings, setSettings] = useState(defaultSettings)
  const [dark, setDark] = useState(false)
  const [modal, setModal] = useState(false)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [placing, setPlacing] = useState(false)
  const [placementError, setPlacementError] = useState('')
  const [placeSearch, setPlaceSearch] = useState(false)
  const [preview, setPreview] = useState<Place | null>(null)
  const [focus, setFocus] = useState('')
  const [fit, setFit] = useState(0)
  const [mobile, setMobile] = useState<'setup' | 'result' | null>(null)
  const [liveLesson, setLiveLesson] = useState(true)
  const lastNetwork = useRef<typeof routing.network>(undefined)
  const animateNext = useRef(false)
  const participantNumber = useRef(0)
  const surface = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)

  const statewide = people.some(person => !withinKochi(person))
  const kochiGraph = routing.network?.graphs[settings.travel]
  const graph = statewide ? routing.kerala : kochiGraph
  const kochiSize = useMemo(() => graphSize(kochiGraph), [kochiGraph])
  const size = statewide ? routing.kerala : kochiSize

  const result = routing.results[settings.mode]
  const { begin, scrub, subscribe, cursor, reveal } = playback
  const complete = !!result && cursor >= result.trace.count
  const activeOrigin = settings.mode === 'sequential' && cursor > 0 && result
    ? result.trace.entries[(cursor - 1) * traceStride + traceFields.origin] ?? -1 : -1
  const networkReady = statewide || !!routing.network
  const startupError = !statewide && !networkReady && !!routing.loadError
  const routingError = routing.error || (statewide ? '' : routing.loadError)
  const localKerala = routing.kerala?.regional
  const kochiSource = routing.source ? sourceLabels[routing.source] : 'Loading road network'
  const sourceLabel = startupError ? 'Road network unavailable'
    : routing.loading && !statewide && networkReady ? 'Refreshing from Overpass'
    : statewide ? (localKerala ? 'Kerala local roads' : 'Kerala atlas') : kochiSource
  const networkNote = !statewide ? 'Drag a participant marker or search for a different starting place.'
    : localKerala ? 'This search uses the detailed road network around the starts.'
    : 'Kerala routes use statewide main roads and local roads near the starting points.'
  const rerun = routing.run

  useEffect(() => {
    if (!routing.network || lastNetwork.current === routing.network) return
    lastNetwork.current = routing.network
    if (statewide) return
    animateNext.current = false
    rerun(people, settings, [settings.mode, settings.mode === 'concurrent' ? 'sequential' : 'concurrent'])
  }, [routing.network, people, settings, rerun, statewide])

  useEffect(() => {
    begin(result, animateNext.current)
    if (result) animateNext.current = false
  }, [result, begin])

  useEffect(() => {
    if (modal) dialog.current?.showModal()
    else dialog.current?.close()
  }, [modal])

  const applySettings = (patch: Partial<RoutingSettings>) => {
    if (Object.keys(patch).every(key => settings[key as keyof RoutingSettings] === patch[key as keyof RoutingSettings])) return
    setSettings(current => ({ ...current, ...patch }))
    if (Object.keys(patch).some(key => key !== 'mode') || routing.running) {
      animateNext.current = false
      routing.invalidate()
      begin(undefined)
    }
  }

  const run = (both = false, animate = true) => {
    if (!networkReady) return
    animateNext.current = animate && !matchMedia('(prefers-reduced-motion: reduce)').matches
    begin(undefined)
    setPreview(null)
    routing.run(people, settings, both ? [settings.mode, settings.mode === 'concurrent' ? 'sequential' : 'concurrent'] : [settings.mode], !both)
  }

  const replacePeople = useCallback((update: (current: Participant[]) => Participant[]) => {
    setPeople(update)
    setFocus('')
    routing.invalidate()
    begin(undefined)
  }, [routing.invalidate, begin])

  const onMove = useCallback((id: string, position: Coordinate) => {
    replacePeople(current => current.map(person => person.id === id ? { ...person, ...position, location: 'Custom location' } : person))
  }, [replacePeople])

  const onManual = useCallback((name: string, position: Coordinate, id?: string, location = 'Custom location') => {
    if (!withinKerala(position)) return
    const { lat, lon } = position
    if (id) replacePeople(current => current.map(person => person.id !== id ? person : {
      ...person, lat, lon, name: name || person.name, location,
    }))
    else {
      const nextId = `participant-${++participantNumber.current}`
      replacePeople(current => {
        if (current.length >= 8) return current
        const color = palette.find(item => !current.some(person => person.color === item)) ?? palette[0]
        return [...current, { id: nextId, lat, lon, color, name: name || `Participant ${current.length + 1}`, location }]
      })
    }
    setEditor(null)
    setPlacing(false)
    setPlacementError('')
    setPreview(null)
    setPlaceSearch(false)
  }, [replacePeople])

  const cancelPlacement = useCallback(() => {
    setPlacementError('')
    setPlacing(false)
  }, [])
  useEffect(() => {
    if (!placing) return
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') cancelPlacement() }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [placing, cancelPlacement])

  const onPlace = useCallback((position: Coordinate) => {
    if (!editor) return
    if (!withinKerala(position)) { setPlacementError('Choose a location within Kerala.'); return }
    onManual(editor.name.trim(), position, editor.id)
  }, [editor, onManual])
  const onFocus = (id: string) => {
    setFocus('')
    requestAnimationFrame(() => setFocus(id))
    setMobile(null)
    if (matchMedia('(max-width: 760px)').matches) surface.current?.scrollIntoView({ block: 'nearest' })
  }
  const onStartPlacing = () => {
    setPreview(null)
    setPlaceSearch(false)
    setPlacementError('')
    setPlacing(state => !state)
    setMobile(null)
    if (matchMedia('(max-width: 760px)').matches) surface.current?.scrollIntoView({ block: 'nearest' })
  }
  const closeEditor = (value: Editor | null) => {
    if (!value || value.id !== editor?.id) cancelPlacement()
    setEditor(value)
  }
  const remove = (id: string) => {
    if (editor?.id === id) closeEditor(null)
    replacePeople(current => current.filter(person => person.id !== id))
  }
  const togglePlaceSearch = () => {
    cancelPlacement()
    setPlaceSearch(open => !open)
    setPreview(null)
  }
  const reset = () => {
    setSettings(defaultSettings)
    closeEditor(null)
    setPlaceSearch(false)
    setPreview(null)
    setFit(value => value + 1)
    replacePeople(() => initialParticipants)
    if (routing.network) {
      animateNext.current = false
      routing.run(initialParticipants, defaultSettings, ['concurrent', 'sequential'])
    }
  }
  const compare = () => scrollToSection('comparison')
  const learn = () => { setLiveLesson(true); scrollToSection('guide') }

  return <>
    <header className="site-header" id="top">
      <div className="site-container nav-content">
        <Brand />
        <nav aria-label="Main navigation"><a href="#visualizer">Visualizer</a><a href="#comparison">Comparison</a><a href="#guide">Algorithm guide</a></nav>
        <button className="about-link" aria-label="About" type="button" onClick={() => setModal(true)}><CircleHelp size={16} /> <span>About</span></button>
      </div>
    </header>

    <main>
      <section className="site-container hero" aria-labelledby="hero-title">
        <div className="hero-title-block">
          <div className="hero-label"><MapPin size={15} /> <span>Kerala, India</span><span className="label-divider" /><span className="hero-coordinate">OpenStreetMap road network</span></div>
          <h1 id="hero-title">Different journeys.<br /><span>One destination.</span></h1>
        </div>
        <div className="hero-aside">
          <p>Find a meeting point on Kerala’s roads and compare two versions of Dijkstra’s algorithm. Start with the Kochi demo or search for your own starting places.</p>
          <a className="site-button" href="#visualizer">Explore the visualizer <ArrowDown size={17} /></a>
        </div>
      </section>

      <section className="site-container visualizer-section" id="visualizer" aria-label="Interactive routing visualizer">
        <div className="lab" ref={surface}>
          <header className="lab-header">
            <div className="lab-title"><Compass size={19} /><h2>Meeting point visualizer</h2></div>
            <div className="lab-tools">
              <button type="button" className="theme-button place-search-toggle" aria-label="Search places" aria-expanded={placeSearch} title="Search places" onClick={togglePlaceSearch}><Search size={17} /><span>Search places</span></button>
              <AlgorithmSelect mode={settings.mode} onChange={mode => applySettings({ mode })} />
              <button type="button" className="theme-button" aria-label={dark ? 'Switch to light map' : 'Switch to dark map'} title={dark ? 'Light map' : 'Dark map'} onClick={() => setDark(current => !current)}>{dark ? <Sun size={17} /> : <Moon size={17} />}</button>
            </div>
          </header>
          <div className={`lab-grid ${mobile === 'setup' ? 'show-setup' : ''} ${mobile === 'result' ? 'show-result' : ''}`}>
            <Setup people={people} settings={settings} result={result} complete={complete} running={routing.running}
              ready={networkReady} editor={editor} placing={placing} setEditor={closeEditor}
              onSettings={applySettings} onManual={onManual} onStartPlacing={onStartPlacing} onFocus={onFocus}
              onRemove={remove} onRun={run} onReset={reset}
            />
            <div className="map-column">
              <div className="map-stage">
                <KochiMap people={people} graph={graph} result={result} snaps={routing.snaps} complete={complete && reveal > 0.65} animating={playback.running && !complete} activeOrigin={activeOrigin} dark={dark}
                  adding={placing} placementError={placementError} onCancelPlace={cancelPlacement} preview={preview} statewide={statewide} focus={focus} fit={fit} subscribe={subscribe} onPlace={onPlace} onMove={onMove} />
                {placeSearch && <div className="map-place-search" onKeyDown={event => { if (event.key === 'Escape') togglePlaceSearch() }}>
                  <div className="map-place-search-header"><strong>Find a place</strong><button type="button" aria-label="Close place search" onClick={togglePlaceSearch}><X size={16} /></button></div>
                  <PlacePicker label="Search Kerala places" autoFocus onSelect={setPreview} />
                  {preview && <button type="button" className="map-place-add" disabled={people.length >= 8}
                    onClick={() => onManual('', preview, undefined, preview.name)}>Add participant here</button>}
                </div>}
                {routing.loading && !networkReady && <LoadingPanel progress={routing.progress} />}
                {statewide && routing.running && <div className="map-working" role="status"><span className="spinner" />{routing.searchProgress}</div>}
                {routingError && <div className="map-error" role="alert">{routingError}
                  {startupError && <button type="button" onClick={() => routing.load()}>Retry road network</button>}
                </div>}
                {complete && !result.meeting && routing.snaps.some(item => !item) && <div className="map-error" role="alert">No accessible road within 850 m of {people.filter((_, index) => !routing.snaps[index]).map(person => person.name).join(', ')}.</div>}
              </div>
              <Playback cursor={cursor} count={result?.trace.count ?? 0} playing={playback.running} finished={reveal >= 1} speed={playback.speed}
                onSpeed={playback.setSpeed} toggle={playback.toggle} scrub={scrub} step={playback.step} skip={playback.skip} />
            </div>
            <ResultRail result={result} results={routing.results} cursor={cursor} people={people} busy={routing.running}
              onCompare={compare} onRunBoth={() => run(true, false)} onLearn={learn} />
            <div className="mobile-controls">
              <button type="button" aria-expanded={mobile === 'setup'} onClick={() => setMobile(current => current === 'setup' ? null : 'setup')}>Participants & routing <ChevronDown size={14} /></button>
              <button type="button" aria-expanded={mobile === 'result'} onClick={() => setMobile(current => current === 'result' ? null : 'result')}>Results <ChevronDown size={14} /></button>
              <button type="button" disabled={!networkReady || routing.running} onClick={() => run()}>{routing.running ? 'Running…' : 'Run'}</button>
            </div>
          </div>
          <div className="network-strip">
            <span><i className={networkReady ? 'network-dot ready' : 'network-dot'} /> {sourceLabel}</span>
            {size && <span>{formatInteger(size.nodes)} nodes <span className="strip-divider">/</span> {formatInteger(size.edges)} directed edges</span>}
            <span className="estimates">Travel times are estimates</span>
          </div>
        </div>
        <div className="map-footnote">
          <span><Target size={14} /> {networkNote}</span>
          <button type="button" onClick={() => setModal(true)}>Road network details <ArrowUpRight size={13} /></button>
        </div>
      </section>

      <section className="site-container content-block" id="comparison">
        <div className="section-heading"><div><span className="section-tag">Performance comparison</span><h2>Two searches. One optimum.</h2></div>
          <p>One by One explores each reachable network. All at Once shares a priority queue and can stop as soon as the meeting cost is proven optimal.</p>
        </div>
        <Comparison results={routing.results} metric={settings.metric} busy={routing.running || !networkReady} runBoth={() => run(true, false)} />
      </section>

      <section className="site-container content-block guide" id="guide">
        <div className="section-heading"><div><span className="section-tag">Algorithm guide</span><h2>How the searches meet.</h2></div>
          <p>Each participant keeps their own distance and predecessor map. A node is a candidate once everyone can reach it.</p>
        </div>
        <div className="guide-content">
          <div className="guide-copy">
            <details open><summary>What makes a meeting point fair?</summary><p>For each shared road node, find the longest of the shortest journeys to it. Fair meeting chooses the node with the smallest such journey. The combined objective minimizes the sum. Balanced meeting minimizes the sum of estimated travel times plus a configurable fraction of the gap between the earliest and latest arrivals.</p></details>
            <details><summary>When can the concurrent search stop?</summary><p>States leave the shared heap in nondecreasing cost order, so the first node settled by every origin minimizes the maximum cost. The other objectives compare the best known candidate against lower bounds for unfinished nodes. Settled distances are exact. Every unsettled distance is at least the queue minimum. Sum and sum plus λ times the range can only increase when a component increases, for 0 ≤ λ ≤ 1.</p></details>
            <details><summary>Why use Dijkstra instead of breadth-first search?</summary><p>Breadth-first search minimizes the number of edges. Kerala’s road segments vary in length and speed. Dijkstra minimizes the sum of nonnegative road weights, which represents distance or estimated travel time.</p></details>
            <details><summary>Time and space complexity</summary><p>With k participants, V graph nodes, and E directed edges, the sequential search takes O(k(V + E) log(E + 1)) time with a binary heap and lazy duplicate entries. The shared heap can contain O(kE) entries, so concurrent queue work is O(k(V + E) log(kE + 1)) in the worst case. The optional certification scans are geometrically spaced, each taking O(kV). Distance, predecessor, and settled-state storage are O(kV). The optional playback record also stores successful relaxations, up to O(kE).</p></details>
          </div>
          <div>
            <button type="button" className="lesson-toggle" aria-expanded={liveLesson} onClick={() => setLiveLesson(current => !current)}><BookOpen size={16} /> {liveLesson ? 'Hide' : 'Show'} live lesson <ChevronDown size={15} /></button>
            {liveLesson && <LiveLesson result={result} cursor={cursor} reveal={reveal} people={people} mode={settings.mode} objective={settings.objective} metric={settings.metric} />}
          </div>
        </div>
      </section>
    </main>

    <footer className="site-footer">
      <div className="site-container">
        <Brand />
        <div className="footer-details">
          <span className="footer-credits">
            Built by <a href="https://rithwik.is-a.dev/">rithwik.is-a.dev</a>
            <span aria-hidden="true"> · </span>
            <a href="https://github.com/xp4t">GitHub</a>
          </span>
          <span>Road geometry © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a></span>
        </div>
        <a href="#top">Back to top <ArrowRight size={14} /></a>
      </div>
    </footer>

    <dialog ref={dialog} className="about-dialog" onClose={() => setModal(false)} onCancel={() => setModal(false)}>
      <form method="dialog">
        <div className="dialog-heading"><h2>Road network</h2><button aria-label="Close road network details" type="submit">×</button></div>
        <p>Converge calculates journeys on OpenStreetMap roads. The Kochi demo uses the full local extract. Kerala searches combine public main roads with detailed roads near the starts. Travel times use road class and speed limits.</p>
        <p>Source: {statewide ? 'Kerala atlas' : routing.source ? sourceLabels[routing.source] : 'Unavailable'}. {(statewide ? routing.kerala?.date : routing.network?.date)?.slice(0, 10)}</p>
        <p>Active search: {modeNames[settings.mode]}. {routing.refreshStatus === 'unavailable'
          ? 'Overpass is currently unavailable. The local graph remains usable.'
          : routing.refreshStatus === 'uncached'
            ? 'The Overpass download could not be saved to this browser.'
            : routing.refreshStatus === 'ready' && routing.source === 'snapshot'
              ? 'A fresh Overpass graph is available on your next visit.'
              : 'Converge keeps processed graphs in browser storage when available.'}</p>
        {!statewide && <button type="button" className="site-button" disabled={routing.loading} onClick={() => {
          routing.load(true); setModal(false)
        }}>{routing.loading ? 'Loading…' : 'Refresh from Overpass'} <ArrowUpRight size={15} /></button>}
      </form>
    </dialog>
  </>
}
