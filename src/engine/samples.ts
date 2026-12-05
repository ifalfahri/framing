import type { MediaSource } from '../types/studio'

function createCanvasDataUrl(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): string {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  draw(ctx, w, h)
  return c.toDataURL('image/png')
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
  ctx.closePath()
}

function buildDarkDashboardSample(): string {
  return createCanvasDataUrl(1280, 820, (ctx, w, h) => {
    // Rich dark developer UI with emerald/indigo accents
    ctx.fillStyle = '#0C0F14'
    ctx.fillRect(0, 0, w, h)

    // Left sidebar
    ctx.fillStyle = '#11151D'
    ctx.fillRect(0, 0, 236, h)
    ctx.fillStyle = 'rgba(255,255,255,0.06)'
    ctx.fillRect(236, 0, 1, h)

    // Brand mark
    ctx.fillStyle = '#34D399'
    roundRectPath(ctx, 28, 28, 26, 26, 7)
    ctx.fill()
    ctx.fillStyle = '#F3F4F6'
    ctx.font = '600 18px Inter, system-ui, sans-serif'
    ctx.fillText('PulseDB', 64, 47)

    // Sidebar items
    const nav = ['Overview', 'Query Latency', 'Edge Nodes', 'Deployments', 'Logs', 'API Keys']
    nav.forEach((label, i) => {
      const y = 96 + i * 44
      if (i === 1) {
        ctx.fillStyle = 'rgba(52, 211, 153, 0.12)'
        roundRectPath(ctx, 18, y - 22, 200, 34, 8)
        ctx.fill()
        ctx.fillStyle = '#34D399'
      } else {
        ctx.fillStyle = '#8B95A5'
      }
      ctx.font = '500 14px Inter, system-ui, sans-serif'
      ctx.fillText(label, 36, y)
    })

    // Header
    ctx.fillStyle = '#F8FAFC'
    ctx.font = '600 26px Inter, system-ui, sans-serif'
    ctx.fillText('Global Query Telemetry', 280, 62)
    ctx.fillStyle = '#7C8798'
    ctx.font = '400 14px Inter, system-ui, sans-serif'
    ctx.fillText('Real-time p99 execution across 18 edge regions', 280, 88)

    // Status pill
    ctx.fillStyle = 'rgba(52, 211, 153, 0.14)'
    roundRectPath(ctx, w - 180, 40, 140, 32, 999)
    ctx.fill()
    ctx.fillStyle = '#34D399'
    ctx.beginPath()
    ctx.arc(w - 160, 56, 4.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.font = '500 13px Inter, system-ui, sans-serif'
    ctx.fillText('99.98% healthy', w - 146, 61)

    // KPI Cards
    const kpis = [
      { label: 'p99 Latency', value: '11.4 ms', delta: '-18.2%', color: '#34D399' },
      { label: 'Throughput', value: '148.2k /s', delta: '+9.4%', color: '#38BDF8' },
      { label: 'Cache Hit Rate', value: '96.7%', delta: '+2.1%', color: '#A78BFA' },
    ]
    kpis.forEach((k, i) => {
      const cx = 280 + i * 324
      const cy = 122
      ctx.fillStyle = '#141923'
      roundRectPath(ctx, cx, cy, 304, 126, 14)
      ctx.fill()
      ctx.strokeStyle = 'rgba(255,255,255,0.07)'
      ctx.lineWidth = 1
      ctx.stroke()

      ctx.fillStyle = '#8B95A5'
      ctx.font = '500 13px Inter, system-ui, sans-serif'
      ctx.fillText(k.label, cx + 22, cy + 34)
      ctx.fillStyle = '#F8FAFC'
      ctx.font = '600 32px Inter, system-ui, sans-serif'
      ctx.fillText(k.value, cx + 22, cy + 82)
      ctx.fillStyle = k.color
      ctx.font = '500 13px Inter, system-ui, sans-serif'
      ctx.fillText(k.delta + ' vs last week', cx + 22, cy + 108)
    })

    // Main chart panel
    const chartX = 280
    const chartY = 276
    const chartW = 952
    const chartH = 500
    ctx.fillStyle = '#141923'
    roundRectPath(ctx, chartX, chartY, chartW, chartH, 16)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255,255,255,0.07)'
    ctx.stroke()

    // Gridlines
    ctx.strokeStyle = 'rgba(255,255,255,0.05)'
    for (let i = 1; i <= 5; i++) {
      const gy = chartY + 70 + i * 74
      ctx.beginPath()
      ctx.moveTo(chartX + 28, gy)
      ctx.lineTo(chartX + chartW - 28, gy)
      ctx.stroke()
    }

    ctx.fillStyle = '#E2E8F0'
    ctx.font = '600 16px Inter, system-ui, sans-serif'
    ctx.fillText('Edge Execution Curve', chartX + 28, chartY + 42)

    // Emerald area curve
    const pts = [0.68, 0.54, 0.61, 0.44, 0.49, 0.34, 0.38, 0.25, 0.29, 0.19, 0.23, 0.16, 0.21]
    const grad = ctx.createLinearGradient(0, chartY + 80, 0, chartY + chartH - 36)
    grad.addColorStop(0, 'rgba(52, 211, 153, 0.38)')
    grad.addColorStop(1, 'rgba(52, 211, 153, 0.0)')

    ctx.beginPath()
    pts.forEach((v, i) => {
      const px = chartX + 32 + (i / (pts.length - 1)) * (chartW - 64)
      const py = chartY + 95 + v * 330
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    })
    ctx.lineTo(chartX + chartW - 32, chartY + chartH - 36)
    ctx.lineTo(chartX + 32, chartY + chartH - 36)
    ctx.closePath()
    ctx.fillStyle = grad
    ctx.fill()

    ctx.beginPath()
    pts.forEach((v, i) => {
      const px = chartX + 32 + (i / (pts.length - 1)) * (chartW - 64)
      const py = chartY + 95 + v * 330
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    })
    ctx.strokeStyle = '#34D399'
    ctx.lineWidth = 3.5
    ctx.stroke()

    // Secondary sky line
    const pts2 = [0.82, 0.76, 0.79, 0.67, 0.72, 0.62, 0.66, 0.56, 0.6, 0.49, 0.53, 0.46, 0.48]
    ctx.beginPath()
    pts2.forEach((v, i) => {
      const px = chartX + 32 + (i / (pts2.length - 1)) * (chartW - 64)
      const py = chartY + 95 + v * 330
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    })
    ctx.strokeStyle = '#38BDF8'
    ctx.lineWidth = 2.5
    ctx.stroke()
  })
}

function buildWarmEditorialSample(): string {
  return createCanvasDataUrl(1280, 820, (ctx, w, h) => {
    // Warm sunlit architectural / coffee magazine editorial spread
    ctx.fillStyle = '#FBF7F0'
    ctx.fillRect(0, 0, w, h)

    // Left warm photography block
    const photoGrad = ctx.createLinearGradient(0, 0, w * 0.52, h)
    photoGrad.addColorStop(0, '#EA580C')
    photoGrad.addColorStop(0.45, '#F97316')
    photoGrad.addColorStop(0.85, '#C2410C')
    photoGrad.addColorStop(1, '#431407')
    ctx.fillStyle = photoGrad
    ctx.fillRect(0, 0, w * 0.5, h)

    // Architectural sunlit arch geometry inside photo
    ctx.fillStyle = '#FED7AA'
    ctx.beginPath()
    ctx.arc(w * 0.25, h * 0.55, 190, Math.PI, 0)
    ctx.lineTo(w * 0.25 + 190, h)
    ctx.lineTo(w * 0.25 - 190, h)
    ctx.closePath()
    ctx.fill()

    // Deep sunlit shadow inside arch
    ctx.fillStyle = '#7C2D12'
    ctx.beginPath()
    ctx.arc(w * 0.28, h * 0.58, 130, Math.PI, 0)
    ctx.lineTo(w * 0.28 + 130, h)
    ctx.lineTo(w * 0.28 - 130, h)
    ctx.closePath()
    ctx.fill()

    // Floating sun sphere
    const sunGrad = ctx.createRadialGradient(w * 0.16, h * 0.22, 8, w * 0.16, h * 0.22, 110)
    sunGrad.addColorStop(0, '#FFF7ED')
    sunGrad.addColorStop(0.5, '#FDBA74')
    sunGrad.addColorStop(1, 'rgba(253, 186, 116, 0)')
    ctx.fillStyle = sunGrad
    ctx.beginPath()
    ctx.arc(w * 0.16, h * 0.22, 110, 0, Math.PI * 2)
    ctx.fill()

    // Right editorial layout
    ctx.fillStyle = '#1C1917'
    ctx.font = '600 15px Inter, system-ui, sans-serif'
    ctx.fillText('SOLSTICE ROASTERS', w * 0.56, 86)

    ctx.fillStyle = '#EA580C'
    ctx.fillRect(w * 0.56, 106, 48, 3)

    ctx.fillStyle = '#1C1917'
    ctx.font = '600 62px Georgia, serif'
    ctx.fillText('Morning light,', w * 0.56, 260)
    ctx.fillText('slow ceramic', w * 0.56, 332)
    ctx.fillText('craft.', w * 0.56, 404)

    ctx.fillStyle = '#57534E'
    ctx.font = '400 20px Inter, system-ui, sans-serif'
    ctx.fillText('Single-origin lots roasted in small batches', w * 0.56, 490)
    ctx.fillText('and poured in hand-thrown stoneware.', w * 0.56, 522)

    // CTA button
    ctx.fillStyle = '#EA580C'
    roundRectPath(ctx, w * 0.56, 578, 210, 56, 999)
    ctx.fill()
    ctx.fillStyle = '#FFF7ED'
    ctx.font = '600 17px Inter, system-ui, sans-serif'
    ctx.fillText('Explore harvest', w * 0.56 + 40, 612)
  })
}

function buildVibrantProductSample(): string {
  return createCanvasDataUrl(1280, 820, (ctx, w, h) => {
    // Crisp light SaaS product hero with vibrant violet/indigo accents
    ctx.fillStyle = '#F8F7FC'
    ctx.fillRect(0, 0, w, h)

    // Top bar
    ctx.fillStyle = '#18181B'
    ctx.font = '600 20px Inter, system-ui, sans-serif'
    ctx.fillText('Vela Audio', 64, 62)

    ctx.fillStyle = '#6D28D9'
    roundRectPath(ctx, w - 210, 38, 146, 40, 999)
    ctx.fill()
    ctx.fillStyle = '#FFFFFF'
    ctx.font = '500 14px Inter, system-ui, sans-serif'
    ctx.fillText('Start Studio', w - 178, 63)

    // Headline
    ctx.fillStyle = '#111114'
    ctx.font = '600 54px Inter, system-ui, sans-serif'
    ctx.fillText('Spatial sound design', 64, 178)
    ctx.fillText('without the timeline clutter.', 64, 244)

    // Vibrant audio waveform showcase card
    const cardX = 64
    const cardY = 300
    const cardW = w - 128
    const cardH = 456
    const bg = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + cardH)
    bg.addColorStop(0, '#4C1D95')
    bg.addColorStop(0.52, '#7C3AED')
    bg.addColorStop(1, '#EC4899')
    ctx.fillStyle = bg
    roundRectPath(ctx, cardX, cardY, cardW, cardH, 24)
    ctx.fill()

    // Glowing waveform bars
    const bars = 46
    for (let i = 0; i < bars; i++) {
      const bx = cardX + 76 + i * 22
      const wave =
        Math.sin(i * 0.34) * 0.5 +
        Math.cos(i * 0.17) * 0.35 +
        Math.sin(i * 0.72) * 0.15
      const bh = 36 + Math.abs(wave) * 210
      const by = cardY + cardH * 0.5 - bh * 0.5
      ctx.fillStyle = i % 5 === 0 ? '#FDE047' : 'rgba(255,255,255,0.88)'
      roundRectPath(ctx, bx, by, 10, bh, 5)
      ctx.fill()
    }
  })
}

let cachedSamples: MediaSource[] | null = null

export function getBuiltInSamples(): MediaSource[] {
  if (cachedSamples) return cachedSamples
  cachedSamples = [
    {
      id: 'sample-lumie',
      name: 'Lumie Villa',
      kind: 'image',
      url: '/samples/lumie-villa.png',
      width: 1200,
      height: 750,
      isSample: true,
    },
    {
      id: 'sample-pulsedb',
      name: 'PulseDB Dark',
      kind: 'image',
      url: buildDarkDashboardSample(),
      width: 1280,
      height: 820,
      isSample: true,
    },
    {
      id: 'sample-solstice',
      name: 'Solstice Warm',
      kind: 'image',
      url: buildWarmEditorialSample(),
      width: 1280,
      height: 820,
      isSample: true,
    },
    {
      id: 'sample-vela',
      name: 'Vela Violet',
      kind: 'image',
      url: buildVibrantProductSample(),
      width: 1280,
      height: 820,
      isSample: true,
    },
  ]
  return cachedSamples
}
