import type {
  CornerLuminance,
  ExtractedCluster,
  FocalPoint,
  GradientPresetId,
  HarmonyMode,
  ImageAnalysis,
  SwatchColor,
} from '../types/studio'
import {
  clamp01,
  hexToOklch,
  hueDistance,
  oklabToOklch,
  oklchToHex,
  rgbToOklab,
  wrapHue,
} from './oklch'

interface SamplePoint {
  L: number
  a: number
  b: number
  C: number
  weight: number
}

/**
 * Extracts perceptual Oklab clusters + 4-corner edge luminance from an image or video frame.
 */
export function analyzeMediaElement(
  source: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement
): ImageAnalysis {
  const srcW =
    source instanceof HTMLVideoElement
      ? source.videoWidth || 640
      : source instanceof HTMLImageElement
        ? source.naturalWidth || source.width || 640
        : source.width || 640
  const srcH =
    source instanceof HTMLVideoElement
      ? source.videoHeight || 360
      : source instanceof HTMLImageElement
        ? source.naturalHeight || source.height || 360
        : source.height || 360

  const maxDim = 96
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH))
  const w = Math.max(16, Math.round(srcW * scale))
  const h = Math.max(16, Math.round(srcH * scale))

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(source, 0, 0, w, h)
  const { data } = ctx.getImageData(0, 0, w, h)

  const samples: SamplePoint[] = []

  // Edge/corner luminance accumulators
  const cornerSum = { topLeft: 0, topRight: 0, bottomLeft: 0, bottomRight: 0 }
  const cornerCount = { topLeft: 0, topRight: 0, bottomLeft: 0, bottomRight: 0 }
  let totalL = 0
  let totalCount = 0

  const edgeX = Math.max(2, Math.floor(w * 0.22))
  const edgeY = Math.max(2, Math.floor(h * 0.22))

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4
      const alpha = data[idx + 3] / 255
      if (alpha < 0.25) continue

      const lab = rgbToOklab({
        r: data[idx] / 255,
        g: data[idx + 1] / 255,
        b: data[idx + 2] / 255,
      })
      const C = Math.sqrt(lab.a * lab.a + lab.b * lab.b)

      totalL += lab.L
      totalCount++

      // Sample perimeter bands of each corner quadrant
      const nearTop = y < edgeY
      const nearBottom = y >= h - edgeY
      const nearLeft = x < edgeX
      const nearRight = x >= w - edgeX
      const onPerimeter = nearTop || nearBottom || nearLeft || nearRight

      if (onPerimeter) {
        const isLeft = x < w * 0.5
        const isTop = y < h * 0.5
        const key = isTop
          ? isLeft
            ? 'topLeft'
            : 'topRight'
          : isLeft
            ? 'bottomLeft'
            : 'bottomRight'
        cornerSum[key] += lab.L
        cornerCount[key]++
      }

      // Chroma-weighted importance so vibrant accents aren't drowned out by white/dark UI surfaces
      const chromaBoost = 1 + 11 * Math.pow(C, 1.35)
      const midtoneBoost = lab.L > 0.12 && lab.L < 0.92 ? 1.25 : 0.65
      samples.push({
        L: lab.L,
        a: lab.a,
        b: lab.b,
        C,
        weight: chromaBoost * midtoneBoost * alpha,
      })
    }
  }

  const corners = computeCornerSummary(cornerSum, cornerCount, totalL, totalCount)
  const clusters = runWeightedKMeans(samples, 6)

  const maxChroma = clusters.reduce((m, c) => Math.max(m, c.c), 0)
  const isMonochrome = maxChroma < 0.032

  // Dominant chromatic cluster hue
  const vibrant = [...clusters].sort((a, b) => scoreHeroCluster(b) - scoreHeroCluster(a))
  const dominantHue = vibrant[0]?.h ?? 220

  return {
    clusters,
    corners,
    isMonochrome,
    dominantHue,
  }
}

function computeCornerSummary(
  sums: Record<'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight', number>,
  counts: Record<'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight', number>,
  totalL: number,
  totalCount: number
): CornerLuminance {
  const keys = ['topLeft', 'topRight', 'bottomLeft', 'bottomRight'] as const
  const vals = {
    topLeft: counts.topLeft ? sums.topLeft / counts.topLeft : 0.5,
    topRight: counts.topRight ? sums.topRight / counts.topRight : 0.5,
    bottomLeft: counts.bottomLeft ? sums.bottomLeft / counts.bottomLeft : 0.5,
    bottomRight: counts.bottomRight ? sums.bottomRight / counts.bottomRight : 0.5,
  }

  let brightestCorner: (typeof keys)[number] = 'topRight'
  let darkestCorner: (typeof keys)[number] = 'bottomLeft'

  for (const k of keys) {
    if (vals[k] > vals[brightestCorner]) brightestCorner = k
    if (vals[k] < vals[darkestCorner]) darkestCorner = k
  }

  const mean = totalCount > 0 ? totalL / totalCount : 0.5
  return {
    ...vals,
    mean,
    brightestCorner,
    darkestCorner,
    isDarkMedia: mean < 0.36,
  }
}

function scoreHeroCluster(c: ExtractedCluster): number {
  // Strongly favor vivid chromatic clusters with solid visual presence
  const chromaTerm = Math.pow(Math.min(c.c, 0.28), 1.45) * 18
  const presenceTerm = Math.pow(c.weight, 0.55)
  const sweetSpotL = 1 - Math.abs(c.l - 0.62) * 0.9
  return chromaTerm * presenceTerm * Math.max(0.35, sweetSpotL)
}

function runWeightedKMeans(samples: SamplePoint[], k: number): ExtractedCluster[] {
  if (samples.length === 0) {
    return [{ hex: '#00B4FF', l: 0.72, c: 0.16, h: 225, weight: 1 }]
  }

  // Deterministic k-means++ initialization (no Math.random flicker across re-runs!)
  const centroids: { L: number; a: number; b: number }[] = []
  let bestFirst = samples[0]
  for (let i = 1; i < samples.length; i++) {
    if (samples[i].weight > bestFirst.weight) bestFirst = samples[i]
  }
  centroids.push({ L: bestFirst.L, a: bestFirst.a, b: bestFirst.b })

  while (centroids.length < k) {
    let bestCandidate = samples[0]
    let bestScore = -1
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i]
      let minDist = Infinity
      for (const c of centroids) {
        const dL = s.L - c.L
        const da = (s.a - c.a) * 1.6
        const db = (s.b - c.b) * 1.6
        const d = dL * dL + da * da + db * db
        if (d < minDist) minDist = d
      }
      const score = minDist * s.weight
      if (score > bestScore) {
        bestScore = score
        bestCandidate = s
      }
    }
    centroids.push({ L: bestCandidate.L, a: bestCandidate.a, b: bestCandidate.b })
  }

  const assignments = new Int32Array(samples.length)
  for (let iter = 0; iter < 10; iter++) {
    const sumL = new Float64Array(k)
    const sumA = new Float64Array(k)
    const sumB = new Float64Array(k)
    const sumW = new Float64Array(k)

    for (let i = 0; i < samples.length; i++) {
      const s = samples[i]
      let bestIdx = 0
      let bestDist = Infinity
      for (let j = 0; j < k; j++) {
        const c = centroids[j]
        const dL = s.L - c.L
        const da = (s.a - c.a) * 1.5
        const db = (s.b - c.b) * 1.5
        const d = dL * dL + da * da + db * db
        if (d < bestDist) {
          bestDist = d
          bestIdx = j
        }
      }
      assignments[i] = bestIdx
      sumL[bestIdx] += s.L * s.weight
      sumA[bestIdx] += s.a * s.weight
      sumB[bestIdx] += s.b * s.weight
      sumW[bestIdx] += s.weight
    }

    for (let j = 0; j < k; j++) {
      if (sumW[j] > 1e-6) {
        centroids[j] = {
          L: sumL[j] / sumW[j],
          a: sumA[j] / sumW[j],
          b: sumB[j] / sumW[j],
        }
      }
    }
  }

  // Gather raw pixel counts per cluster for clean presence weighting
  const counts = new Float64Array(k)
  for (let i = 0; i < samples.length; i++) {
    counts[assignments[i]]++
  }
  const total = samples.length

  const results: ExtractedCluster[] = []
  for (let j = 0; j < k; j++) {
    if (counts[j] === 0) continue
    const lch = oklabToOklch(centroids[j])
    results.push({
      hex: oklchToHex(lch),
      l: lch.L,
      c: lch.C,
      h: lch.H,
      weight: counts[j] / total,
    })
  }

  return results.sort((a, b) => b.weight - a.weight)
}

/**
 * Synthesizes 4 harmonized gradient roles (Deep Anchor, Hero Accent, Mid Glow, Luminous Highlight)
 * designed specifically to make uploaded media pop visually.
 */
export function synthesizeHarmonizedPalette(
  analysis: ImageAnalysis,
  mode: HarmonyMode,
  existingSwatches?: SwatchColor[]
): SwatchColor[] {
  const { clusters, isMonochrome, corners } = analysis

  const byHero = [...clusters].sort((a, b) => scoreHeroCluster(b) - scoreHeroCluster(a))
  const primary = byHero[0] ?? { hex: '#00B4FF', l: 0.72, c: 0.16, h: 225, weight: 1 }

  // Find a distinct secondary chromatic cluster if one exists
  const distinctSecondary = byHero.find(
    (cl) => cl !== primary && cl.c > 0.045 && hueDistance(cl.h, primary.h) > 22
  )
  // Find natural warm/light cluster in the image if present
  const lightestCluster = [...clusters].sort((a, b) => b.l - a.l)[0]
  const darkestCluster = [...clusters].sort((a, b) => a.l - b.l)[0]

  const baseH = isMonochrome ? 235 : primary.h
  const baseC = isMonochrome ? 0.025 : Math.max(0.11, Math.min(0.22, primary.c * 1.15))

  let anchorHex: string
  let heroHex: string
  let secondaryHex: string
  let highlightHex: string

  if (mode === 'faithful') {
    // Strictly rooted in the actual image colors, polished just enough to avoid muddiness
    const darkL = clamp01(Math.min(darkestCluster?.l ?? 0.2, 0.28))
    const darkH = darkestCluster && darkestCluster.c > 0.03 ? darkestCluster.h : baseH
    const darkC = darkestCluster && darkestCluster.c > 0.03 ? Math.min(darkestCluster.c, 0.08) : Math.min(baseC * 0.45, 0.07)

    anchorHex = oklchToHex({ L: Math.max(0.14, darkL), C: darkC, H: darkH })
    heroHex = oklchToHex({
      L: clamp01(Math.max(0.52, Math.min(0.76, primary.l))),
      C: isMonochrome ? 0.02 : Math.max(0.08, Math.min(0.22, primary.c * 1.05)),
      H: baseH,
    })

    const sec = distinctSecondary ?? clusters[1] ?? primary
    secondaryHex = oklchToHex({
      L: clamp01(Math.max(0.62, Math.min(0.84, sec.l + 0.06))),
      C: isMonochrome ? 0.02 : Math.min(0.18, Math.max(0.05, sec.c)),
      H: sec.c > 0.03 ? sec.h : wrapHue(baseH - 12),
    })

    const hiL = clamp01(Math.max(0.86, lightestCluster?.l ?? 0.92))
    const hiC = lightestCluster && lightestCluster.c > 0.02 ? Math.min(lightestCluster.c, 0.06) : 0.02
    const hiH = lightestCluster && lightestCluster.c > 0.02 ? lightestCluster.h : wrapHue(baseH + 150)
    highlightHex = oklchToHex({ L: hiL, C: hiC, H: hiH })
  } else if (mode === 'complementary') {
    const compH = wrapHue(baseH + 175)
    anchorHex = oklchToHex({ L: 0.21, C: Math.min(baseC * 0.55, 0.085), H: wrapHue(baseH + 8) })
    heroHex = oklchToHex({ L: 0.69, C: Math.min(baseC * 1.15, 0.22), H: baseH })
    secondaryHex = oklchToHex({ L: 0.78, C: Math.min(baseC * 0.85, 0.16), H: wrapHue(baseH - 18) })
    highlightHex = oklchToHex({ L: 0.91, C: isMonochrome ? 0.03 : 0.095, H: compH })
  } else if (mode === 'analogous') {
    anchorHex = oklchToHex({ L: 0.2, C: Math.min(baseC * 0.5, 0.075), H: wrapHue(baseH + 22) })
    heroHex = oklchToHex({ L: 0.68, C: Math.min(baseC * 1.05, 0.2), H: baseH })
    secondaryHex = oklchToHex({ L: 0.79, C: Math.min(baseC * 0.78, 0.14), H: wrapHue(baseH - 22) })
    highlightHex = oklchToHex({ L: 0.93, C: isMonochrome ? 0.015 : 0.045, H: wrapHue(baseH - 36) })
  } else if (mode === 'high-contrast') {
    const isCool = baseH >= 155 && baseH <= 305
    const warmCounterH = isCool ? 66 : wrapHue(baseH + 165)
    anchorHex = oklchToHex({ L: 0.14, C: Math.min(baseC * 0.5, 0.065), H: wrapHue(baseH + 4) })
    heroHex = oklchToHex({ L: 0.68, C: Math.min(baseC * 1.3, 0.24), H: baseH })
    secondaryHex = oklchToHex({ L: 0.76, C: Math.min(baseC * 1.0, 0.19), H: wrapHue(baseH - 14) })
    highlightHex = oklchToHex({ L: 0.95, C: isMonochrome ? 0.025 : 0.072, H: warmCounterH })
  } else {
    // 'smart' — Art-directed perceptual harmony (tuned to produce reference-grade framing)
    // Cool hero hues (cyan/blue/teal/indigo) pair with creamy warm apricot/sand highlight
    // Warm hero hues (orange/coral/amber/red) pair with sunlit ivory or cool sky mist highlight
    const isCool = baseH >= 145 && baseH <= 300
    const isDark = corners.isDarkMedia

    const anchorL = isDark ? 0.24 : 0.19
    const anchorC = isMonochrome ? 0.018 : Math.min(baseC * 0.48, 0.078)
    const anchorH = wrapHue(baseH + (isCool ? 4 : -10))

    const heroL = isDark ? 0.66 : 0.71
    const heroC = isMonochrome ? 0.032 : Math.max(0.14, Math.min(0.215, baseC * 1.08))

    // Secondary bridges hero toward highlight smoothly without gray dip
    const secH = distinctSecondary
      ? distinctSecondary.h
      : wrapHue(baseH + (isCool ? -16 : 22))
    const secL = isDark ? 0.74 : 0.8
    const secC = isMonochrome ? 0.022 : Math.min(heroC * 0.78, 0.15)

    // Warm creamy counterpoint for cool images (just like Lumie's cyan + warm peach cream!),
    // or crisp sunlit cream / cool porcelain for warm images.
    let hiH: number
    let hiC: number
    let hiL: number
    if (isMonochrome) {
      hiH = 72
      hiC = 0.028
      hiL = 0.93
    } else if (isCool) {
      // Creamy apricot/peach glow that complements cyan/blue without clashing
      hiH = wrapHue(68 + (baseH - 220) * 0.15)
      hiC = 0.058
      hiL = 0.925
    } else {
      // Warm images get a luminous pale blush/cream or soft sky mist counterpoint
      hiH = baseH < 95 ? wrapHue(baseH + 30) : wrapHue(baseH + 170)
      hiC = 0.048
      hiL = 0.935
    }

    anchorHex = oklchToHex({ L: anchorL, C: anchorC, H: anchorH })
    heroHex = oklchToHex({ L: heroL, C: heroC, H: baseH })
    secondaryHex = oklchToHex({ L: secL, C: secC, H: secH })
    highlightHex = oklchToHex({ L: hiL, C: hiC, H: hiH })
  }

  const generated: SwatchColor[] = [
    { role: 'anchor', label: 'Deep Anchor', hex: anchorHex, locked: false },
    { role: 'hero', label: 'Hero Accent', hex: heroHex, locked: false },
    { role: 'secondary', label: 'Mid Tone', hex: secondaryHex, locked: false },
    { role: 'highlight', label: 'Glow Highlight', hex: highlightHex, locked: false },
  ]

  if (!existingSwatches) return generated

  return generated.map((item) => {
    const prev = existingSwatches.find((s) => s.role === item.role)
    if (prev && prev.locked) {
      return { ...prev }
    }
    return item
  })
}

const CORNER_COORDS: Record<
  'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight',
  { x: number; y: number }
> = {
  topLeft: { x: 0.07, y: 0.09 },
  topRight: { x: 0.93, y: 0.09 },
  bottomLeft: { x: 0.07, y: 0.91 },
  bottomRight: { x: 0.93, y: 0.91 },
}

const OPPOSITE_CORNER: Record<
  'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight',
  'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight'
> = {
  topLeft: 'bottomRight',
  topRight: 'bottomLeft',
  bottomLeft: 'topRight',
  bottomRight: 'topLeft',
}

/**
 * Computes optimal focal point positions for a given preset, optionally orienting
 * the Deep Anchor behind the image's brightest corner for crisp figure-ground contrast.
 */
export function computePresetFocalPoints(
  preset: GradientPresetId,
  corners?: CornerLuminance,
  edgeAware = true
): { points: FocalPoint[]; angle: number } {
  // Determine which corner gets the deep anchor
  // Bright edge of media -> dark anchor behind it! Dark media -> light highlight behind darkest corner!
  let anchorCorner: 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight' = 'topRight'
  if (edgeAware && corners) {
    anchorCorner = corners.isDarkMedia
      ? OPPOSITE_CORNER[corners.darkestCorner]
      : corners.brightestCorner
  }

  const highlightCorner = OPPOSITE_CORNER[anchorCorner]
  const anchorPt = CORNER_COORDS[anchorCorner]
  const highlightPt = CORNER_COORDS[highlightCorner]

  // Adjacent corners for secondary / hero sweep
  const isRight = anchorCorner === 'topRight' || anchorCorner === 'bottomRight'
  const isTop = anchorCorner === 'topLeft' || anchorCorner === 'topRight'

  // Angle pointing from highlight -> anchor
  const dx = anchorPt.x - highlightPt.x
  const dy = anchorPt.y - highlightPt.y
  const angle = Math.round(wrapHue((Math.atan2(dy, dx) * 180) / Math.PI))

  switch (preset) {
    case 'orbital-arc':
      return {
        angle,
        points: [
          { role: 'anchor', x: anchorPt.x, y: anchorPt.y },
          { role: 'hero', x: isRight ? 0.5 : 0.5, y: isTop ? 0.44 : 0.56 },
          { role: 'secondary', x: isRight ? 0.24 : 0.76, y: isTop ? 0.22 : 0.78 },
          { role: 'highlight', x: highlightPt.x, y: highlightPt.y },
        ],
      }

    case 'soft-mesh':
      return {
        angle,
        points: [
          { role: 'anchor', x: anchorPt.x, y: anchorPt.y },
          { role: 'hero', x: isRight ? 0.25 : 0.75, y: isTop ? 0.18 : 0.82 },
          { role: 'secondary', x: isRight ? 0.82 : 0.18, y: isTop ? 0.84 : 0.16 },
          { role: 'highlight', x: highlightPt.x, y: highlightPt.y },
        ],
      }

    case 'aurora-ribbons':
      return {
        angle,
        points: [
          { role: 'anchor', x: anchorPt.x, y: anchorPt.y },
          { role: 'hero', x: 0.48, y: 0.48 },
          { role: 'secondary', x: isRight ? 0.74 : 0.26, y: isTop ? 0.72 : 0.28 },
          { role: 'highlight', x: highlightPt.x, y: highlightPt.y },
        ],
      }

    case 'corner-spotlight':
      return {
        angle,
        points: [
          { role: 'anchor', x: anchorPt.x, y: anchorPt.y },
          { role: 'hero', x: isRight ? 0.62 : 0.38, y: isTop ? 0.38 : 0.62 },
          { role: 'secondary', x: isRight ? 0.34 : 0.66, y: isTop ? 0.66 : 0.34 },
          { role: 'highlight', x: highlightPt.x, y: highlightPt.y },
        ],
      }

    case 'editorial-duotone':
      return {
        angle,
        points: [
          { role: 'anchor', x: anchorPt.x, y: anchorPt.y },
          { role: 'hero', x: 0.52, y: 0.5 },
          { role: 'secondary', x: isRight ? 0.38 : 0.62, y: 0.5 },
          { role: 'highlight', x: highlightPt.x, y: highlightPt.y },
        ],
      }

    case 'ambient-blur':
      return {
        angle,
        points: [
          { role: 'anchor', x: anchorPt.x, y: anchorPt.y },
          { role: 'hero', x: 0.5, y: 0.5 },
          { role: 'secondary', x: isRight ? 0.2 : 0.8, y: isTop ? 0.3 : 0.7 },
          { role: 'highlight', x: highlightPt.x, y: highlightPt.y },
        ],
      }

    case 'radial-bloom':
      return {
        angle,
        points: [
          { role: 'anchor', x: anchorPt.x, y: anchorPt.y },
          { role: 'hero', x: 0.5, y: 0.5 },
          { role: 'secondary', x: isRight ? 0.66 : 0.34, y: isTop ? 0.68 : 0.32 },
          { role: 'highlight', x: highlightPt.x, y: highlightPt.y },
        ],
      }
  }
}

/**
 * Computes a simple readability / contrast verdict between the image corners and the gradient.
 */
export function computeHarmonyScore(
  corners: CornerLuminance,
  swatches: SwatchColor[]
): { label: string; detail: string } {
  const anchorL = hexToOklch(swatches[0]?.hex ?? '#062030').L
  const highlightL = hexToOklch(swatches[3]?.hex ?? '#FDE6D2').L
  const dynamicRange = highlightL - anchorL

  if (dynamicRange >= 0.62) {
    return {
      label: 'Crisp edge contrast',
      detail: `Anchored dark corner behind ${corners.brightestCorner.replace(/([A-Z])/g, ' $1').toLowerCase()}`,
    }
  }
  if (dynamicRange >= 0.4) {
    return {
      label: 'Soft tonal balance',
      detail: 'Smooth mid-contrast backdrop',
    }
  }
  return {
    label: 'Low-contrast wash',
    detail: 'Try High-Contrast mode for sharper edges',
  }
}
