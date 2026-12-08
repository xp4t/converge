# Converge

**Different journeys. One destination.**

Converge is an interactive platform that identifies optimal meeting points across Kerala’s road network. The initial Kochi demo uses four predefined starting locations to calculate a common meeting point while comparing two implementations of Dijkstra’s algorithm. Users can replay the search process, adjust the starting locations, or select custom origins from anywhere in Kerala.
## Run locally

Use Node.js 22.12 or newer, or Node.js 20.19 or newer in the Node 20 series.

```sh
npm ci
npm run dev
```

Open http://localhost:5173. The bundled graph and atlas support a first run without access to external map services.

```sh
npm test
npm run build
npm run preview
```

Deploy the full `dist/` directory to a static host. Keep the `assets/` and `data/` directories alongside `index.html`. Serve the compressed data files either as ordinary binary downloads or with `Content-Encoding: gzip` and `Content-Type: application/json`.

## Explore the site

- **Search places** finds towns, stations, airports and other mapped landmarks. The search works with names and common aliases in English and Malayalam. Use a result to add a participant or search directly from a participant’s location editor.
- **Show Kerala** fits the entire state. Use **Fit all routes** to return to the current journey and **Reset map** to restore the Kochi demo.
- **Routing** lets you switch between driving, walking, and cycling, with distance or estimated travel time as the edge weight. Drag markers, edit coordinates, or add up to eight origins. Select **Run algorithm** after adjusting the setup.
- **Playback** supports pause, resume, single-step, rewind, speed control, scrubbing, and skipping to the result. Dashed segments show current frontier edges in the Kochi demo and sampled relaxations in large Kerala searches. Solid exploration paths follow recorded settled predecessors. Final routes and search totals use the full active graph.
- **Comparison** shows measured settled states, directed-edge examinations, unique physical segments, queue pushes and pops, peak queue size, and computation time. **Run both algorithms** uses identical inputs in the two searches. Computation timings include trace recording and exclude rendering and playback.
- **Algorithm guide** shows the current pseudocode stage, queue size, cumulative queue operations, and shared candidates as you replay.

## Routing and correctness

OpenStreetMap node IDs establish road connectivity. Segment lengths use Haversine distance. Each travel mode builds its own directed adjacency arrays with one-way tags, pedestrian and bicycle overrides, access tags, and common mapped barriers. Grade-separated roads can connect only through shared traversable OSM nodes. The atlas renders waterways separately from road routing.

The solver considers road nodes that every participant can reach. The sequential algorithm exhausts a binary min-heap for each origin, then scores shared settled nodes. The concurrent algorithm uses one binary min-heap of `(cost, node, origin)` states and keeps separate distance, settled, and predecessor arrays. Distinct meeting nodes can tie at the same optimal value.

| Objective | Candidate score | Concurrent stopping rule |
| --- | --- | --- |
| Fair meeting | Maximum individual cost | The first node settled by all origins minimizes the maximum. |
| Shortest combined journey | Sum of individual costs | A lower bound rules out any improvement to the best shared node. |
| Balanced meeting | Sum of estimated travel times + λ × (latest − earliest), with 0 ≤ λ ≤ 1 | The score is nondecreasing in each input, so the same lower-bound method applies. |

For the last two objectives, a lower-bound calculation uses exact settled costs and replaces each pending cost with the current global queue minimum. If every unfinished candidate’s bound is at least as large as the best complete score, the search can finish. Both searches also handle an exhausted queue and an empty set of common nodes.

## Road data and scope

The first visit uses a bundled Kochi OpenStreetMap extract. A background [Overpass API](https://dev.overpass-api.de/overpass-doc/en/) request updates the processed graph in IndexedDB for subsequent visits. Open **Road network details** to request a fresh graph. The interface identifies snapshots, cached graphs, and live downloads. If an endpoint is unavailable, the local graph remains usable. The optional [CARTO](https://carto.com/attributions) street layer loads on demand.

Kerala coverage uses a separate dated [OpenStreetMap France regional extract](https://download.openstreetmap.fr/extracts/asia/india/). Nearby starts use the detailed tiles around them. Wider searches combine statewide main roads with detailed public roads near the starts. A nearby search with no shared node retries on that wider network. Optimization is over the active graph, so a long-distance result can differ from a graph that includes every local street in the state. The place index and basemap are bundled. The worker streams the statewide road files in small batches and caches the assembled graph for repeated searches. See the [Kerala data notes](public/data/kerala/README.md) for the extent and build commands.

The demo uses public road access points at the four landmarks. Custom starting points snap to the nearest routable node within 850 m. The snap distance is shown when material and excluded from route costs. Travel times use representative speeds and mapped limits. The model omits turn-restriction relations, conditional access schedules, reversible vehicle lanes, ferries, and live traffic.

| Origin | Verified landmark or public access reference |
| --- | --- |
| Kalamassery Town Metro Station | [Metro station](https://www.openstreetmap.org/node/4903755245) and [station approach](https://www.openstreetmap.org/node/9270906530) |
| Infopark Kochi | [Phase 1 campus](https://www.openstreetmap.org/way/731817480) and [Infopark bus stop](https://www.openstreetmap.org/node/5757830293) |
| Hill Palace, Tripunithura | [Hill Palace Complex](https://www.openstreetmap.org/way/216651733) and [Hill Palace bus stop](https://www.openstreetmap.org/node/5377832022) |
| Mattancherry Palace | [Mattancherry Dutch Palace Complex](https://www.openstreetmap.org/way/722671018) |

Road and atlas data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the [Open Data Commons Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The [snapshot notes](public/data/README.md) document the bundled files and extraction.

## Source layout

| Path | Responsibility |
| --- | --- |
| `src/graph/` | Road access, compact graph construction, heap, optimization, Overpass, caching, and worker entry point |
| `src/hooks/` | Worker lifecycle, cancellation, and playback clock |
| `src/ui/` | Leaflet, Canvas overlays, routing controls, comparison, and educational panels |
| `src/App.tsx` | Website shell and experiment state |
| `scripts/prepare-snapshot.py` and `scripts/prepare-kerala.py` | Pack the Kochi and Kerala road, atlas, and place data |

Unit tests cover unequal weights, one-way roads, access overrides, barriers, disconnected networks, equal-cost paths, all three objectives, the default Kochi origins across every travel mode, failed snapshot recovery, sampled playback counters, tile selection, and name search.

[Superdesign website draft](https://p.superdesign.dev/draft/9e7a2110-fc9d-4cf4-8af4-27aaa54f80ee)
