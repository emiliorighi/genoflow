import type { Theme } from '../../components/theme'

export type Rgba = [number, number, number, number]

export type MapPalette = {
  AMBER: Rgba
  AMBER_HOT: Rgba
  BLUE: Rgba
  BLUE_HOT: Rgba
  GREEN: Rgba
  GREEN_HOT: Rgba
  ARC_SOURCE_DEFAULT: Rgba
  ARC_SOURCE_CENTROID: Rgba
  ARC_TARGET_DEFAULT: Rgba
  LAND_FILL: Rgba
  LAND_LINE: Rgba
  HIGHLIGHT_FILL: Rgba
  HIGHLIGHT_LINE: Rgba
  COLLECTION_LINE: Rgba
  CENTROID_LINE: Rgba
  INSTITUTE_LINE: Rgba
  COLLECTION_HOT_STROKE: Rgba
  CENTROID_HOT_STROKE: Rgba
  INSTITUTE_HOT_STROKE: Rgba
}

/** Dark basemap: marks glow lighter than their base colour. */
const DARK: MapPalette = {
  AMBER: [216, 154, 104, 210],
  AMBER_HOT: [242, 192, 150, 255],
  BLUE: [124, 165, 194, 210],
  BLUE_HOT: [181, 212, 228, 255],
  GREEN: [127, 171, 142, 210],
  GREEN_HOT: [168, 204, 178, 255],
  ARC_SOURCE_DEFAULT: [216, 154, 104, 90],
  ARC_SOURCE_CENTROID: [127, 171, 142, 90],
  ARC_TARGET_DEFAULT: [124, 165, 194, 90],
  LAND_FILL: [20, 31, 36, 255],
  LAND_LINE: [41, 58, 65, 255],
  HIGHLIGHT_FILL: [216, 154, 104, 70],
  HIGHLIGHT_LINE: [242, 192, 150, 220],
  COLLECTION_LINE: [242, 192, 150, 255],
  CENTROID_LINE: [168, 204, 178, 255],
  INSTITUTE_LINE: [181, 212, 228, 255],
  COLLECTION_HOT_STROKE: [255, 230, 200, 255],
  CENTROID_HOT_STROKE: [210, 235, 215, 255],
  INSTITUTE_HOT_STROKE: [220, 240, 250, 255],
}

/** Light basemap: the dark theme's own marks (amber, steel blue, sage) on white land, ringed with deeper outlines so they stay legible; "hot" goes deeper, not lighter. */
const LIGHT: MapPalette = {
  AMBER: [216, 154, 104, 235],
  AMBER_HOT: [178, 100, 44, 255],
  BLUE: [124, 165, 194, 235],
  BLUE_HOT: [52, 108, 150, 255],
  GREEN: [127, 171, 142, 235],
  GREEN_HOT: [58, 120, 82, 255],
  ARC_SOURCE_DEFAULT: [216, 154, 104, 100],
  ARC_SOURCE_CENTROID: [127, 171, 142, 100],
  ARC_TARGET_DEFAULT: [124, 165, 194, 100],
  LAND_FILL: [255, 255, 255, 255],
  LAND_LINE: [190, 192, 186, 255],
  HIGHLIGHT_FILL: [216, 154, 104, 70],
  HIGHLIGHT_LINE: [178, 100, 44, 230],
  COLLECTION_LINE: [150, 86, 38, 255],
  CENTROID_LINE: [64, 112, 82, 255],
  INSTITUTE_LINE: [56, 104, 140, 255],
  COLLECTION_HOT_STROKE: [100, 54, 20, 255],
  CENTROID_HOT_STROKE: [36, 76, 52, 255],
  INSTITUTE_HOT_STROKE: [30, 70, 100, 255],
}

export const MAP_PALETTES: Record<Theme, MapPalette> = { dark: DARK, light: LIGHT }
