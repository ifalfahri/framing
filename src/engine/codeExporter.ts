import type { GradientConfig } from '../types/studio'
import { adjustHexMood, formatOklchCss } from './oklch'

function getAdjustedColors(config: GradientConfig) {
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
  return {
    x: Math.round((p?.x ?? fx) * 100),
    y: Math.round((p?.y ?? fy) * 100),
  }
}

export function generateCssCode(config: GradientConfig, outerRadius = 0): string {
  const c = getAdjustedColors(config)
  const p0 = getPt(config, 'anchor', 0.93, 0.09)
  const p1 = getPt(config, 'hero', 0.5, 0.44)
  const p2 = getPt(config, 'secondary', 0.24, 0.22)
  const p3 = getPt(config, 'highlight', 0.07, 0.91)

  const spreadPct = Math.round(78 * config.spread)
  const smoothPct = Math.round(68 * config.smoothness)

  const layers: string[] = []

  if (config.preset === 'editorial-duotone') {
    layers.push(
      `linear-gradient(${config.angle}deg var(--in-oklab), ${c.highlight} 0%, ${c.secondary} 36%, ${c.hero} 68%, ${c.anchor} 100%)`
    )
  } else if (config.preset === 'radial-bloom') {
    layers.push(
      `radial-gradient(circle ${smoothPct}% at ${p3.x}% ${p3.y}% var(--in-oklab), ${c.highlight} 0%, transparent 65%)`,
      `radial-gradient(ellipse ${spreadPct}% ${Math.round(spreadPct * 0.9)}% at ${p1.x}% ${p1.y}% var(--in-oklab), ${c.hero} 0%, ${c.secondary} 45%, ${c.anchor} 100%)`
    )
  } else if (config.preset === 'orbital-arc') {
    layers.push(
      `radial-gradient(circle ${Math.round(spreadPct * 0.95)}% at ${p3.x}% ${p3.y}% var(--in-oklab), ${c.highlight} 0%, transparent 68%)`,
      `radial-gradient(ellipse ${Math.round(spreadPct * 1.15)}% ${Math.round(spreadPct * 1.05)}% at ${p0.x}% ${p0.y}% var(--in-oklab), ${c.anchor} 0%, ${c.hero} 48%, ${c.secondary} 72%, ${c.highlight} 100%)`
    )
  } else {
    // Soft Mesh / Aurora / Spotlight / Ambient Aura multi-point layered radial gradients
    layers.push(
      `radial-gradient(circle ${smoothPct}% at ${p0.x}% ${p0.y}% var(--in-oklab), ${c.anchor} 0%, transparent 68%)`,
      `radial-gradient(circle ${spreadPct}% at ${p3.x}% ${p3.y}% var(--in-oklab), ${c.highlight} 0%, transparent 70%)`,
      `radial-gradient(circle ${Math.round(spreadPct * 0.9)}% at ${p2.x}% ${p2.y}% var(--in-oklab), ${c.secondary} 0%, transparent 65%)`,
      `radial-gradient(circle ${Math.round(spreadPct * 1.1)}% at ${p1.x}% ${p1.y}% var(--in-oklab), ${c.hero} 0%, ${c.anchor} 100%)`
    )
  }

  const grainNote =
    config.grain > 0.005
      ? `\n/* Optional subtle film grain overlay */\n.framing-backdrop::after {\n  content: "";\n  position: absolute;\n  inset: 0;\n  pointer-events: none;\n  opacity: ${(config.grain * 2.4).toFixed(2)};\n  background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");\n  mix-blend-mode: overlay;\n}`
      : ''

  return `:root {
  --in-oklab: ;
  --framing-anchor: ${c.anchor};     /* ${formatOklchCss(c.anchor)} */
  --framing-hero: ${c.hero};       /* ${formatOklchCss(c.hero)} */
  --framing-secondary: ${c.secondary}; /* ${formatOklchCss(c.secondary)} */
  --framing-highlight: ${c.highlight}; /* ${formatOklchCss(c.highlight)} */
}

@supports (background: linear-gradient(in oklab, white, black)) {
  :root {
    --in-oklab: in oklab;
  }
}

.framing-backdrop {
  position: relative;${outerRadius > 0 ? `\n  border-radius: ${outerRadius}px;\n  overflow: hidden;` : ''}
  background-color: var(--framing-anchor);
  background-image:
    ${layers.join(',\n    ')};
}${grainNote}`
}

export function generateTailwindCode(config: GradientConfig, outerRadius = 0): string {
  const c = getAdjustedColors(config)
  const p0 = getPt(config, 'anchor', 0.93, 0.09)
  const p3 = getPt(config, 'highlight', 0.07, 0.91)
  const p2 = getPt(config, 'secondary', 0.24, 0.22)
  const radiusClass = outerRadius > 0 ? `rounded-[${outerRadius}px]` : 'rounded-none'

  return `<!-- Tailwind CSS v4 utility wrapper -->
<div
  class="relative overflow-hidden ${radiusClass} p-10 md:p-14"
  style={{
    backgroundColor: '${c.anchor}',
    backgroundImage: [
      'radial-gradient(circle 75% at ${p3.x}% ${p3.y}% in oklab, ${c.highlight} 0%, transparent 68%)',
      'radial-gradient(circle 65% at ${p2.x}% ${p2.y}% in oklab, ${c.secondary} 0%, transparent 62%)',
      'radial-gradient(ellipse 110% 100% at ${p0.x}% ${p0.y}% in oklab, ${c.anchor} 0%, ${c.hero} 48%, ${c.highlight} 100%)',
    ].join(', '),
  }}
>
  <img
    src="/your-image.png"
    alt="Framed preview"
    class="w-full rounded-xl shadow-[0_24px_60px_rgba(0,0,0,0.28)]"
  />
</div>`
}

export function generateSvgCode(
  config: GradientConfig,
  width = 1600,
  height = 1200,
  outerRadius = 0
): string {
  const c = getAdjustedColors(config)
  const p0 = getPt(config, 'anchor', 0.93, 0.09)
  const p1 = getPt(config, 'hero', 0.5, 0.44)
  const p2 = getPt(config, 'secondary', 0.24, 0.22)
  const p3 = getPt(config, 'highlight', 0.07, 0.91)
  const rxAttr = outerRadius > 0 ? ` rx="${outerRadius}" ry="${outerRadius}"` : ''

  const grainFilter =
    config.grain > 0.005
      ? `
    <filter id="grain" x="0%" y="0%" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" stitchTiles="stitch" result="noise" />
      <feColorMatrix type="saturate" values="0" />
      <feComponentTransfer>
        <feFuncA type="linear" slope="${(config.grain * 2.2).toFixed(3)}" />
      </feComponentTransfer>
    </filter>`
      : ''

  const grainRect =
    config.grain > 0.005
      ? `\n  <rect width="${width}" height="${height}"${rxAttr} filter="url(#grain)" style="mix-blend-mode: overlay" />`
      : ''

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <defs>
    <radialGradient id="orbital" cx="${p0.x}%" cy="${p0.y}%" r="${Math.round(115 * config.spread)}%">
      <stop offset="0%" stop-color="${c.anchor}" />
      <stop offset="46%" stop-color="${c.hero}" />
      <stop offset="74%" stop-color="${c.secondary}" />
      <stop offset="100%" stop-color="${c.highlight}" />
    </radialGradient>
    <radialGradient id="glow-hero" cx="${p1.x}%" cy="${p1.y}%" r="${Math.round(68 * config.smoothness)}%">
      <stop offset="0%" stop-color="${c.hero}" stop-opacity="0.72" />
      <stop offset="100%" stop-color="${c.hero}" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="glow-sec" cx="${p2.x}%" cy="${p2.y}%" r="${Math.round(62 * config.smoothness)}%">
      <stop offset="0%" stop-color="${c.secondary}" stop-opacity="0.58" />
      <stop offset="100%" stop-color="${c.secondary}" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="glow-hi" cx="${p3.x}%" cy="${p3.y}%" r="${Math.round(74 * config.spread)}%">
      <stop offset="0%" stop-color="${c.highlight}" stop-opacity="0.92" />
      <stop offset="100%" stop-color="${c.highlight}" stop-opacity="0" />
    </radialGradient>${grainFilter}
  </defs>
  <rect width="${width}" height="${height}"${rxAttr} fill="url(#orbital)" />
  <rect width="${width}" height="${height}"${rxAttr} fill="url(#glow-hero)" />
  <rect width="${width}" height="${height}"${rxAttr} fill="url(#glow-sec)" />
  <rect width="${width}" height="${height}"${rxAttr} fill="url(#glow-hi)" />${grainRect}
</svg>`
}
