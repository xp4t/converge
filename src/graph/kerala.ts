import { selectKeralaTiles } from './coverage'
import { KeralaGraphBuilder } from './keralaGraph'
import type { Coordinate, Graph, OsmData, TravelMode } from './network'
import { cache, readGzip, type NetworkProgress } from './sources'

export interface KeralaManifest { date: string; tiles: string[]; backbone: string[]; placeCount: number }
type KeralaCache = { version: string; graph: Graph }

async function addExtracts(
  builder: KeralaGraphBuilder, base: string, names: string[], skipMainRoads: boolean, progress: NetworkProgress, label: string,
) {
  // Decode only two files at a time, even when participants span the state.
  for (let i = 0; i < names.length; i += 2) {
    const batch = await Promise.all(names.slice(i, i + 2).map(file => readGzip<OsmData>(new URL(file + '.json.gz', base).href)))
    for (const extract of batch) builder.add(extract, skipMainRoads)
    progress(`${label} (${Math.min(i + batch.length, names.length)} of ${names.length})`)
  }
}

export async function loadKeralaGraph(base: string, origins: Coordinate[], travel: TravelMode, progress: NetworkProgress, regional: boolean) {
  progress('Opening the Kerala road atlas')
  const response = await fetch(new URL('manifest.json', base))
  if (!response.ok) throw new Error('The Kerala atlas could not load. Try running the search again.')
  const manifest = await response.json() as KeralaManifest
  if (!Array.isArray(manifest.tiles) || !Array.isArray(manifest.backbone) || !manifest.backbone.length) {
    throw new Error('The Kerala road catalog is incomplete. Reload the page and try again.')
  }
  const tiles = selectKeralaTiles(origins, manifest.tiles)
  regional = regional && tiles.length > 0
  const key = `kerala-roads-v3-${travel}-${regional ? 'local' : 'statewide'}`
  const version = manifest.date + ':' + tiles.join(',')
  const saved = await cache<KeralaCache>(key).catch(() => undefined)
  if (saved?.version === version) return { graph: saved.graph, date: manifest.date, regional }

  const builder = new KeralaGraphBuilder(travel)
  if (!regional) await addExtracts(builder, base, manifest.backbone, false, progress, 'Loading statewide roads')
  await addExtracts(builder, base, tiles, !regional, progress, 'Loading local road tiles')
  progress(`Building the Kerala ${travel} graph`)
  const graph = builder.finish()
  if (!graph.to.length) throw new Error('No public roads were available for this travel mode.')
  // Retain one network per travel mode and scope so arbitrary selections do not grow disk use.
  await cache(key, { graph, version } satisfies KeralaCache).catch(() => undefined)
  return { graph, date: manifest.date, regional }
}
