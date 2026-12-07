import { motion, useReducedMotion } from 'framer-motion'
import { Activity, ArrowDownRight, ArrowUpRight, BookOpen, CircleHelp, Clock3, Navigation, Route, Target } from 'lucide-react'
import { traceFields as fields, traceStride, type Objective, type Algorithm, type Metric, type SearchResult } from '../graph/search'
import type { Results } from '../hooks/useRouting'
import { formatCost, formatDistance, formatElapsed, formatInteger, formatTime, modeNames, type Participant } from '../model'
import { meetingName } from './KochiMap'
import { RouteList } from './Controls'

const reductions = (base: number, optimized: number) => base ? (base - optimized) / base * 100 : undefined
const percentText = (value?: number) => value === undefined ? '—' : `${Math.abs(value).toFixed(1)}%`

function BarPair({ base, optimized, format = formatInteger }: { base: number; optimized: number; format?: (value: number) => string }) {
  const reduceMotion = useReducedMotion()
  const width = Math.max(base, optimized, 0.01)
  return <div className="metric-bars" aria-label={`One by One ${format(base)}. All at Once ${format(optimized)}.`}>
    {[{ value: base, key: 'baseline' }, { value: optimized, key: 'concurrent' }].map(({ value, key }) => (
      <div className={`bar-line ${key}`} key={key} aria-hidden="true">
        <div className="bar-track"><motion.div initial={reduceMotion ? false : { width: 0 }} animate={{ width: `${value / width * 100}%` }}
          transition={{ duration: reduceMotion ? 0 : 0.5, ease: 'easeOut' }} /></div>
        <span>{format(value)}</span>
      </div>
    ))}
  </div>
}

export function ResultRail({ result, results, cursor, people, busy, onCompare, onRunBoth, onLearn }: {
  result?: SearchResult; results: Results; cursor: number; people: Participant[]; busy: boolean; onCompare: () => void; onRunBoth: () => void; onLearn: () => void
}) {
  const total = result?.trace.count ?? 0
  const complete = !!result && cursor >= total
  const meeting = complete ? result.meeting : null
  const place = meeting && meetingName(meeting.name, meeting)
  const routes = meeting?.routes ?? []
  const distances = routes.map(route => route.meters)
  const times = routes.map(route => route.seconds)
  const latest = cursor ? (cursor - 1) * traceStride : -1
  const entries = result?.trace.entries
  const edges = complete ? result.stats.edges : latest >= 0 ? entries?.[latest + fields.edges] : 0
  const unique = complete ? result.stats.unique : latest >= 0 ? entries?.[latest + fields.unique] : 0
  const both = results.sequential && results.concurrent
  const improvement = both ? reductions(results.sequential!.stats.edges, results.concurrent!.stats.edges) : undefined
  return <aside className="result-rail" aria-label="Meeting result and statistics">
    <section className="rail-section result-section">
      <div className="rail-heading result-heading"><div><Target size={16} /><h2>{meeting ? 'Optimal meeting point' : 'Meeting point'}</h2></div></div>
      {meeting && place && result ? <>
        <h3>{place.title}</h3>
        <p className="meeting-location">{place.subtitle} <a aria-label="Open meeting point in OpenStreetMap" target="_blank" rel="noreferrer"
          href={`https://www.openstreetmap.org/?mlat=${meeting.lat}&mlon=${meeting.lon}#map=17/${meeting.lat}/${meeting.lon}`}><ArrowUpRight size={15} /></a></p>
        <div className="result-metrics">
          <div><Clock3 size={13} /><span>Longest journey</span><strong>{formatTime(Math.max(...times))}</strong></div>
          <div><Route size={13} /><span>Total distance</span><strong>{formatDistance(distances.reduce((sum, value) => sum + value, 0))}</strong></div>
          <div><Navigation size={13} /><span>Mean travel time</span><strong>{formatTime(times.reduce((sum, value) => sum + value, 0) / times.length)}</strong></div>
          <div><Activity size={13} /><span>Arrival spread</span><strong>{formatTime(Math.max(...times) - Math.min(...times))}</strong></div>
        </div>
        <details className="journey-details"><summary>Individual journeys</summary><RouteList people={people} result={result} /></details>
      </> : <p className="result-placeholder" role="status">
        {complete ? 'No shared road node found. Check the origin markers or try another travel mode.' : busy ? 'Searching the road network…' : result ? 'The result will appear as playback reaches the final search state.' : 'Run a search to find a road node everyone can reach.'}
      </p>}
    </section>
    <section className="rail-section live-section">
      <div className="rail-heading"><div><Activity size={15} /><h2>Search statistics</h2></div>
        <button className="icon-button" aria-label="Open algorithm guide" title="Open algorithm guide" type="button" onClick={onLearn}><CircleHelp size={15} /></button>
      </div>
      <dl className="live-stats">
        <div><dt>Graph states settled</dt><dd>{formatInteger(complete ? result.stats.settled : latest >= 0 ? entries?.[latest + fields.settled] ?? 0 : 0)}</dd></div>
        <div><dt>Road edges examined</dt><dd>{formatInteger(edges ?? 0)}</dd></div>
        <div><dt>Unique road segments</dt><dd>{formatInteger(unique ?? 0)}</dd></div>
        <div><dt>Computation time</dt><dd>{complete ? formatElapsed(result.stats.elapsed) : '—'}</dd></div>
      </dl>
    </section>
    <section className="rail-section compact-comparison">
      <div className="rail-heading"><h2>Edge examinations</h2>{improvement !== undefined && <span className="reduction">
        {improvement >= 0 ? <ArrowDownRight size={13} /> : <ArrowUpRight size={13} />}{percentText(improvement)}
      </span>}</div>
      {both ? <>
        <BarPair base={results.sequential!.stats.edges} optimized={results.concurrent!.stats.edges} />
        <button type="button" className="text-button" onClick={onCompare}>Compare algorithms <ArrowUpRight size={13} /></button>
      </> : <button type="button" className="text-button" onClick={onRunBoth} disabled={busy}>Run both for comparison <ArrowUpRight size={13} /></button>}
    </section>
  </aside>
}

export function Comparison({ results, metric, busy, runBoth }: { results: Results; metric: Metric; busy: boolean; runBoth: () => void }) {
  const { sequential, concurrent } = results
  if (!sequential || !concurrent) return <div className="compare-empty">
    <p>Run both searches with the same routing settings to compare their measured work.</p>
    <button className="site-button" type="button" onClick={runBoth} disabled={busy}>{busy ? 'Computing…' : 'Run both algorithms'}</button>
  </div>
  const rows = [
    { name: 'Graph states settled', base: sequential.stats.settled, optimized: concurrent.stats.settled },
    { name: 'Road edges examined', base: sequential.stats.edges, optimized: concurrent.stats.edges },
    { name: 'Unique road segments', base: sequential.stats.unique, optimized: concurrent.stats.unique },
    { name: 'Priority queue operations', base: sequential.stats.operations, optimized: concurrent.stats.operations },
    { name: 'Peak queue size', base: sequential.stats.peak, optimized: concurrent.stats.peak },
    { name: 'Computation time', base: sequential.stats.elapsed, optimized: concurrent.stats.elapsed, format: formatElapsed },
  ]
  const reduction = reductions(sequential.stats.edges, concurrent.stats.edges)
  const sequentialCost = sequential.meeting?.cost
  const concurrentCost = concurrent.meeting?.cost
  const same = sequentialCost !== undefined && concurrentCost !== undefined &&
    Math.abs(sequentialCost - concurrentCost) < 1e-8 * Math.max(1, sequentialCost)
  return <div className="comparison-block">
    <div className="comparison-summary">
      <div className="comparison-number"><span>{percentText(reduction)}</span><p>{reduction === undefined ? 'Edge reduction unavailable' : reduction === 0 ? 'Equal edge examinations' : `${reduction > 0 ? 'Fewer' : 'More'} edge examinations`}</p></div>
      <div><p className="small-label">MEETING COST</p><strong>{same ? formatCost(sequentialCost!, metric) : sequentialCost === undefined && concurrentCost === undefined ? 'Unreachable' : 'See both values'}</strong>
        <p>{same ? 'Both algorithms reached the same optimum.' : sequentialCost === undefined && concurrentCost === undefined ? 'Neither search found a shared node.' : `One by One: ${sequentialCost === undefined ? '—' : formatCost(sequentialCost, metric)} · All at Once: ${concurrentCost === undefined ? '—' : formatCost(concurrentCost, metric)}`}</p></div>
    </div>
    <div className="comparison-table">
      <div className="chart-legend"><span><i /> One by One</span><span><i /> All at Once</span></div>
      {rows.map(row => <div className="comparison-row" key={row.name}><h3>{row.name}</h3><BarPair {...row} />
        <span className="comparison-delta">{row.base ? `${row.optimized === row.base ? '' : row.optimized < row.base ? '−' : '+'}${percentText(reductions(row.base, row.optimized))}` : '—'}</span>
      </div>)}
    </div>
  </div>
}

const pseudocode = {
  sequential: [
    'For each origin, seed its own min-heap',
    'Pop and settle its closest unvisited node',
    'Relax the outgoing road edges',
    'Finish every origin’s search',
    'Score nodes reached by every origin',
    'Reconstruct the routes from predecessors',
  ],
  concurrent: [
    'Seed one min-heap with every origin',
    'Pop the globally cheapest unsettled state',
    'Relax roads for this origin only',
    'Score each node settled by every origin',
    'Stop once no unfinished node can improve the result',
    'Reconstruct the routes from predecessors',
  ],
}

export function LiveLesson({ result, cursor, reveal, people, mode, objective, metric }: {
  result?: SearchResult; cursor: number; reveal: number; people: Participant[]; mode: Algorithm; objective: Objective; metric: Metric
}) {
  const index = cursor && result?.trace.count ? (Math.min(cursor, result.trace.count) - 1) * traceStride : -1
  const entry = result?.trace.entries
  const at = (field: number) => index >= 0 ? entry?.[index + field] ?? 0 : 0
  const done = !!result && cursor >= result.trace.count
  const active = cursor && !done ? people[at(fields.origin)]?.name : ''
  const searchLine = at(fields.candidate) ? 3 : at(fields.relaxed) >= 0 ? 2 : 1
  const finishLine = reveal < 0.2 && mode === 'concurrent' && result?.meeting ? 3 : reveal < 0.45 || !result?.meeting ? 4 : 5
  const current = !result || (!cursor && !done) ? 0 : done ? finishLine : searchLine
  return <div className="live-lesson">
    <div className="lesson-caption"><BookOpen size={17} /><strong>Live pseudocode</strong><span>{modeNames[mode]}</span></div>
    <ol>{pseudocode[mode].map((line, index) => <li className={index === current ? 'line-active' : ''} key={line}
      aria-current={index === current ? 'step' : undefined}><span>{String(index + 1).padStart(2, '0')}</span>{line}</li>)}</ol>
    <div className="lesson-stats">
      <span>Queue <strong>{formatInteger(done && !result.stats.early ? 0 : at(fields.queue))}</strong></span>
      <span>Queue operations <strong>{formatInteger(done ? result.stats.operations : at(fields.operations))}</strong></span>
      <span>Shared candidates <strong>{formatInteger(done ? result.stats.candidates : at(fields.candidates))}</strong></span>
      {result && result.trace.interval > 1 && <span>Sampled playback · exact search counts</span>}
      {active && <span>{active} <strong>{formatCost(result?.trace.costs[cursor - 1] ?? 0, metric)}</strong></span>}
    </div>
    <p>{done
      ? result.meeting
        ? result.stats.early ? 'The queue’s lower bound certified the optimum. The final routes follow stored predecessors.' : 'The available states have been evaluated and predecessors reconstruct the routes.'
        : 'The search did not find a road node reachable from every snapped origin.'
      : objective === 'fair' ? 'With a globally ordered queue, the first shared settled node minimizes the longest trip.' : 'The concurrent search keeps checking candidates until an admissible lower bound rules out an improvement.'}</p>
  </div>
}
