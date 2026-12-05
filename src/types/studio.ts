export type HarmonyMode =
  | 'smart'
  | 'faithful'
  | 'complementary'
  | 'analogous'
  | 'high-contrast'

export type GradientPresetId =
  | 'orbital-arc'
  | 'soft-mesh'
  | 'aurora-ribbons'
  | 'corner-spotlight'
  | 'editorial-duotone'
  | 'ambient-blur'
  | 'radial-bloom'

export type ColorRole = 'anchor' | 'hero' | 'secondary' | 'highlight'

export interface SwatchColor {
  role: ColorRole
  label: string
  hex: string
  locked: boolean
}

export interface FocalPoint {
  role: ColorRole
  x: number // 0..1
  y: number // 0..1 (0 = top, 1 = bottom)
}

export interface CornerLuminance {
  topLeft: number
  topRight: number
  bottomLeft: number
  bottomRight: number
  mean: number
  brightestCorner: 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight'
  darkestCorner: 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight'
  isDarkMedia: boolean
}

export interface ExtractedCluster {
  hex: string
  l: number
  c: number
  h: number
  weight: number
}

export interface ImageAnalysis {
  clusters: ExtractedCluster[]
  corners: CornerLuminance
  isMonochrome: boolean
  dominantHue: number
}

export type AspectRatioId = 'auto' | '16:9' | '4:3' | '1:1' | '4:5' | '9:16'

export type BezelStyle = 'none' | 'glass' | 'macos' | 'browser'

export type FrameAlignment =
  | 'top-left'
  | 'top'
  | 'top-right'
  | 'left'
  | 'center'
  | 'right'
  | 'bottom-left'
  | 'bottom'
  | 'bottom-right'

export interface GradientConfig {
  preset: GradientPresetId
  harmonyMode: HarmonyMode
  edgeAware: boolean
  swatches: SwatchColor[]
  points: FocalPoint[]
  angle: number // degrees 0..360
  spread: number // 0.3..1.8
  smoothness: number // 0.2..1.6
  vibrance: number // -0.4..0.5
  brightness: number // -0.25..0.25
  grain: number // 0..0.14
}

export interface FrameConfig {
  aspectRatio: AspectRatioId
  padding: number // 0..180 px (normalized to 1600w stage)
  alignment: FrameAlignment
  radius: number // 0..40 px (inner media corner radius)
  outerRadius: number // 0..96 px (outer gradient frame corner radius)
  shadow: number // 0..1
  ambientGlow: number // 0..1
  bezel: BezelStyle
  tiltX: number // -18..18 deg
  tiltY: number // -18..18 deg
  scale: number // 0.65..1.15
}

export interface MediaSource {
  id: string
  name: string
  kind: 'image' | 'video'
  url: string
  width: number
  height: number
  isSample?: boolean
  duration?: number
}

export interface SavedPreset {
  id: string
  name: string
  createdAt: number
  gradient: Omit<GradientConfig, 'swatches'> & {
    keepColors: boolean
    swatches?: SwatchColor[]
  }
  frame: FrameConfig
}
