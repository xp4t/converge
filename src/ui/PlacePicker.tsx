import { useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react'
import { MapPin, Search } from 'lucide-react'
import { fallbackPlaces, findPlaces, loadPlaceIndex, type Place, type PlaceEntry } from '../places'

export function PlacePicker({ label, onSelect, autoFocus, dark = false }: {
  label: string; onSelect: (place: Place) => void; autoFocus?: boolean; dark?: boolean
}) {
  const id = useId()
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState<PlaceEntry[]>(fallbackPlaces)
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const term = query.trim()
  const results = useMemo(() => findPlaces(index, term), [index, term])
  const expanded = open && term.length >= 2

  useEffect(() => {
    let current = true
    setStatus('loading')
    void loadPlaceIndex().then(places => {
      if (current) { setIndex(places); setStatus('ready') }
    }).catch(() => { if (current) setStatus('error') })
    return () => { current = false }
  }, [])

  const select = (place: Place) => {
    setQuery(place.name)
    setOpen(false)
    setActive(-1)
    onSelect(place)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape' && expanded) {
      event.stopPropagation()
      setOpen(false)
      setActive(-1)
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && results.length) {
      event.preventDefault()
      setOpen(true)
      setActive(current => event.key === 'ArrowDown' ? (current + 1) % results.length : current < 0 ? results.length - 1 : (current - 1 + results.length) % results.length)
    } else if (event.key === 'Enter' && expanded) {
      event.preventDefault()
      const place = results[active < 0 ? 0 : active]
      if (place) select(place)
    }
  }

  return <div className={`place-picker ${dark ? 'place-picker-dark' : ''}`}>
    <div className="place-input">
      <Search aria-hidden="true" size={15} />
      <input value={query} aria-label={label} placeholder="Search Kerala by name" autoComplete="off" autoFocus={autoFocus}
        role="combobox" aria-autocomplete="list" aria-expanded={expanded} aria-controls={id}
        aria-activedescendant={expanded && results[active] ? `${id}-${active}` : undefined}
        onChange={event => { setQuery(event.target.value); setOpen(true); setActive(-1) }}
        onFocus={() => setOpen(true)} onBlur={() => { setOpen(false); setActive(-1) }} onKeyDown={onKeyDown} />
    </div>
    {expanded && <div className="place-dropdown">
      <ul id={id} role="listbox" aria-label="Place suggestions">
        {results.map((place, index) => <li key={place.id} id={`${id}-${index}`} role="option" aria-selected={active === index}
          onPointerDown={event => event.preventDefault()} onClick={() => select(place)}>
          <MapPin aria-hidden="true" size={14} /><span>{place.name}</span><small>{place.kind.replaceAll('_', ' ')}</small>
        </li>)}
      </ul>
      {status === 'loading' && !results.length && <p role="status">Loading the Kerala place index…</p>}
      {status === 'error' && <p role="status">Kerala place search is unavailable. You can still use the map or enter coordinates.</p>}
      {status === 'ready' && !results.length && <p role="status">No matching place found.</p>}
    </div>}
  </div>
}
