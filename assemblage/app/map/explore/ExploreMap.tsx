'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import DeckGL from '@deck.gl/react'
import { ArcLayer, GeoJsonLayer, ScatterplotLayer } from '@deck.gl/layers'
import type { GeoJsonLayerProps } from '@deck.gl/layers'
import { MapView } from '@deck.gl/core'
import type { PickingInfo } from '@deck.gl/core'
import { CircleHelp, LoaderCircle, RotateCw } from 'lucide-react'
import InferredChip from '../InferredChip'
import ConflictChip from '../ConflictChip'
import { useTheme } from '../../components/theme'
import { MAP_PALETTES, type MapPalette } from './mapPalette'
import { Button } from '@/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover'
import {
  EMPTY_GEO_FILTER,
  instituteKey,
  type GeoFilter,
  type RegionFlow,
  type Selection,
  type WorldFeature,
  type WorldGeoJson,
} from '../types'
import type { CountryCentroids } from '../regionData'
import {
  flowMatchesSelection,
  plotPositionKey,
  resolveCollectionPosition,
} from './exploreData'
import {
  customIso3SetForFilter,
  type CustomRegionId,
} from './customRegions'
import { hasInstituteGeography } from './outreachFilter'
import {
  forEachInLists,
  listsForGeoFilter,
  type FlowIndex,
} from './flowIndex'

function MapLegendHelp() {
  return (
    <Popover>
      <PopoverTrigger
        className="map-legend-help"
        aria-label="What the map colors mean"
      >
        <CircleHelp size={13} aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        sideOffset={10}
        className="map-legend-popover ring-0"
      >
        <PopoverHeader>
          <PopoverTitle>Map legend</PopoverTitle>
          <PopoverDescription>
            How sample locations and sequencing institutes are shown on the map.
          </PopoverDescription>
        </PopoverHeader>
        <ul className="map-legend-help-list">
          <li>
            <span className="legend-dot amber" aria-hidden="true" />
            <div>
              <strong>Collected (site)</strong>
              <p>
                Exact collection site when the biosample has latitude and longitude.
                A sample with no known sequencing place uses this same mark and has
                no flow line.
              </p>
            </div>
          </li>
          <li>
            <span className="legend-dot green" aria-hidden="true" />
            <div>
              <strong>Collected (country)</strong>
              <p>
                Approximate country location used when precise coordinates are
                missing. The point is placed at the country&apos;s geographic
                center—not the true field site—so many assemblies from the same
                country stack here.
              </p>
            </div>
          </li>
          <li>
            <span className="legend-dot blue" aria-hidden="true" />
            <div>
              <strong>Submitted</strong>
              <p>Institute that submitted the genome assembly for sequencing.</p>
            </div>
          </li>
          <li>
            <span className="legend-line" aria-hidden="true" />
            <div>
              <strong>Flow</strong>
              <p>Link from where the sample was collected to where it was sequenced.</p>
            </div>
          </li>
        </ul>
      </PopoverContent>
    </Popover>
  )
}

export type ExploreLayers = {
  collection: boolean
  submitter: boolean
  flow: boolean
}

const MAP_VIEW = new MapView({ repeat: true })

const INITIAL_VIEW_STATE = {
  longitude: 10,
  latitude: 15,
  zoom: 1.15,
  minZoom: 0.5,
  maxZoom: 8,
  pitch: 0,
  bearing: 0,
}


const NO_DEPTH = { depthCompare: 'always', depthWriteEnabled: false } as const
const BASEMAP_DEPTH = { depthCompare: 'always', depthWriteEnabled: false } as const
/** Point-cluster selection: keep context faintly visible. */
const PREVIEW_DIM_ALPHA = 10
/** Dwell before region-card hover isolates map marks (polygon highlight stays immediate). */
const HOVER_ISOLATE_MS = 250

function withAlpha(
  color: [number, number, number, number],
  alpha: number,
): [number, number, number, number] {
  return [color[0], color[1], color[2], alpha]
}

type CollectionMark = RegionFlow & { used_centroid: boolean }

function collectionFill(P: MapPalette, row: CollectionMark): [number, number, number, number] {
  return row.used_centroid ? P.GREEN : P.AMBER
}

function collectionLine(P: MapPalette, row: CollectionMark): [number, number, number, number] {
  return row.used_centroid ? P.CENTROID_LINE : P.COLLECTION_LINE
}

function collectionHotFill(P: MapPalette, row: CollectionMark): [number, number, number, number] {
  return row.used_centroid ? P.GREEN_HOT : P.AMBER_HOT
}

function collectionHotStroke(P: MapPalette, row: CollectionMark): [number, number, number, number] {
  return row.used_centroid ? P.CENTROID_HOT_STROKE : P.COLLECTION_HOT_STROKE
}

function canDrawInstitute(row: RegionFlow & { has_institute_coordinates: boolean }): boolean {
  return row.has_institute_coordinates && hasInstituteGeography(row)
}

function arcSourceDefault(P: MapPalette, usedCentroid: boolean): [number, number, number, number] {
  return usedCentroid ? P.ARC_SOURCE_CENTROID : P.ARC_SOURCE_DEFAULT
}

function arcSourceHot(P: MapPalette, usedCentroid: boolean): [number, number, number, number] {
  return usedCentroid ? P.GREEN_HOT : P.AMBER_HOT
}

type PlottedFlow = RegionFlow & {
  plot_lon: number
  plot_lat: number
  used_centroid: boolean
}

function flowRowKey(row: RegionFlow): string {
  return `${row.assembly_accession}|${row.species_taxid}`
}

type ExploreMapProps = {
  filteredFlows: RegionFlow[]
  centroids: CountryCentroids | null
  world: WorldGeoJson | null
  error: string | null
  layers: ExploreLayers
  geoFilter: GeoFilter
  hoverPreview?: GeoFilter | null
  /** iso3 membership for custom regions (latin-america, etc.). */
  customIso3Sets?: Map<CustomRegionId, Set<string>> | null
  /** Precomputed outreach index for O(1) hover isolation. */
  flowIndex?: FlowIndex | null
  selection: Selection
  totalCount: number | null
  onSelect: (selection: Selection) => void
  onRetry: () => void
}

function selectionFromFlow(row: RegionFlow, preferInstitute: boolean): Selection {
  if (preferInstitute) {
    const key = instituteKey(row)
    if (key) return { type: 'institute', key }
  }
  if (row.species_taxid) return { type: 'species', taxid: row.species_taxid }
  return null
}

function isPlottedFlow(obj: unknown): obj is PlottedFlow {
  return Boolean(obj && typeof obj === 'object' && 'species_scientific_name' in obj && 'plot_lon' in obj)
}

function flowIdentity(row: RegionFlow): string {
  return `${row.species_taxid}::${instituteKey(row) ?? ''}`
}

function lineageParts(row: RegionFlow): string[] {
  return [
    row.kingdom_name,
    row.phylum_name,
    row.class_name,
    row.order_name,
    row.family_name,
    row.genus_name,
  ].filter((part): part is string => Boolean(part))
}

function FlowTooltip({
  row,
  pointer,
}: {
  row: PlottedFlow
  pointer: { x: number; y: number }
}) {
  const lineage = lineageParts(row)
  return (
    <div
      className="flow-tooltip"
      style={{ left: pointer.x + 14, top: pointer.y + 14 }}
      role="tooltip"
    >
      <span className="tooltip-kicker">
        {row.used_centroid ? 'Country-level flow' : 'Species flow'}
      </span>
      {(row.collection_label_conflict || row.institute_inferred) && (
        <div className="tooltip-chips">
          <InferredChip row={row} />
          <ConflictChip row={row} />
        </div>
      )}
      <h4>
        <i>{row.species_scientific_name}</i>
      </h4>
      <div className="tooltip-route">
        <span>
          <span className={`card-dot ${row.used_centroid ? 'green' : 'amber'}`} />
          {row.collection_country || 'Unknown origin'}
        </span>
        <span className="spark-arrow">→</span>
        <span>
          <span className="card-dot blue" />
          {row.institute_name || 'Submitter unresolved'}
          {row.institute_country ? ` (${row.institute_country})` : ''}
        </span>
      </div>
      {lineage.length > 0 && (
        <p className="tooltip-lineage">
          {lineage.map((part, index) => (
            <span key={`${part}-${index}`}>
              {part}
              {index < lineage.length - 1 ? <span className="tooltip-sep"> / </span> : null}
            </span>
          ))}
        </p>
      )}
    </div>
  )
}

export default function ExploreMap({
  filteredFlows,
  centroids,
  world,
  error,
  layers,
  geoFilter,
  hoverPreview = null,
  customIso3Sets = null,
  flowIndex = null,
  selection,
  totalCount,
  onSelect,
  onRetry,
}: ExploreMapProps) {
  const [hoveredRow, setHoveredRow] = useState<PlottedFlow | null>(null)
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null)
  /** Debounced region-hover filter for map marks; null until dwell or on leave. */
  const [isolateHover, setIsolateHover] = useState<GeoFilter | null>(null)

  const plotted = useMemo(() => {
    const rows: PlottedFlow[] = []
    for (const row of filteredFlows) {
      const pos = resolveCollectionPosition(row, centroids)
      if (!pos) continue
      rows.push({
        ...row,
        plot_lon: pos[0],
        plot_lat: pos[1],
        used_centroid:
          row.collection_lat == null || row.collection_lon == null,
      })
    }
    return rows
  }, [filteredFlows, centroids])

  const pointGroups = useMemo(() => {
    const groups = new Map<string, PlottedFlow[]>()
    for (const row of plotted) {
      const key = plotPositionKey(row.plot_lon, row.plot_lat)
      const prev = groups.get(key)
      if (prev) prev.push(row)
      else groups.set(key, [row])
    }
    return groups
  }, [plotted])

  const withInstitute = useMemo(
    () => plotted.filter((row) => canDrawInstitute(row)),
    [plotted],
  )

  const selectedFlows = useMemo(() => {
    if (!selection) return [] as PlottedFlow[]
    return plotted.filter((row) => flowMatchesSelection(row, selection, centroids))
  }, [plotted, selection, centroids])

  const selectedWithInstitute = useMemo(
    () => selectedFlows.filter((row) => canDrawInstitute(row)),
    [selectedFlows],
  )

  const hasCommittedRegion = Boolean(
    geoFilter.continent || geoFilter.country || geoFilter.customId,
  )
  const activeGeo = hasCommittedRegion
    ? geoFilter
    : (hoverPreview ?? EMPTY_GEO_FILTER)

  const activeCustomIso3Set = useMemo(
    () => customIso3SetForFilter(activeGeo.customId, customIso3Sets),
    [activeGeo.customId, customIso3Sets],
  )

  const highlightFeatures = useMemo(() => {
    if (!world) return null
    const { continent, country, countryIso3, customId } = activeGeo
    if (customId) {
      if (!activeCustomIso3Set || activeCustomIso3Set.size === 0) return null
      const features = world.features.filter((f) =>
        activeCustomIso3Set.has(f.properties.ISO_A3),
      )
      if (!features.length) return null
      return { type: 'FeatureCollection' as const, features }
    }
    if (country) {
      if (!countryIso3) return null
      const features = world.features.filter((f) => f.properties.ISO_A3 === countryIso3)
      if (!features.length) return null
      return { type: 'FeatureCollection' as const, features }
    }
    if (!continent) return null
    const features = world.features.filter((f) => f.properties.CONTINENT === continent)
    if (!features.length) return null
    return { type: 'FeatureCollection' as const, features }
  }, [world, activeGeo, activeCustomIso3Set])

  const hasSelection = Boolean(selection)
  /** Species/institute: drop non-matches from base layers (true hide). */
  const isolateSelection =
    selection?.type === 'species' || selection?.type === 'institute'

  const canHoverIsolate =
    Boolean(
      hoverPreview &&
        (hoverPreview.continent || hoverPreview.country || hoverPreview.customId),
    ) &&
    !hasCommittedRegion &&
    !hasSelection

  // Polygon highlight follows hoverPreview immediately; mark isolation waits for dwell.
  useEffect(() => {
    if (!canHoverIsolate || !hoverPreview) {
      setIsolateHover(null)
      return
    }
    setIsolateHover(null)
    const timer = window.setTimeout(() => {
      setIsolateHover(hoverPreview)
    }, HOVER_ISOLATE_MS)
    return () => window.clearTimeout(timer)
  }, [canHoverIsolate, hoverPreview])

  const isolateHoverActive = Boolean(
    isolateHover &&
      (isolateHover.continent || isolateHover.country || isolateHover.customId) &&
      !hasCommittedRegion &&
      !hasSelection,
  )

  const hoverIsolatedPlotted = useMemo(() => {
    if (!isolateHoverActive || !isolateHover || !flowIndex) return null
    const lists = listsForGeoFilter(flowIndex, isolateHover)
    if (!lists) return null
    const keys = new Set<string>()
    forEachInLists(lists, (row) => keys.add(flowRowKey(row)))
    return plotted.filter((row) => keys.has(flowRowKey(row)))
  }, [isolateHoverActive, isolateHover, flowIndex, plotted])

  const hoverIsolatedWithInstitute = useMemo(() => {
    if (!hoverIsolatedPlotted) return null
    return hoverIsolatedPlotted.filter((row) => canDrawInstitute(row))
  }, [hoverIsolatedPlotted])

  /** Point-cluster selection still dims others; species/institute/hover isolate instead. */
  const dimOthers = selection?.type === 'point'

  const basePlotted = isolateSelection
    ? selectedFlows
    : (hoverIsolatedPlotted ?? plotted)
  const baseWithInstitute = isolateSelection
    ? selectedWithInstitute
    : (hoverIsolatedWithInstitute ?? withInstitute)

  const flowIsFocused = (row: RegionFlow): boolean => {
    if (selection?.type === 'point') {
      return flowMatchesSelection(row, selection, centroids)
    }
    return true
  }

  const focusDimAlpha = PREVIEW_DIM_ALPHA

  /** Suppress flow tooltips while a region card is hovered (immediate, not debounced). */
  const regionHoverActive = canHoverIsolate

  const hoveredIsSelected = Boolean(
    hasSelection && hoveredRow && flowMatchesSelection(hoveredRow, selection, centroids),
  )
  const showHover = Boolean(hoveredRow && !hoveredIsSelected && !regionHoverActive)

  const selectCollectionPoint = useCallback(
    (row: PlottedFlow) => {
      const key = plotPositionKey(row.plot_lon, row.plot_lat)
      const group = pointGroups.get(key)
      if (group && group.length > 1) {
        onSelect({ type: 'point', lat: row.plot_lat, lon: row.plot_lon })
        return
      }
      onSelect(selectionFromFlow(row, false))
    },
    [pointGroups, onSelect],
  )

  const onHover = useCallback((info: PickingInfo) => {
    const obj = info.object
    if (isPlottedFlow(obj)) {
      setPointer({ x: info.x, y: info.y })
      setHoveredRow((prev) => {
        if (prev && flowIdentity(prev) === flowIdentity(obj)) return prev
        return obj
      })
      return
    }
    setHoveredRow((prev) => (prev == null ? prev : null))
    setPointer((prev) => (prev == null ? prev : null))
  }, [])

  const [theme] = useTheme()
  const P = MAP_PALETTES[theme]

  const deckLayers = useMemo(() => {
    const built = []

    if (world) {
      built.push(
        new GeoJsonLayer({
          id: `world-outline-${theme}`,
          data: world as unknown as GeoJsonLayerProps['data'],
          stroked: true,
          filled: true,
          pickable: false,
          getFillColor: P.LAND_FILL,
          getLineColor: P.LAND_LINE,
          lineWidthMinPixels: 1,
          parameters: BASEMAP_DEPTH,
        }),
      )
    }

    if (highlightFeatures) {
      const highlightKey =
        activeGeo.customId ??
        activeGeo.countryIso3 ??
        activeGeo.continent ??
        'none'
      built.push(
        new GeoJsonLayer({
          id: `highlight-area-${highlightKey}-${theme}`,
          data: highlightFeatures as unknown as GeoJsonLayerProps['data'],
          stroked: true,
          filled: true,
          pickable: false,
          getFillColor: P.HIGHLIGHT_FILL,
          getLineColor: P.HIGHLIGHT_LINE,
          lineWidthMinPixels: 1.5,
          parameters: BASEMAP_DEPTH,
        }),
      )
    }

    if (layers.flow) {
      built.push(
        new ArcLayer<PlottedFlow>({
          id: `explore-flow-arcs-${theme}`,
          data: baseWithInstitute,
          pickable: true,
          getSourcePosition: (d) => [d.plot_lon, d.plot_lat],
          getTargetPosition: (d) => [d.institute_lon as number, d.institute_lat as number],
          getSourceColor: (d) => {
            const source = arcSourceDefault(P, d.used_centroid)
            return dimOthers && !flowIsFocused(d)
              ? withAlpha(source, focusDimAlpha)
              : source
          },
          getTargetColor: (d) =>
            dimOthers && !flowIsFocused(d)
              ? withAlpha(P.ARC_TARGET_DEFAULT, focusDimAlpha)
              : P.ARC_TARGET_DEFAULT,
          getWidth: 1.2,
          widthMinPixels: 1,
          greatCircle: true,
          parameters: NO_DEPTH,
          updateTriggers: {
            getSourceColor: [
              dimOthers,
              focusDimAlpha,
              selection,
              'used_centroid',
            ],
            getTargetColor: [dimOthers, focusDimAlpha, selection],
          },
          onClick: (info: PickingInfo<PlottedFlow>) => {
            if (info.object) onSelect(selectionFromFlow(info.object, false))
          },
        }),
      )
    }

    if (layers.collection) {
      built.push(
        new ScatterplotLayer<PlottedFlow>({
          id: `explore-collection-points-${theme}`,
          data: basePlotted,
          pickable: true,
          radiusUnits: 'pixels',
          radiusMinPixels: 2,
          radiusMaxPixels: 6,
          getPosition: (d) => [d.plot_lon, d.plot_lat],
          getRadius: (d) => (d.used_centroid ? 4 : 3),
          getFillColor: (d) => {
            const fill = collectionFill(P, d)
            return dimOthers && !flowIsFocused(d)
              ? withAlpha(fill, focusDimAlpha)
              : fill
          },
          getLineColor: (d) => {
            const line = collectionLine(P, d)
            return dimOthers && !flowIsFocused(d)
              ? withAlpha(line, focusDimAlpha)
              : line
          },
          lineWidthMinPixels: 1,
          stroked: true,
          parameters: NO_DEPTH,
          updateTriggers: {
            getFillColor: [
              dimOthers,
              focusDimAlpha,
              selection,
              'used_centroid',
            ],
            getLineColor: [
              dimOthers,
              focusDimAlpha,
              selection,
              'used_centroid',
            ],
          },
          onClick: (info: PickingInfo<PlottedFlow>) => {
            if (info.object) selectCollectionPoint(info.object)
          },
        }),
      )
    }

    if (layers.submitter) {
      built.push(
        new ScatterplotLayer<PlottedFlow>({
          id: `explore-institute-points-${theme}`,
          data: baseWithInstitute,
          pickable: true,
          radiusUnits: 'pixels',
          radiusMinPixels: 2,
          radiusMaxPixels: 6,
          getPosition: (d) => [d.institute_lon as number, d.institute_lat as number],
          getRadius: 3,
          getFillColor: (d) =>
            dimOthers && !flowIsFocused(d)
              ? withAlpha(P.BLUE, focusDimAlpha)
              : P.BLUE,
          getLineColor: (d) =>
            dimOthers && !flowIsFocused(d)
              ? withAlpha(P.INSTITUTE_LINE, focusDimAlpha)
              : P.INSTITUTE_LINE,
          lineWidthMinPixels: 1,
          stroked: true,
          parameters: NO_DEPTH,
          updateTriggers: {
            getFillColor: [dimOthers, focusDimAlpha, selection],
            getLineColor: [dimOthers, focusDimAlpha, selection],
          },
          onClick: (info: PickingInfo<PlottedFlow>) => {
            if (info.object) onSelect(selectionFromFlow(info.object, true))
          },
        }),
      )
    }

    if (hasSelection && selectedWithInstitute.length && layers.flow) {
      built.push(
        new ArcLayer<PlottedFlow>({
          id: `explore-selected-arcs-${theme}`,
          data: selectedWithInstitute,
          pickable: true,
          getSourcePosition: (d) => [d.plot_lon, d.plot_lat],
          getTargetPosition: (d) => [d.institute_lon as number, d.institute_lat as number],
          getSourceColor: (d) => arcSourceHot(P, d.used_centroid),
          getTargetColor: P.BLUE_HOT,
          getWidth: 2.4,
          widthMinPixels: 2,
          greatCircle: true,
          parameters: NO_DEPTH,
          updateTriggers: {
            getSourceColor: ['used_centroid'],
          },
          onClick: (info: PickingInfo<PlottedFlow>) => {
            if (info.object) onSelect(selectionFromFlow(info.object, false))
          },
        }),
      )
    }

    if (hasSelection && selectedFlows.length && layers.collection) {
      built.push(
        new ScatterplotLayer<PlottedFlow>({
          id: `explore-selected-collection-${theme}`,
          data: selectedFlows,
          pickable: true,
          radiusUnits: 'pixels',
          radiusMinPixels: 4,
          radiusMaxPixels: 10,
          getPosition: (d) => [d.plot_lon, d.plot_lat],
          getRadius: 5,
          getFillColor: (d) => collectionHotFill(P, d),
          getLineColor: (d) => collectionHotStroke(P, d),
          lineWidthMinPixels: 1.5,
          stroked: true,
          parameters: NO_DEPTH,
          updateTriggers: {
            getFillColor: ['used_centroid'],
            getLineColor: ['used_centroid'],
          },
          onClick: (info: PickingInfo<PlottedFlow>) => {
            if (info.object) selectCollectionPoint(info.object)
          },
        }),
      )
    }

    if (hasSelection && selectedWithInstitute.length && layers.submitter) {
      built.push(
        new ScatterplotLayer<PlottedFlow>({
          id: `explore-selected-institutes-${theme}`,
          data: selectedWithInstitute,
          pickable: true,
          radiusUnits: 'pixels',
          radiusMinPixels: 4,
          radiusMaxPixels: 10,
          getPosition: (d) => [d.institute_lon as number, d.institute_lat as number],
          getRadius: 5,
          getFillColor: P.BLUE_HOT,
          getLineColor: P.INSTITUTE_HOT_STROKE,
          lineWidthMinPixels: 1.5,
          stroked: true,
          parameters: NO_DEPTH,
          onClick: (info: PickingInfo<PlottedFlow>) => {
            if (info.object) onSelect(selectionFromFlow(info.object, true))
          },
        }),
      )
    }

    if (showHover && hoveredRow) {
      if (canDrawInstitute(hoveredRow) && layers.flow) {
        built.push(
          new ArcLayer<PlottedFlow>({
            id: `explore-hover-arc-${theme}`,
            data: [hoveredRow],
            pickable: false,
            getSourcePosition: (d) => [d.plot_lon, d.plot_lat],
            getTargetPosition: (d) => [d.institute_lon as number, d.institute_lat as number],
            getSourceColor: (d) => arcSourceHot(P, d.used_centroid),
            getTargetColor: P.BLUE_HOT,
            getWidth: 2.4,
            widthMinPixels: 2,
            greatCircle: true,
            parameters: NO_DEPTH,
            updateTriggers: {
              getSourceColor: ['used_centroid'],
            },
          }),
        )
      }
      if (layers.collection) {
        built.push(
          new ScatterplotLayer<PlottedFlow>({
            id: `explore-hover-collection-${theme}`,
            data: [hoveredRow],
            pickable: false,
            radiusUnits: 'pixels',
            radiusMinPixels: 4,
            radiusMaxPixels: 10,
            getPosition: (d) => [d.plot_lon, d.plot_lat],
            getRadius: 5,
            getFillColor: (d) => collectionHotFill(P, d),
            getLineColor: (d) => collectionHotStroke(P, d),
            lineWidthMinPixels: 1.5,
            stroked: true,
            parameters: NO_DEPTH,
            updateTriggers: {
              getFillColor: ['used_centroid'],
              getLineColor: ['used_centroid'],
            },
          }),
        )
      }
      if (canDrawInstitute(hoveredRow) && layers.submitter) {
        built.push(
          new ScatterplotLayer<PlottedFlow>({
            id: `explore-hover-institute-${theme}`,
            data: [hoveredRow],
            pickable: false,
            radiusUnits: 'pixels',
            radiusMinPixels: 4,
            radiusMaxPixels: 10,
            getPosition: (d) => [d.institute_lon as number, d.institute_lat as number],
            getRadius: 5,
            getFillColor: P.BLUE_HOT,
            getLineColor: P.INSTITUTE_HOT_STROKE,
            lineWidthMinPixels: 1.5,
            stroked: true,
            parameters: NO_DEPTH,
          }),
        )
      }
    }

    return built
  }, [
    theme,
    P,
    world,
    highlightFeatures,
    activeGeo,
    basePlotted,
    baseWithInstitute,
    layers,
    hasSelection,
    dimOthers,
    focusDimAlpha,
    selection,
    selectedFlows,
    selectedWithInstitute,
    showHover,
    hoveredRow,
    onSelect,
    selectCollectionPoint,
    centroids,
  ])

  const getTooltip = (info: PickingInfo<WorldFeature>) => {
    const obj = info.object
    if (!obj || !('properties' in obj) || !obj.properties?.NAME) return null
    return {
      text: obj.properties.NAME,
      style: {
        backgroundColor: 'var(--surface-1)',
        color: 'var(--paper)',
        fontSize: '11px',
        fontFamily: 'Arial, sans-serif',
        padding: '6px 8px',
        border: '1px solid var(--line)',
      },
    }
  }

  const mapNote = hasSelection
    ? `Showing ${selectedFlows.length.toLocaleString()} related record${selectedFlows.length === 1 ? '' : 's'} · Esc or click empty map to clear`
    : `${plotted.length.toLocaleString()} species · precise + country centroids`

  const onDeckClick = useCallback(
    (info: PickingInfo) => {
      if (!info.object && hasSelection) onSelect(null)
    },
    [hasSelection, onSelect],
  )

  return (
    <div className="map-canvas atlas-grid">
      <DeckGL
        views={MAP_VIEW}
        initialViewState={INITIAL_VIEW_STATE}
        controller={true}
        layers={deckLayers}
        getTooltip={getTooltip}
        onHover={onHover}
        onClick={onDeckClick}
        style={{ position: 'absolute', inset: '0', background: 'var(--map-bg)' }}
      />
      {hoveredRow && pointer && <FlowTooltip row={hoveredRow} pointer={pointer} />}
      {totalCount == null && !error && (
        <div className="map-loading-overlay" role="status" aria-live="polite">
          <LoaderCircle size={22} className="map-loading-spinner" aria-hidden="true" />
          <p>Loading region flows…</p>
        </div>
      )}
      {error && (
        <div className="map-error-overlay" role="alert">
          <p>{error}</p>
          <Button variant="outline" size="sm" onClick={onRetry} className="map-error-retry">
            <RotateCw size={13} aria-hidden="true" /> Retry
          </Button>
        </div>
      )}
      <div className="map-legend">
        <div>
          <span className="legend-dot amber" /> Collected (site)
        </div>
        <div>
          <span className="legend-dot green" /> Collected (country)
        </div>
        <div>
          <span className="legend-dot blue" /> Submitted
        </div>
        <div>
          <span className="legend-line" /> Flow
        </div>
        <MapLegendHelp />
      </div>
      <div className="map-note">{mapNote}</div>
    </div>
  )
}
