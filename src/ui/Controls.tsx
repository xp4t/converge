import { useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { Bike, CarFront, ChevronDown, Footprints, LocateFixed, Pause, Play, Plus, RotateCcw, SkipBack, SkipForward, Trash2, Zap } from 'lucide-react'
import type { Coordinate, TravelMode } from '../graph/network'
import { withinKerala } from '../graph/coverage'
import type { Place } from '../places'
import { PlacePicker } from './PlacePicker'
import type { Algorithm, Metric, Objective, SearchResult } from '../graph/search'
import { speeds } from '../hooks/usePlayback'
import { formatDistance, formatInteger, formatTime, modeNames, objectiveDescriptions, objectiveNames, type Participant, type RoutingSettings } from '../model'

export function IconButton({ label, children, onClick, disabled, className = '' }: {
  label: string; children: ReactNode; onClick: () => void; disabled?: boolean; className?: string
}) {
  return <button className={`icon-button ${className}`} type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled}>{children}</button>
}

function Segment<T extends string>({ label, options, value, change }: {
  label: string; options: { value: T; label: string; icon?: ReactNode; disabled?: boolean }[]; value: T; change: (id: T) => void
}) {
  return <div className="segmented" role="group" aria-label={label}>
    {options.map(option => <button key={option.value} type="button" disabled={option.disabled} aria-pressed={option.value === value}
      title={option.disabled ? 'Balanced meeting uses travel time' : undefined}
      className={option.value === value ? 'selected' : ''} onClick={() => change(option.value)}>{option.icon}{option.label}</button>)}
  </div>
}

const travels: { value: TravelMode; label: string; icon: ReactNode }[] = [
  { value: 'driving', label: 'Drive', icon: <CarFront size={14} /> },
  { value: 'walking', label: 'Walk', icon: <Footprints size={14} /> },
  { value: 'cycling', label: 'Bike', icon: <Bike size={15} /> },
]
export interface Editor { id?: string; name: string; lat: string; lon: string; location?: string }

interface SetupProps {
  people: Participant[]
  settings: RoutingSettings
  result?: SearchResult
  complete: boolean
  running: boolean
  ready: boolean
  editor: Editor | null
  placing: boolean
  setEditor: (editor: Editor | null) => void
  onManual: (name: string, position: Coordinate, id?: string, location?: string) => void
  onStartPlacing: () => void
  onFocus: (id: string) => void
  onRemove: (id: string) => void
  onSettings: (patch: Partial<RoutingSettings>) => void
  onRun: (both?: boolean) => void
  onReset: () => void
}

function LocationEditor({ editor, onChange, onManual, onStartPlacing, placing }: {
  editor: Editor; onChange: SetupProps['setEditor']; onManual: SetupProps['onManual']; onStartPlacing: () => void; placing: boolean
}) {
  const [message, setMessage] = useState('')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const lat = Number(editor.lat), lon = Number(editor.lon)
    if (!editor.lat.trim() || !editor.lon.trim() || !Number.isFinite(lat) || !Number.isFinite(lon) || !withinKerala({ lat, lon })) {
      setMessage('Enter coordinates within the Kerala map.')
      return
    }
    onManual(editor.name.trim(), { lat, lon }, editor.id, editor.location)
  }
  const selectPlace = (place: Place) => {
    setMessage('')
    onChange({ ...editor, lat: String(place.lat), lon: String(place.lon), location: place.name })
  }
  return <form className="location-form" onSubmit={submit}>
    <PlacePicker label="Search starting location" onSelect={selectPlace} dark />
    <label>Name<input autoFocus maxLength={22} value={editor.name} onChange={event => onChange({ ...editor, name: event.target.value })} /></label>
    <div className="coordinate-inputs">
      <label>Latitude<input inputMode="decimal" placeholder="10.008" value={editor.lat} onChange={event => onChange({ ...editor, lat: event.target.value, location: undefined })} /></label>
      <label>Longitude<input inputMode="decimal" placeholder="76.309" value={editor.lon} onChange={event => onChange({ ...editor, lon: event.target.value, location: undefined })} /></label>
    </div>
    {editor.location && <p className="chosen-location">{editor.location}</p>}
    {message && <p role="alert">{message}</p>}
    <div className="editor-actions">
      <button className="quiet-button" type="button" aria-pressed={placing} onClick={onStartPlacing}><LocateFixed size={14} /> {placing ? 'Placing…' : 'Use map'}</button>
      <button className="quiet-button" type="submit">Save</button>
      <button className="quiet-button" type="button" onClick={() => onChange(null)}>Cancel</button>
    </div>
  </form>
}

export function Setup(props: SetupProps) {
  const { people, settings, result, complete, running, ready, editor, placing, setEditor, onSettings, onRun, onReset } = props
  const routes = complete ? result?.meeting?.routes : undefined
  const longest = routes?.reduce((index, route, current) => route.seconds > routes[index].seconds ? current : index, 0)
  return <aside className="setup-rail" aria-label="Participants and routing settings">
    <section className="rail-section participants-section">
      <div className="rail-heading"><div><h2>Participants</h2><span className="rail-count">{String(people.length).padStart(2, '0')}</span></div>
        <IconButton label="Add participant" disabled={people.length >= 8} onClick={() => setEditor(editor && !editor.id ? null : { name: '', lat: '', lon: '' })}><Plus size={16} /></IconButton>
      </div>
      <div className="participant-list">
        {people.map((person, index) => <div className="person" key={person.id} style={{ '--person': person.color } as CSSProperties}>
          <button className="person-main" type="button" title={`Locate ${person.name}`} onClick={() => props.onFocus(person.id)}>
            <span className="person-avatar">{person.name[0].toUpperCase()}</span>
            <span className="person-text"><strong>{person.name}{longest === index && routes && <span className="longest-dot" title="Longest estimated journey" />}</strong><span title={person.location}>{person.location}</span></span>
          </button>
          <div className="person-end">
            {routes && <span title={formatTime(routes[index].seconds)}>{formatTime(routes[index].seconds).replace(' min', 'm').replace(' sec', 's')}</span>}
            <div className="person-actions">
              <IconButton label={`Move ${person.name}`} onClick={() => setEditor({ id: person.id, name: person.name, lat: String(person.lat), lon: String(person.lon), location: person.location })}><LocateFixed size={13} /></IconButton>
              <IconButton label={`Remove ${person.name}`} disabled={people.length <= 2} onClick={() => props.onRemove(person.id)}><Trash2 size={12} /></IconButton>
            </div>
          </div>
        </div>)}
      </div>
      {editor && <LocationEditor key={editor.id ?? 'new'} editor={editor} onChange={setEditor} onManual={props.onManual} onStartPlacing={props.onStartPlacing} placing={placing} />}
    </section>
    <section className="rail-section routing-section">
      <div className="rail-heading"><h2>Routing</h2><IconButton label="Reset map" onClick={onReset}><RotateCcw size={15} /></IconButton></div>
      <div className="field"><span>Travel mode</span><Segment label="Travel mode" options={travels} value={settings.travel} change={travel => onSettings({ travel })} /></div>
      <div className="field"><span>Edge weight</span><Segment<Metric> label="Edge weight" options={[
        { value: 'time', label: 'Travel time' },
        { value: 'distance', label: 'Distance', disabled: settings.objective === 'balanced' },
      ]} value={settings.metric} change={metric => onSettings({ metric })} /></div>
      <label className="field"><span>Optimization objective</span><span className="select-wrap"><select aria-label="Optimization objective" value={settings.objective}
        onChange={event => onSettings({ objective: event.target.value as Objective, ...(event.target.value === 'balanced' ? { metric: 'time' } : {}) })}>
        {Object.entries(objectiveNames).map(([id, name]) => <option value={id} key={id}>{name}</option>)}
      </select><ChevronDown size={13} /></span></label>
      {settings.objective === 'balanced' && <label className="field balance-field"><span>Inequality weight <b>{settings.balance.toFixed(2)}</b></span>
        <input type="range" aria-label="Inequality weight" min="0" max="1" step="0.05" value={settings.balance} onChange={event => onSettings({ balance: +event.target.value })} />
      </label>}
      <p className="objective-note">{objectiveDescriptions[settings.objective]}</p>
      <div className="run-actions">
        <button type="button" className="run-button" disabled={!ready || running} onClick={() => onRun()}><Play size={16} fill="currentColor" /> {running ? 'Computing…' : result ? 'Run again' : 'Run algorithm'}</button>
        <button type="button" className="run-both" disabled={!ready || running} onClick={() => onRun(true)}><Zap size={13} /> Run both algorithms</button>
      </div>
    </section>
  </aside>
}

export function AlgorithmSelect({ mode, onChange }: { mode: Algorithm; onChange: (mode: Algorithm) => void }) {
  return <Segment<Algorithm> label="Search algorithm" value={mode} change={onChange} options={[
    { value: 'sequential', label: modeNames.sequential },
    { value: 'concurrent', label: modeNames.concurrent },
  ]} />
}

export function Playback({ cursor, count, playing, finished, speed, onSpeed, toggle, scrub, step, skip }: {
  cursor: number; count: number; playing: boolean; finished: boolean; speed: number; onSpeed: (speed: number) => void; toggle: () => void; scrub: (step: number) => void; step: () => void; skip: () => void
}) {
  const percent = count ? 100 * cursor / count : 0
  return <div className="playback" aria-label="Playback controls">
    <div className="play-buttons">
      <IconButton label="Reset playback" onClick={() => scrub(0)} disabled={!count}><SkipBack size={15} /></IconButton>
      <IconButton className="play-toggle" label={playing ? 'Pause animation' : finished ? 'Replay animation' : 'Resume animation'} onClick={toggle} disabled={!count}>
        {playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
      </IconButton>
      <IconButton label="Next step" onClick={step} disabled={!count || cursor >= count}><SkipForward size={15} /></IconButton>
    </div>
    <label className="timeline"><span className="sr-only">Animation timeline</span><input type="range" min={0} max={Math.max(1, count)} value={cursor} disabled={!count}
      style={{ '--played': `${percent}%` } as CSSProperties} onChange={event => scrub(+event.target.value)} /></label>
    <span className="play-percent">{Math.round(percent)}<span>%</span></span>
    <label className="select-wrap speed-select"><span className="sr-only">Animation speed</span><select aria-label="Animation speed" value={speed} onChange={event => onSpeed(+event.target.value)}>
      {speeds.map(rate => <option key={rate} value={rate}>{rate}×</option>)}
    </select><ChevronDown size={12} /></label>
    <button className="skip-button" type="button" aria-label="Skip animation" onClick={skip} disabled={!count || finished}>Skip <span>animation</span></button>
  </div>
}

export function RouteList({ people, result }: { people: Participant[]; result: SearchResult }) {
  const routes = result.meeting?.routes
  if (!routes) return null
  const longest = routes.reduce((index, route, current) => route.seconds > routes[index].seconds ? current : index, 0)
  return <div className="route-list">
    {routes.map((route, index) => <div key={people[index].id}>
      <span className="route-person"><i style={{ background: people[index].color }} />{people[index].name}
        {longest === index && <small>Longest</small>}</span>
      <span>{formatDistance(route.meters)}</span><strong>{formatTime(route.seconds)}</strong>
    </div>)}
  </div>
}

export function LoadingPanel({ progress }: { progress: { message: string; nodes?: number; edges?: number } }) {
  return <div className="loading-layer" role="status">
    <span className="spinner" />
    <strong>{progress.message}</strong>
    <span>{progress.nodes === undefined ? 'OpenStreetMap · Kochi' : `${formatInteger(progress.nodes)} nodes · ${formatInteger(progress.edges ?? 0)} edges`}</span>
  </div>
}
