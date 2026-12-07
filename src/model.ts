import type { Coordinate, TravelMode } from './graph/network'
import type { Algorithm, Metric, Objective } from './graph/search'

export interface Participant extends Coordinate {
  id: string
  name: string
  location: string
  color: string
}
export interface RoutingSettings { mode: Algorithm; travel: TravelMode; metric: Metric; objective: Objective; balance: number }
export const defaultSettings: RoutingSettings = { mode: 'concurrent', travel: 'driving', metric: 'time', objective: 'fair', balance: 0.5 }
export const palette = ['#397ce7', '#9762d7', '#d97635', '#258d71', '#b94f77', '#4b91a7', '#ad813b', '#6c68ba']
// The station approach and the two landmark bus stops provide public starting access.
export const initialParticipants: Participant[] = [
  { id: 'nikhil', name: 'Nikhil', location: 'Kalamassery Town Metro Station', lat: 10.0581812, lon: 76.3216938, color: palette[0] },
  { id: 'meera', name: 'Meera', location: 'Infopark Kochi', lat: 10.015181, lon: 76.3635859, color: palette[1] },
  { id: 'jithin', name: 'Jithin', location: 'Hill Palace, Tripunithura', lat: 9.9519381, lon: 76.3613205, color: palette[2] },
  { id: 'aparna', name: 'Aparna', location: 'Mattancherry Palace', lat: 9.9583507, lon: 76.2591812, color: palette[3] },
]
export const modeNames = { concurrent: 'All at Once', sequential: 'One by One' }
export const objectiveNames = { fair: 'Fair meeting', combined: 'Shortest combined journey', balanced: 'Balanced meeting' }
export const objectiveDescriptions = {
  fair: 'Minimize the longest individual journey.',
  combined: 'Minimize everyone’s total travel cost.',
  balanced: 'Trade total travel time against the arrival spread.',
}
export const formatInteger = (value: number) => new Intl.NumberFormat('en-IN').format(value)
export const formatDistance = (meters: number) => `${(meters / 1000).toFixed(1)} km`
export const formatTime = (seconds: number) => seconds <= 0 ? '0 min' : seconds < 60 ? `${Math.round(seconds)} sec` : `${(seconds / 60).toFixed(1)} min`
export const formatCost = (value: number, metric: Metric) => metric === 'time' ? formatTime(value) : formatDistance(value)
export const formatElapsed = (milliseconds: number) => `${milliseconds.toFixed(milliseconds < 10 ? 2 : 1)} ms`
