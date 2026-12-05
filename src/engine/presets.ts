import type {
  AspectRatioId,
  BezelStyle,
  FrameConfig,
  GradientConfig,
  GradientPresetId,
  HarmonyMode,
} from '../types/studio'

export interface PresetMeta {
  id: GradientPresetId
  name: string
  tagline: string
  shaderIndex: number
  defaultSpread: number
  defaultSmoothness: number
  defaultGrain: number
}

export const GRADIENT_PRESETS: PresetMeta[] = [
  {
    id: 'orbital-arc',
    name: 'Orbital Arc',
    tagline: 'Sweeping corner anchor & diagonal glow',
    shaderIndex: 0,
    defaultSpread: 1.0,
    defaultSmoothness: 1.0,
    defaultGrain: 0.025,
  },
  {
    id: 'soft-mesh',
    name: 'Soft Mesh',
    tagline: '4-point organic perceptual blend',
    shaderIndex: 1,
    defaultSpread: 1.05,
    defaultSmoothness: 1.0,
    defaultGrain: 0.028,
  },
  {
    id: 'aurora-ribbons',
    name: 'Aurora Ribbons',
    tagline: 'Sculpted luminous waves',
    shaderIndex: 2,
    defaultSpread: 1.0,
    defaultSmoothness: 0.95,
    defaultGrain: 0.03,
  },
  {
    id: 'corner-spotlight',
    name: 'Corner Spotlight',
    tagline: 'Off-axis dramatic illumination',
    shaderIndex: 3,
    defaultSpread: 0.95,
    defaultSmoothness: 1.05,
    defaultGrain: 0.025,
  },
  {
    id: 'editorial-duotone',
    name: 'Editorial Wash',
    tagline: 'Clean curved directional sweep',
    shaderIndex: 4,
    defaultSpread: 1.0,
    defaultSmoothness: 1.1,
    defaultGrain: 0.02,
  },
  {
    id: 'ambient-blur',
    name: 'Ambient Aura',
    tagline: 'Diffused frosted color clouds',
    shaderIndex: 5,
    defaultSpread: 1.15,
    defaultSmoothness: 1.25,
    defaultGrain: 0.035,
  },
  {
    id: 'radial-bloom',
    name: 'Radial Bloom',
    tagline: 'Backlit center glow with dark framing',
    shaderIndex: 6,
    defaultSpread: 1.0,
    defaultSmoothness: 1.0,
    defaultGrain: 0.025,
  },
]

export const HARMONY_MODES: { id: HarmonyMode; label: string; hint: string }[] = [
  { id: 'smart', label: 'Smart', hint: 'Auto-balanced warm/cool counterpoint & dark edge anchor' },
  { id: 'faithful', label: 'Faithful', hint: 'Strictly uses tones present in your media' },
  { id: 'complementary', label: 'Complement', hint: 'Pairs dominant accent with perceptual opposite' },
  { id: 'analogous', label: 'Analogous', hint: 'Tight cohesive hue family for calm elegance' },
  { id: 'high-contrast', label: 'Contrast', hint: 'Deep shadow & bright glow for maximum edge pop' },
]

export const ASPECT_RATIOS: {
  id: AspectRatioId
  label: string
  ratio: number | null // width / height, null = auto from media
}[] = [
  { id: 'auto', label: 'Auto', ratio: null },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
]

export const BEZEL_STYLES: { id: BezelStyle; label: string }[] = [
  { id: 'none', label: 'Clean' },
  { id: 'glass', label: 'Glass' },
  { id: 'macos', label: 'macOS' },
  { id: 'browser', label: 'Browser' },
]

export const DEFAULT_FRAME_CONFIG: FrameConfig = {
  aspectRatio: '4:3',
  padding: 108,
  alignment: 'center',
  radius: 14,
  outerRadius: 20,
  shadow: 0.45,
  ambientGlow: 0.25,
  bezel: 'none',
  tiltX: 0,
  tiltY: 0,
  scale: 1,
}

export const INITIAL_GRADIENT_CONFIG: GradientConfig = {
  preset: 'orbital-arc',
  harmonyMode: 'smart',
  edgeAware: true,
  swatches: [
    { role: 'anchor', label: 'Deep Anchor', hex: '#022737', locked: false },
    { role: 'hero', label: 'Hero Accent', hex: '#00B8FF', locked: false },
    { role: 'secondary', label: 'Mid Tone', hex: '#74D7F5', locked: false },
    { role: 'highlight', label: 'Glow Highlight', hex: '#FCE4CC', locked: false },
  ],
  points: [
    { role: 'anchor', x: 0.93, y: 0.09 },
    { role: 'hero', x: 0.5, y: 0.44 },
    { role: 'secondary', x: 0.24, y: 0.22 },
    { role: 'highlight', x: 0.07, y: 0.91 },
  ],
  angle: 315,
  spread: 1.0,
  smoothness: 1.0,
  vibrance: 0,
  brightness: 0,
  grain: 0.025,
}
