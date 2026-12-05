import type { FrameConfig, GradientConfig } from '../types/studio'
import { getGradientEngine } from './gradientRenderer'
import { adjustHexMood, hexToRgb } from './oklch'
import { ASPECT_RATIOS } from './presets'

export interface CompositeLayout {
  canvasW: number
  canvasH: number
  cardX: number
  cardY: number
  cardW: number
  cardH: number
  mediaX: number
  mediaY: number
  mediaW: number
  mediaH: number
  chromeHeight: number
  glassInset: number
  radius: number
  outerRadius: number
}

/**
 * Computes output canvas size and exact framed media coordinates for any base width.
 */
export function computeCompositeLayout(
  mediaW: number,
  mediaH: number,
  frame: FrameConfig,
  baseWidth = 1600
): CompositeLayout {
  const safeMW = Math.max(1, mediaW)
  const safeMH = Math.max(1, mediaH)
  const mediaAspect = safeMW / safeMH

  const ratioObj = ASPECT_RATIOS.find((r) => r.id === frame.aspectRatio)
  const canvasW = Math.round(baseWidth)
  const scaleFactor = canvasW / 1600
  const pad = Math.round(frame.padding * scaleFactor)

  let canvasH: number
  if (ratioObj && ratioObj.ratio !== null) {
    canvasH = Math.round(canvasW / ratioObj.ratio)
  } else {
    // Auto aspect ratio wraps media cleanly with equal padding
    const innerW = Math.max(120, canvasW - pad * 2)
    const chromeH =
      frame.bezel === 'macos'
        ? Math.round(34 * scaleFactor)
        : frame.bezel === 'browser'
          ? Math.round(44 * scaleFactor)
          : 0
    const glassIn = frame.bezel === 'glass' ? Math.round(14 * scaleFactor) : 0
    const innerMediaW = Math.max(80, innerW - glassIn * 2)
    const innerMediaH = innerMediaW / mediaAspect
    canvasH = Math.round(innerMediaH + chromeH + glassIn * 2 + pad * 2)
  }

  // Ensure even dimensions (critical for H.264 video encoding!)
  const finalW = canvasW % 2 === 0 ? canvasW : canvasW + 1
  const finalH = canvasH % 2 === 0 ? canvasH : canvasH + 1

  const chromeHeight =
    frame.bezel === 'macos'
      ? Math.round(34 * scaleFactor)
      : frame.bezel === 'browser'
        ? Math.round(44 * scaleFactor)
        : 0
  const glassInset = frame.bezel === 'glass' ? Math.round(14 * scaleFactor) : 0

  const availW = Math.max(80, finalW - pad * 2)
  const availH = Math.max(80, finalH - pad * 2)

  // Fit media + bezel inside available area
  const maxMediaW = Math.max(40, availW - glassInset * 2)
  const maxMediaH = Math.max(40, availH - glassInset * 2 - chromeHeight)

  let fittedW = maxMediaW
  let fittedH = fittedW / mediaAspect
  if (fittedH > maxMediaH) {
    fittedH = maxMediaH
    fittedW = fittedH * mediaAspect
  }

  fittedW *= frame.scale
  fittedH *= frame.scale

  const cardW = fittedW + glassInset * 2
  const cardH = fittedH + glassInset * 2 + chromeHeight

  // 9-point alignment
  const horiz = frame.alignment.includes('left')
    ? 'left'
    : frame.alignment.includes('right')
      ? 'right'
      : 'center'
  const vert = frame.alignment.includes('top')
    ? 'top'
    : frame.alignment.includes('bottom')
      ? 'bottom'
      : 'center'

  let cardX = (finalW - cardW) * 0.5
  if (horiz === 'left') cardX = pad
  if (horiz === 'right') cardX = finalW - pad - cardW

  let cardY = (finalH - cardH) * 0.5
  if (vert === 'top') cardY = pad
  if (vert === 'bottom') cardY = finalH - pad - cardH

  return {
    canvasW: finalW,
    canvasH: finalH,
    cardX,
    cardY,
    cardW,
    cardH,
    mediaX: cardX + glassInset,
    mediaY: cardY + glassInset + chromeHeight,
    mediaW: fittedW,
    mediaH: fittedH,
    chromeHeight,
    glassInset,
    radius: Math.round(frame.radius * scaleFactor),
    outerRadius: Math.min(
      Math.round((frame.outerRadius ?? 0) * scaleFactor),
      Math.floor(Math.min(finalW, finalH) * 0.5)
    ),
  }
}

// Reusable lightweight WebGL2 3D perspective quad projector so tilted cards export identically
class PerspectiveCardProjector {
  private canvas: HTMLCanvasElement
  private gl: WebGL2RenderingContext | null = null
  private prog: WebGLProgram | null = null
  private tex: WebGLTexture | null = null
  private vao: WebGLVertexArrayObject | null = null
  private uLoc: Record<string, WebGLUniformLocation | null> = {}

  constructor() {
    this.canvas = document.createElement('canvas')
    const gl = this.canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
    })
    if (!gl) return

    const vs = `#version 300 es
    precision highp float;
    const vec2 P[4] = vec2[](
      vec2(-1.0, -1.0),
      vec2( 1.0, -1.0),
      vec2(-1.0,  1.0),
      vec2( 1.0,  1.0)
    );
    const vec2 UV[4] = vec2[](
      vec2(0.0, 1.0),
      vec2(1.0, 1.0),
      vec2(0.0, 0.0),
      vec2(1.0, 0.0)
    );
    uniform mat4 uMvp;
    uniform vec2 uQuadScale;
    out vec2 vUv;
    void main() {
      vUv = UV[gl_VertexID];
      vec4 pos = vec4(P[gl_VertexID] * uQuadScale, 0.0, 1.0);
      gl_Position = uMvp * pos;
    }`

    const fs = `#version 300 es
    precision highp float;
    in vec2 vUv;
    uniform sampler2D uTex;
    uniform vec2 uTilt;
    out vec4 outColor;
    void main() {
      vec4 c = texture(uTex, vUv);
      // Subtle studio glass sheen driven by tilt angle
      float tiltMag = length(uTilt);
      float sheen = smoothstep(0.0, 1.0, dot(vUv - 0.5, normalize(uTilt + vec2(0.0001))) + 0.5);
      float spec = pow(sheen, 3.0) * min(0.14, tiltMag * 0.008) * c.a;
      outColor = vec4(c.rgb + vec3(spec), c.a);
    }`

    const s1 = gl.createShader(gl.VERTEX_SHADER)!
    gl.shaderSource(s1, vs)
    gl.compileShader(s1)
    const s2 = gl.createShader(gl.FRAGMENT_SHADER)!
    gl.shaderSource(s2, fs)
    gl.compileShader(s2)
    const prog = gl.createProgram()!
    gl.attachShader(prog, s1)
    gl.attachShader(prog, s2)
    gl.linkProgram(prog)
    gl.deleteShader(s1)
    gl.deleteShader(s2)

    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return

    this.gl = gl
    this.prog = prog
    this.vao = gl.createVertexArray()
    this.tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

    this.uLoc.uMvp = gl.getUniformLocation(prog, 'uMvp')
    this.uLoc.uQuadScale = gl.getUniformLocation(prog, 'uQuadScale')
    this.uLoc.uTilt = gl.getUniformLocation(prog, 'uTilt')
    this.uLoc.uTex = gl.getUniformLocation(prog, 'uTex')
  }

  public project(
    cardCanvas: HTMLCanvasElement,
    outW: number,
    outH: number,
    tiltXDeg: number,
    tiltYDeg: number
  ): HTMLCanvasElement | null {
    if (!this.gl || !this.prog || !this.tex || !this.vao) return null
    const gl = this.gl
    if (this.canvas.width !== outW || this.canvas.height !== outH) {
      this.canvas.width = outW
      this.canvas.height = outH
    }

    gl.viewport(0, 0, outW, outH)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)

    gl.useProgram(this.prog)
    gl.bindVertexArray(this.vao)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cardCanvas)
    gl.uniform1i(this.uLoc.uTex, 0)

    const aspect = outW / outH
    const rx = (tiltXDeg * Math.PI) / 180
    const ry = (tiltYDeg * Math.PI) / 180

    // Perspective matrix (fov 38 deg, camera at z = 3.2)
    const fov = (38 * Math.PI) / 180
    const f = 1 / Math.tan(fov / 2)
    const near = 0.1
    const far = 20
    const nf = 1 / (near - far)
    const dist = 3.2

    // Scale quad so at tilt=0 it fills exact card size relative to outW/outH
    const visibleH = 2 * dist * Math.tan(fov / 2)
    const visibleW = visibleH * aspect
    const qx = (cardCanvas.width / outW) * visibleW * 0.5
    const qy = (cardCanvas.height / outH) * visibleH * 0.5

    // Rotation Y * Rotation X
    const cx = Math.cos(rx), sx = Math.sin(rx)
    const cy = Math.cos(ry), sy = Math.sin(ry)

    // Column-major ModelView: T(0,0,-dist) * Ry * Rx
    const mv = [
      cy, sx * sy, -cx * sy, 0,
      0, cx, sx, 0,
      sy, -sx * cy, cx * cy, 0,
      0, 0, -dist, 1,
    ]
    const proj = [
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0,
    ]
    const mvp = multiplyMat4(proj, mv)

    gl.uniformMatrix4fv(this.uLoc.uMvp, false, mvp)
    gl.uniform2f(this.uLoc.uQuadScale, qx, qy)
    gl.uniform2f(this.uLoc.uTilt, tiltYDeg, tiltXDeg)

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    return this.canvas
  }
}

function multiplyMat4(a: number[], b: number[]): Float32Array {
  const out = new Float32Array(16)
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[1 * 4 + r] * b[c * 4 + 1] +
        a[2 * 4 + r] * b[c * 4 + 2] +
        a[3 * 4 + r] * b[c * 4 + 3]
    }
  }
  return out
}

let projectorSingleton: PerspectiveCardProjector | null = null
let scratchBgCanvas: HTMLCanvasElement | null = null
let scratchCardCanvas: HTMLCanvasElement | null = null

export interface RenderFrameOptions {
  target: HTMLCanvasElement
  media: HTMLImageElement | HTMLVideoElement | null
  mediaWidth: number
  mediaHeight: number
  mediaName: string
  gradient: GradientConfig
  frame: FrameConfig
  baseWidth: number
  hideMedia?: boolean
  isDarkMedia?: boolean
  grainSeed?: number
}

/**
 * Renders the complete framed composition (WebGL2 Oklab gradient + shadows + ambient glow +
 * bezel + rounded media + optional 3D perspective tilt) into `target`.
 */
export function renderComposition(opts: RenderFrameOptions): CompositeLayout {
  const {
    target,
    media,
    mediaWidth,
    mediaHeight,
    mediaName,
    gradient,
    frame,
    baseWidth,
    hideMedia = false,
    isDarkMedia = false,
    grainSeed = 0,
  } = opts

  const layout = computeCompositeLayout(mediaWidth, mediaHeight, frame, baseWidth)
  const { canvasW, canvasH } = layout

  if (target.width !== canvasW || target.height !== canvasH) {
    target.width = canvasW
    target.height = canvasH
  }
  const ctx = target.getContext('2d')!
  ctx.clearRect(0, 0, canvasW, canvasH)

  ctx.save()
  if (layout.outerRadius > 0) {
    ctx.beginPath()
    ctx.roundRect(0, 0, canvasW, canvasH, layout.outerRadius)
    ctx.clip()
  }

  // 1. Render WebGL2 Oklab Gradient background
  if (!scratchBgCanvas) scratchBgCanvas = document.createElement('canvas')
  getGradientEngine().renderToCanvas(scratchBgCanvas, gradient, canvasW, canvasH, grainSeed)
  ctx.drawImage(scratchBgCanvas, 0, 0, canvasW, canvasH)

  if (hideMedia || !media) {
    ctx.restore()
    return layout
  }

  const sf = canvasW / 1600

  // 2. Build the crisp framed card onto an offscreen canvas (for clean clipping + shadows + 3D tilt)
  if (!scratchCardCanvas) scratchCardCanvas = document.createElement('canvas')
  const cardW = Math.max(2, Math.round(layout.cardW))
  const cardH = Math.max(2, Math.round(layout.cardH))
  if (scratchCardCanvas.width !== cardW || scratchCardCanvas.height !== cardH) {
    scratchCardCanvas.width = cardW
    scratchCardCanvas.height = cardH
  }
  const cctx = scratchCardCanvas.getContext('2d')!
  cctx.clearRect(0, 0, cardW, cardH)

  drawFramedCard(cctx, media, mediaName, layout, frame, sf, isDarkMedia)

  // 3. Ambient color-matched glow + layered contact/elevation shadows behind the card
  const heroHex = adjustHexMood(
    gradient.swatches.find((s) => s.role === 'hero')?.hex ?? '#00B8FF',
    gradient.vibrance,
    gradient.brightness
  )
  const anchorHex = adjustHexMood(
    gradient.swatches.find((s) => s.role === 'anchor')?.hex ?? '#022737',
    gradient.vibrance,
    gradient.brightness
  )
  const heroRgb = hexToRgb(heroHex)
  const anchorRgb = hexToRgb(anchorHex)

  const hasTilt = Math.abs(frame.tiltX) > 0.1 || Math.abs(frame.tiltY) > 0.1

  if (frame.ambientGlow > 0.01) {
    ctx.save()
    ctx.shadowColor = `rgba(${Math.round(heroRgb.r * 255)}, ${Math.round(heroRgb.g * 255)}, ${Math.round(heroRgb.b * 255)}, ${0.42 * frame.ambientGlow})`
    ctx.shadowBlur = 90 * sf * (0.6 + frame.ambientGlow * 0.8)
    ctx.shadowOffsetX = 0
    ctx.shadowOffsetY = 12 * sf
    ctx.fillStyle = `rgba(${Math.round(heroRgb.r * 255)}, ${Math.round(heroRgb.g * 255)}, ${Math.round(heroRgb.b * 255)}, 0.01)`
    ctx.beginPath()
    ctx.roundRect(layout.cardX + 8 * sf, layout.cardY + 8 * sf, cardW - 16 * sf, cardH - 16 * sf, layout.radius)
    ctx.fill()
    ctx.restore()
  }

  if (frame.shadow > 0.01) {
    // Broad tinted ambient shadow
    ctx.save()
    const sr = Math.round(anchorRgb.r * 80)
    const sg = Math.round(anchorRgb.g * 80)
    const sb = Math.round(anchorRgb.b * 80)
    ctx.shadowColor = `rgba(${sr}, ${sg}, ${sb}, ${0.38 * frame.shadow})`
    ctx.shadowBlur = 78 * sf * (0.4 + frame.shadow * 0.85)
    ctx.shadowOffsetX = -frame.tiltY * 1.1 * sf
    ctx.shadowOffsetY = (26 + frame.tiltX * 0.8) * sf * (0.5 + frame.shadow * 0.7)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.008)'
    ctx.beginPath()
    ctx.roundRect(
      layout.cardX + 4 * sf,
      layout.cardY + 4 * sf,
      cardW - 8 * sf,
      cardH - 8 * sf,
      layout.radius
    )
    ctx.fill()
    ctx.restore()

    // Tight crisp contact shadow
    ctx.save()
    ctx.shadowColor = `rgba(0, 0, 0, ${0.24 * frame.shadow})`
    ctx.shadowBlur = 18 * sf
    ctx.shadowOffsetX = 0
    ctx.shadowOffsetY = 8 * sf * frame.shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.008)'
    ctx.beginPath()
    ctx.roundRect(layout.cardX, layout.cardY, cardW, cardH, layout.radius)
    ctx.fill()
    ctx.restore()
  }

  // 4. Composite card (flat or 3D perspective projected)
  if (hasTilt) {
    if (!projectorSingleton) projectorSingleton = new PerspectiveCardProjector()
    // Project inside a box centered at the card's center so alignment is preserved
    const projBoxW = Math.round(cardW * 1.45)
    const projBoxH = Math.round(cardH * 1.45)
    const projected = projectorSingleton.project(
      scratchCardCanvas,
      projBoxW,
      projBoxH,
      frame.tiltX,
      frame.tiltY
    )
    if (projected) {
      const cx = layout.cardX + cardW * 0.5
      const cy = layout.cardY + cardH * 0.5
      ctx.drawImage(projected, cx - projBoxW * 0.5, cy - projBoxH * 0.5, projBoxW, projBoxH)
    } else {
      ctx.drawImage(scratchCardCanvas, layout.cardX, layout.cardY, cardW, cardH)
    }
  } else {
    ctx.drawImage(scratchCardCanvas, layout.cardX, layout.cardY, cardW, cardH)
  }

  ctx.restore()
  return layout
}

function drawFramedCard(
  ctx: CanvasRenderingContext2D,
  media: HTMLImageElement | HTMLVideoElement,
  mediaName: string,
  layout: CompositeLayout,
  frame: FrameConfig,
  sf: number,
  isDarkMedia: boolean
) {
  const w = Math.round(layout.cardW)
  const h = Math.round(layout.cardH)
  const r = layout.radius
  const inset = layout.glassInset
  const chromeH = layout.chromeHeight

  ctx.save()
  ctx.beginPath()
  ctx.roundRect(0, 0, w, h, r)
  ctx.clip()

  if (frame.bezel === 'glass') {
    // Frosted translucent collar around the media
    const glassGrad = ctx.createLinearGradient(0, 0, w, h)
    glassGrad.addColorStop(0, 'rgba(255, 255, 255, 0.34)')
    glassGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.16)')
    glassGrad.addColorStop(1, 'rgba(255, 255, 255, 0.24)')
    ctx.fillStyle = glassGrad
    ctx.fillRect(0, 0, w, h)

    // Draw inner rounded media
    const innerR = Math.max(0, r - inset * 0.55)
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(inset, inset, layout.mediaW, layout.mediaH, innerR)
    ctx.clip()
    ctx.drawImage(media, inset, inset, layout.mediaW, layout.mediaH)
    ctx.restore()

    // Crisp inner hairline around media
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.12)'
    ctx.lineWidth = Math.max(1, 1 * sf)
    ctx.beginPath()
    ctx.roundRect(inset, inset, layout.mediaW, layout.mediaH, innerR)
    ctx.stroke()

    // Outer glass rim highlight
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)'
    ctx.lineWidth = Math.max(1, 1.5 * sf)
    ctx.beginPath()
    ctx.roundRect(0.75 * sf, 0.75 * sf, w - 1.5 * sf, h - 1.5 * sf, r)
    ctx.stroke()
  } else if (frame.bezel === 'macos' || frame.bezel === 'browser') {
    const barBg = isDarkMedia ? '#1C1D22' : '#F4F4F6'
    const barBorder = isDarkMedia ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)'
    const textCol = isDarkMedia ? 'rgba(255,255,255,0.62)' : 'rgba(0,0,0,0.56)'

    ctx.fillStyle = barBg
    ctx.fillRect(0, 0, w, chromeH)

    // Traffic light dots
    const dotY = chromeH * 0.5
    const dotR = 5.5 * sf
    const startX = 18 * sf
    const gap = 19 * sf
    const dotColors = ['#FF5F57', '#FEBC2E', '#28C840']
    dotColors.forEach((col, i) => {
      ctx.fillStyle = col
      ctx.beginPath()
      ctx.arc(startX + i * gap, dotY, dotR, 0, Math.PI * 2)
      ctx.fill()
    })

    if (frame.bezel === 'browser') {
      // Minimal centered URL pill
      const pillW = Math.min(w * 0.44, 340 * sf)
      const pillH = Math.round(24 * sf)
      const pillX = (w - pillW) * 0.5
      const pillY = (chromeH - pillH) * 0.5
      ctx.fillStyle = isDarkMedia ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.055)'
      ctx.beginPath()
      ctx.roundRect(pillX, pillY, pillW, pillH, 6 * sf)
      ctx.fill()

      const cleanSlug =
        mediaName
          .toLowerCase()
          .replace(/\.[^.]+$/, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'preview'
      ctx.fillStyle = textCol
      ctx.font = `500 ${Math.round(12 * sf)}px Inter, -apple-system, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(`${cleanSlug}.app`, w * 0.5, dotY + 0.5 * sf)
    } else {
      ctx.fillStyle = textCol
      ctx.font = `500 ${Math.round(12 * sf)}px Inter, -apple-system, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(mediaName, w * 0.5, dotY + 0.5 * sf)
    }

    // Bottom divider of titlebar
    ctx.fillStyle = barBorder
    ctx.fillRect(0, chromeH - Math.max(1, sf), w, Math.max(1, sf))

    // Draw media below chrome
    ctx.drawImage(media, 0, chromeH, layout.mediaW, layout.mediaH)

    // Subtle outer border
    ctx.strokeStyle = isDarkMedia ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)'
    ctx.lineWidth = Math.max(1, 1.2 * sf)
    ctx.beginPath()
    ctx.roundRect(0.6 * sf, 0.6 * sf, w - 1.2 * sf, h - 1.2 * sf, r)
    ctx.stroke()
  } else {
    // Clean frameless card (matches user's reference Image 3)
    ctx.drawImage(media, 0, 0, layout.mediaW, layout.mediaH)

    // Ultra-subtle crisp edge hairline so bright edges stay razor sharp
    ctx.strokeStyle = isDarkMedia ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.06)'
    ctx.lineWidth = Math.max(1, 1 * sf)
    ctx.beginPath()
    ctx.roundRect(0.5 * sf, 0.5 * sf, w - 1 * sf, h - 1 * sf, r)
    ctx.stroke()
  }

  ctx.restore()
}
