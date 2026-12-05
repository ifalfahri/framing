// Exact Björn Ottosson sRGB <-> Linear sRGB <-> Oklab <-> Oklch conversions

export interface RGB {
  r: number // 0..1
  g: number // 0..1
  b: number // 0..1
}

export interface Oklab {
  L: number // 0..1
  a: number // ~ -0.4..0.4
  b: number // ~ -0.4..0.4
}

export interface Oklch {
  L: number // 0..1
  C: number // 0..~0.37
  H: number // degrees 0..360
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

export function wrapHue(h: number): number {
  const m = h % 360
  return m < 0 ? m + 360 : m
}

export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

export function linearToSrgb(c: number): number {
  if (c <= 0) return 0
  if (c >= 1) return 1
  return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055
}

export function hexToRgb(hex: string): RGB {
  const clean = hex.replace('#', '').trim()
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6)
  const n = parseInt(full, 16)
  return {
    r: ((n >> 16) & 255) / 255,
    g: ((n >> 8) & 255) / 255,
    b: (n & 255) / 255,
  }
}

export function rgbToHex({ r, g, b }: RGB): string {
  const toByte = (v: number) =>
    Math.round(clamp01(v) * 255)
      .toString(16)
      .padStart(2, '0')
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`.toUpperCase()
}

export function rgbToOklab({ r, g, b }: RGB): Oklab {
  const lr = srgbToLinear(r)
  const lg = srgbToLinear(g)
  const lb = srgbToLinear(b)

  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)

  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  }
}

export function oklabToLinearRgb({ L, a, b }: Oklab): RGB {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b
  const s_ = L - 0.0894841775 * a - 1.291485548 * b

  const l = l_ * l_ * l_
  const m = m_ * m_ * m_
  const s = s_ * s_ * s_

  return {
    r: +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  }
}

function isInSrgbGamut(rgb: RGB): boolean {
  const eps = 1e-4
  return (
    rgb.r >= -eps &&
    rgb.r <= 1 + eps &&
    rgb.g >= -eps &&
    rgb.g <= 1 + eps &&
    rgb.b >= -eps &&
    rgb.b <= 1 + eps
  )
}

export function oklabToOklch({ L, a, b }: Oklab): Oklch {
  const C = Math.sqrt(a * a + b * b)
  const H = C < 1e-5 ? 0 : wrapHue((Math.atan2(b, a) * 180) / Math.PI)
  return { L, C, H }
}

export function oklchToOklab({ L, C, H }: Oklch): Oklab {
  const rad = (H * Math.PI) / 180
  return {
    L,
    a: C * Math.cos(rad),
    b: C * Math.sin(rad),
  }
}

/**
 * Gamut-maps an OKLCH color cleanly into sRGB by binary-searching chroma
 * while preserving exact perceptual lightness (L) and hue (H).
 */
export function oklchToRgb(color: Oklch): RGB {
  const L = clamp01(color.L)
  const H = wrapHue(color.H)
  const C = Math.max(0, color.C)

  const direct = oklabToLinearRgb(oklchToOklab({ L, C, H }))
  if (isInSrgbGamut(direct)) {
    return {
      r: linearToSrgb(direct.r),
      g: linearToSrgb(direct.g),
      b: linearToSrgb(direct.b),
    }
  }

  let lo = 0
  let hi = C
  let best = oklabToLinearRgb({ L, a: 0, b: 0 })
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) * 0.5
    const candidate = oklabToLinearRgb(oklchToOklab({ L, C: mid, H }))
    if (isInSrgbGamut(candidate)) {
      best = candidate
      lo = mid
    } else {
      hi = mid
    }
  }

  return {
    r: linearToSrgb(best.r),
    g: linearToSrgb(best.g),
    b: linearToSrgb(best.b),
  }
}

export function hexToOklch(hex: string): Oklch {
  return oklabToOklch(rgbToOklab(hexToRgb(hex)))
}

export function oklchToHex(color: Oklch): string {
  return rgbToHex(oklchToRgb(color))
}

export function formatOklchCss(hex: string): string {
  const { L, C, H } = hexToOklch(hex)
  return `oklch(${(L * 100).toFixed(1)}% ${C.toFixed(3)} ${H.toFixed(1)})`
}

export function adjustHexMood(hex: string, vibranceDelta: number, brightnessDelta: number): string {
  const c = hexToOklch(hex)
  const nextL = clamp01(c.L + brightnessDelta)
  const nextC = Math.max(0, c.C * (1 + vibranceDelta))
  return oklchToHex({ L: nextL, C: nextC, H: c.H })
}

export function hueDistance(h1: number, h2: number): number {
  const d = Math.abs(wrapHue(h1) - wrapHue(h2))
  return d > 180 ? 360 - d : d
}
