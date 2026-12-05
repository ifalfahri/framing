import type { GradientConfig } from '../../src/types/studio'
import {
  adjustHexMood,
  clamp01,
  hexToRgb,
  linearToSrgb,
  oklabToLinearRgb,
  rgbToOklab,
} from '../../src/engine/oklch'

interface KeyStop {
  pos: number
  hex: string
  alpha?: number
}

function mixOklabPerceptual(hexA: string, hexB: string, t: number): { r: number; g: number; b: number } {
  const k = clamp01(t)
  const a = rgbToOklab(hexToRgb(hexA))
  const b = rgbToOklab(hexToRgb(hexB))

  const L = a.L + (b.L - a.L) * k
  let oa = a.a + (b.a - a.a) * k
  let ob = a.b + (b.b - a.b) * k

  const ca = Math.hypot(a.a, a.b)
  const cb = Math.hypot(b.a, b.b)
  const targetC = ca + (cb - ca) * k
  const curC = Math.hypot(oa, ob)
  if (curC > 0.004 && targetC > curC) {
    const boost = curC + (targetC - curC) * (0.32 * Math.sin(k * Math.PI))
    const factor = boost / curC
    oa *= factor
    ob *= factor
  }

  const lin = oklabToLinearRgb({ L, a: oa, b: ob })
  return {
    r: linearToSrgb(lin.r),
    g: linearToSrgb(lin.g),
    b: linearToSrgb(lin.b),
  }
}

/**
 * Samples intermediate Oklab stops between key stops so Figma's native sRGB gradient
 * engine renders perceptual, non-muddy transitions while staying 100% natively editable.
 */
function buildPerceptualStops(keys: KeyStop[], subdivisions = 2): ColorStop[] {
  const out: ColorStop[] = []
  for (let i = 0; i < keys.length - 1; i++) {
    const k0 = keys[i]
    const k1 = keys[i + 1]
    const a0 = k0.alpha ?? 1
    const a1 = k1.alpha ?? 1
    const steps = i === keys.length - 2 ? subdivisions : subdivisions
    for (let s = 0; s < steps; s++) {
      const f = s / steps
      const rgb = mixOklabPerceptual(k0.hex, k1.hex, f)
      out.push({
        position: clamp01(k0.pos + (k1.pos - k0.pos) * f),
        color: { r: rgb.r, g: rgb.g, b: rgb.b, a: a0 + (a1 - a0) * f },
      })
    }
  }
  const last = keys[keys.length - 1]
  const lastRgb = hexToRgb(last.hex)
  out.push({
    position: clamp01(last.pos),
    color: { r: lastRgb.r, g: lastRgb.g, b: lastRgb.b, a: last.alpha ?? 1 },
  })
  return out
}

/**
 * Exact Figma GRADIENT_RADIAL transform matrix placing center at normalized (cx, cy)
 * with normalized radii (rx, ry).
 */
function radialTransform(cx: number, cy: number, rx: number, ry: number): Transform {
  const sx = 0.5 / Math.max(0.05, rx)
  const sy = 0.5 / Math.max(0.05, ry)
  return [
    [sx, 0, 0.5 - cx * sx],
    [0, sy, 0.5 - cy * sy],
  ]
}

/**
 * Exact Figma GRADIENT_LINEAR transform matrix for an angle in degrees (CSS-like).
 */
function linearTransform(angleDeg: number): Transform {
  const rad = (angleDeg * Math.PI) / 180
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  return [
    [c, s, 0.5 - 0.5 * c - 0.5 * s],
    [-s, c, 0.5 + 0.5 * s - 0.5 * c],
  ]
}

function getAdjustedPalette(config: GradientConfig) {
  const get = (role: string, fallback: string) => {
    const raw = config.swatches.find((s) => s.role === role)?.hex ?? fallback
    return config.vibrance === 0 && config.brightness === 0
      ? raw
      : adjustHexMood(raw, config.vibrance, config.brightness)
  }
  return {
    anchor: get('anchor', '#022737'),
    hero: get('hero', '#00B8FF'),
    secondary: get('secondary', '#74D7F5'),
    highlight: get('highlight', '#FCE4CC'),
  }
}

function getPt(config: GradientConfig, role: string, fx: number, fy: number) {
  const p = config.points.find((pt) => pt.role === role)
  return { x: p?.x ?? fx, y: p?.y ?? fy }
}

/**
 * Generates native Figma Paint[] (stacked SOLID + GRADIENT_RADIAL / GRADIENT_LINEAR)
 * matching the active preset and focal points, editable directly in Figma's Fill panel.
 */
export function buildNativeFigmaPaints(
  config: GradientConfig,
  width: number,
  height: number,
  grainImageHash?: string
): Paint[] {
  const c = getAdjustedPalette(config)
  const p0 = getPt(config, 'anchor', 0.93, 0.09)
  const p1 = getPt(config, 'hero', 0.5, 0.44)
  const p2 = getPt(config, 'secondary', 0.24, 0.22)
  const p3 = getPt(config, 'highlight', 0.07, 0.91)

  const aspect = Math.max(0.4, Math.min(2.5, width / Math.max(1, height)))
  const spread = config.spread
  const smooth = config.smoothness

  const paints: Paint[] = []

  if (config.preset === 'editorial-duotone') {
    paints.push({
      type: 'GRADIENT_LINEAR',
      gradientTransform: linearTransform(config.angle),
      gradientStops: buildPerceptualStops(
        [
          { pos: 0, hex: c.highlight },
          { pos: 0.36, hex: c.secondary },
          { pos: 0.68, hex: c.hero },
          { pos: 1, hex: c.anchor },
        ],
        2
      ),
    })
  } else if (config.preset === 'orbital-arc') {
    // Base solid + sweeping orbital arc from anchor -> hero -> secondary -> highlight
    const rx = 1.18 * spread
    const ry = rx * aspect * 0.92
    paints.push({
      type: 'SOLID',
      color: hexToRgb(c.highlight),
    })
    paints.push({
      type: 'GRADIENT_RADIAL',
      gradientTransform: radialTransform(p0.x, p0.y, rx, ry),
      gradientStops: buildPerceptualStops(
        [
          { pos: 0, hex: c.anchor, alpha: 1 },
          { pos: 0.44, hex: c.hero, alpha: 1 },
          { pos: 0.72, hex: c.secondary, alpha: 0.94 },
          { pos: 1, hex: c.highlight, alpha: 0 },
        ],
        2
      ),
    })
    // Hero diagonal crest glow
    paints.push({
      type: 'GRADIENT_RADIAL',
      gradientTransform: radialTransform(p1.x, p1.y, 0.64 * smooth, 0.64 * smooth * aspect),
      gradientStops: buildPerceptualStops(
        [
          { pos: 0, hex: c.hero, alpha: 0.48 },
          { pos: 1, hex: c.hero, alpha: 0 },
        ],
        1
      ),
    })
    // Opposite corner warm highlight bloom
    paints.push({
      type: 'GRADIENT_RADIAL',
      gradientTransform: radialTransform(p3.x, p3.y, 0.72 * spread, 0.72 * spread * aspect),
      gradientStops: buildPerceptualStops(
        [
          { pos: 0, hex: c.highlight, alpha: 0.92 },
          { pos: 0.55, hex: c.highlight, alpha: 0.42 },
          { pos: 1, hex: c.highlight, alpha: 0 },
        ],
        1
      ),
    })
  } else if (config.preset === 'radial-bloom') {
    paints.push({
      type: 'SOLID',
      color: hexToRgb(c.anchor),
    })
    paints.push({
      type: 'GRADIENT_RADIAL',
      gradientTransform: radialTransform(p1.x, p1.y, 0.85 * spread, 0.85 * spread * aspect),
      gradientStops: buildPerceptualStops(
        [
          { pos: 0, hex: c.hero, alpha: 1 },
          { pos: 0.52, hex: c.secondary, alpha: 0.65 },
          { pos: 1, hex: c.anchor, alpha: 0 },
        ],
        2
      ),
    })
    paints.push({
      type: 'GRADIENT_RADIAL',
      gradientTransform: radialTransform(p3.x, p3.y, 0.62 * smooth, 0.62 * smooth * aspect),
      gradientStops: buildPerceptualStops(
        [
          { pos: 0, hex: c.highlight, alpha: 0.85 },
          { pos: 1, hex: c.highlight, alpha: 0 },
        ],
        1
      ),
    })
  } else if (config.preset === 'corner-spotlight') {
    paints.push({
      type: 'SOLID',
      color: hexToRgb(c.anchor),
    })
    paints.push({
      type: 'GRADIENT_RADIAL',
      gradientTransform: radialTransform(p3.x, p3.y, 1.12 * spread, 1.12 * spread * aspect),
      gradientStops: buildPerceptualStops(
        [
          { pos: 0, hex: c.highlight, alpha: 1 },
          { pos: 0.34, hex: c.secondary, alpha: 0.92 },
          { pos: 0.68, hex: c.hero, alpha: 0.72 },
          { pos: 1, hex: c.anchor, alpha: 0 },
        ],
        2
      ),
    })
    paints.push({
      type: 'GRADIENT_RADIAL',
      gradientTransform: radialTransform(p1.x, p1.y, 0.56 * smooth, 0.56 * smooth * aspect),
      gradientStops: buildPerceptualStops(
        [
          { pos: 0, hex: c.hero, alpha: 0.45 },
          { pos: 1, hex: c.hero, alpha: 0 },
        ],
        1
      ),
    })
  } else {
    // Soft Mesh, Aurora Ribbons, Ambient Aura: 4-point stacked radial mesh in native Figma fills
    const rMain = (config.preset === 'ambient-blur' ? 0.92 : 0.78) * spread
    const rSec = 0.72 * smooth
    paints.push({
      type: 'SOLID',
      color: hexToRgb(c.anchor),
    })
    paints.push({
      type: 'GRADIENT_RADIAL',
      gradientTransform: radialTransform(p1.x, p1.y, rMain, rMain * aspect),
      gradientStops: buildPerceptualStops(
        [
          { pos: 0, hex: c.hero, alpha: 0.96 },
          { pos: 0.6, hex: c.hero, alpha: 0.48 },
          { pos: 1, hex: c.hero, alpha: 0 },
        ],
        2
      ),
    })
    paints.push({
      type: 'GRADIENT_RADIAL',
      gradientTransform: radialTransform(p2.x, p2.y, rSec, rSec * aspect),
      gradientStops: buildPerceptualStops(
        [
          { pos: 0, hex: c.secondary, alpha: 0.88 },
          { pos: 0.58, hex: c.secondary, alpha: 0.38 },
          { pos: 1, hex: c.secondary, alpha: 0 },
        ],
        2
      ),
    })
    paints.push({
      type: 'GRADIENT_RADIAL',
      gradientTransform: radialTransform(p3.x, p3.y, rMain * 0.95, rMain * 0.95 * aspect),
      gradientStops: buildPerceptualStops(
        [
          { pos: 0, hex: c.highlight, alpha: 0.96 },
          { pos: 0.52, hex: c.highlight, alpha: 0.5 },
          { pos: 1, hex: c.highlight, alpha: 0 },
        ],
        2
      ),
    })
    paints.push({
      type: 'GRADIENT_RADIAL',
      gradientTransform: radialTransform(p0.x, p0.y, rSec * 0.85, rSec * 0.85 * aspect),
      gradientStops: buildPerceptualStops(
        [
          { pos: 0, hex: c.anchor, alpha: 0.9 },
          { pos: 0.55, hex: c.anchor, alpha: 0.35 },
          { pos: 1, hex: c.anchor, alpha: 0 },
        ],
        1
      ),
    })
  }

  // Optional toggleable tiled film-grain fill layer on top
  if (grainImageHash && config.grain > 0.005) {
    paints.push({
      type: 'IMAGE',
      imageHash: grainImageHash,
      scaleMode: 'TILE',
      scalingFactor: 0.5,
      blendMode: 'OVERLAY',
      opacity: Math.min(0.45, config.grain * 2.6),
    })
  }

  return paints
}

export interface MeshBlobSpec {
  name: string
  hex: string
  cx: number
  cy: number
  diameter: number
  blurRadius: number
  opacity: number
}

/**
 * Generates editable vector ellipse specs for Figma's Layer-Blur Mesh mode.
 */
export function buildMeshBlobSpecs(
  config: GradientConfig,
  width: number,
  height: number
): { baseHex: string; blobs: MeshBlobSpec[] } {
  const c = getAdjustedPalette(config)
  const p0 = getPt(config, 'anchor', 0.93, 0.09)
  const p1 = getPt(config, 'hero', 0.5, 0.44)
  const p2 = getPt(config, 'secondary', 0.24, 0.22)
  const p3 = getPt(config, 'highlight', 0.07, 0.91)

  const diag = Math.hypot(width, height)
  const blurBase = Math.round(diag * 0.16 * config.smoothness)
  const sizeBase = diag * 0.62 * config.spread

  return {
    baseHex: c.hero,
    blobs: [
      {
        name: 'Mid Tone',
        hex: c.secondary,
        cx: p2.x * width,
        cy: p2.y * height,
        diameter: sizeBase * 0.95,
        blurRadius: blurBase,
        opacity: 0.9,
      },
      {
        name: 'Hero Accent',
        hex: c.hero,
        cx: p1.x * width,
        cy: p1.y * height,
        diameter: sizeBase * 1.05,
        blurRadius: blurBase,
        opacity: 0.95,
      },
      {
        name: 'Glow Highlight',
        hex: c.highlight,
        cx: p3.x * width,
        cy: p3.y * height,
        diameter: sizeBase * 1.0,
        blurRadius: Math.round(blurBase * 1.05),
        opacity: 0.96,
      },
      {
        name: 'Deep Anchor',
        hex: c.anchor,
        cx: p0.x * width,
        cy: p0.y * height,
        diameter: sizeBase * 0.92,
        blurRadius: Math.round(blurBase * 0.95),
        opacity: 0.96,
      },
    ],
  }
}
