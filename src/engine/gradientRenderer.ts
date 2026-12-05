import type { GradientConfig } from '../types/studio'
import { adjustHexMood, hexToRgb, rgbToOklab } from './oklch'
import { GRADIENT_PRESETS } from './presets'

const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`

const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform vec2 uResolution;
uniform int uMode;
uniform vec3 uLab0; // anchor (deep)
uniform vec3 uLab1; // hero (vibrant)
uniform vec3 uLab2; // secondary (mid bridge)
uniform vec3 uLab3; // highlight (luminous glow)
uniform vec2 uPt0;  // anchor point (x, y with 0=top)
uniform vec2 uPt1;  // hero point
uniform vec2 uPt2;  // secondary point
uniform vec2 uPt3;  // highlight point
uniform float uAngleRad;
uniform float uSpread;
uniform float uSmoothness;
uniform float uGrain;
uniform float uSeed;

// Exact Oklab -> Linear sRGB -> sRGB conversion
vec3 oklabToLinearSrgb(vec3 c) {
  float l_ = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;
  float m_ = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;
  float s_ = c.x - 0.0894841775 * c.y - 1.2914855480 * c.z;

  float l = l_ * l_ * l_;
  float m = m_ * m_ * m_;
  float s = s_ * s_ * s_;

  return vec3(
    +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  );
}

vec3 linearToSrgb(vec3 c) {
  vec3 cl = clamp(c, 0.0, 1.0);
  vec3 lo = cl * 12.92;
  vec3 hi = 1.055 * pow(cl, vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), cl));
}

// Perceptual mix in Oklab with gentle chroma preservation so opposite hues never go muddy gray
vec3 mixPerceptual(vec3 a, vec3 b, float t) {
  float k = clamp(t, 0.0, 1.0);
  vec3 lin = mix(a, b, k);
  float ca = length(a.yz);
  float cb = length(b.yz);
  float targetC = mix(ca, cb, k);
  float curC = length(lin.yz);
  if (curC > 0.004 && targetC > curC) {
    float boost = mix(curC, targetC, 0.32 * sin(k * 3.14159265));
    lin.yz *= (boost / curC);
  }
  return lin;
}

// Interleaved Gradient Noise for band-free dithering and organic film grain
float ign(vec2 p) {
  vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
  return fract(magic.z * fract(dot(p, magic.xy)));
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

// Mode 0: Orbital Arc (Sweeping deep corner focal orb -> vivid diagonal arc -> luminous glow)
vec3 modeOrbitalArc(vec2 uv, float aspect) {
  vec2 sc = vec2(aspect, 1.0);
  vec2 dAnchor = (uv - uPt0) * sc;
  vec2 dHero = (uv - uPt1) * sc;
  vec2 dSec = (uv - uPt2) * sc;
  vec2 dHigh = (uv - uPt3) * sc;

  // Slightly elliptical orbital field centered on anchor, gently bowed toward hero
  vec2 axis = normalize((uPt3 - uPt0) * sc + vec2(0.0001));
  vec2 perp = vec2(-axis.y, axis.x);
  float along = dot(dAnchor, axis);
  float across = dot(dAnchor, perp);

  // Subtle sculptural arc warp influenced by hero point offset
  float heroPull = dot((uPt1 - mix(uPt0, uPt3, 0.5)) * sc, perp);
  float warpedAcross = across * 0.88 - heroPull * 0.35 * sin(clamp(along, 0.0, 1.2) * 2.5);
  float r = length(vec2(along, warpedAcross));

  float span = max(0.45, length((uPt3 - uPt0) * sc)) * (0.94 / max(0.35, uSpread));
  float t = clamp(r / span, 0.0, 1.25);

  // Sculpted stop curve: rich dark focal core -> vivid sweeping hero arc -> luminous glow
  float sCurve = mix(0.85, 1.18, clamp(uSmoothness * 0.65, 0.0, 1.0));
  float t1 = smoothstep(0.0, 0.46 * sCurve, t);
  float t2 = smoothstep(0.46, 0.84 * sCurve, t);
  float t3 = smoothstep(0.66, 1.05 * sCurve, t);

  vec3 col = mixPerceptual(uLab0, uLab1, pow(t1, 0.88));
  // Subtle mid-tone bridge between hero arc and highlight without washing out hero chroma
  float secGlow = exp(-dot(dSec, dSec) * (3.0 / max(0.4, uSmoothness)));
  col = mixPerceptual(col, uLab2, clamp(t2 * 0.34 + secGlow * 0.2, 0.0, 0.56));

  // Hero accent diagonal band reinforcement
  float heroBand = exp(-dot(dHero, dHero) * (1.9 / max(0.4, uSmoothness)));
  col = mixPerceptual(col, uLab1, heroBand * 0.48 * (1.0 - t3 * 0.78));

  // Opposite corner luminous highlight bloom
  float hiProximity = exp(-dot(dHigh, dHigh) * (2.3 / max(0.4, uSpread)));
  float hiWeight = clamp(pow(t3, 0.94) * 0.94 + hiProximity * 0.38, 0.0, 1.0);
  col = mixPerceptual(col, uLab3, hiWeight);

  return col;
}

// Mode 1: Soft Mesh (4-point organic inverse-distance perceptual mesh)
vec3 modeSoftMesh(vec2 uv, float aspect) {
  vec2 sc = vec2(aspect, 1.0);
  // Subtle low-frequency organic domain warp
  vec2 warp = vec2(
    vnoise(uv * 2.2 + vec2(1.7, 3.1)) - 0.5,
    vnoise(uv * 2.2 + vec2(6.3, 2.4)) - 0.5
  ) * 0.14 * uSmoothness;
  vec2 p = uv + warp;

  float sharpness = mix(4.2, 1.65, clamp((uSmoothness - 0.2) / 1.4, 0.0, 1.0)) / max(0.4, uSpread);
  float d0 = length((p - uPt0) * sc);
  float d1 = length((p - uPt1) * sc);
  float d2 = length((p - uPt2) * sc);
  float d3 = length((p - uPt3) * sc);

  float w0 = exp(-d0 * d0 * sharpness * 1.15);
  float w1 = exp(-d1 * d1 * sharpness * 0.95);
  float w2 = exp(-d2 * d2 * sharpness * 0.95);
  float w3 = exp(-d3 * d3 * sharpness * 1.05);

  float wSum = w0 + w1 + w2 + w3 + 0.0001;
  vec3 col = (uLab0 * w0 + uLab1 * w1 + uLab2 * w2 + uLab3 * w3) / wSum;

  // Keep a crisp chromatic lift where hero dominates
  float heroRatio = w1 / wSum;
  col = mixPerceptual(col, uLab1, heroRatio * 0.22);
  return col;
}

// Mode 2: Aurora Ribbons (Layered directional light curtains)
vec3 modeAuroraRibbons(vec2 uv, float aspect) {
  vec2 sc = vec2(aspect, 1.0);
  vec2 dir = vec2(cos(uAngleRad), sin(uAngleRad));
  vec2 perp = vec2(-dir.y, dir.x);

  vec2 centered = (uv - 0.5) * sc;
  float u = dot(centered, dir);
  float v = dot(centered, perp);

  float wave1 = sin(v * 3.1 * uSpread + u * 1.4) * 0.22;
  float wave2 = cos(v * 2.1 * uSpread - u * 1.8 + 1.1) * 0.18;

  float band1 = exp(-pow((u + wave1) / (0.36 * uSmoothness), 2.0));
  float band2 = exp(-pow((u - 0.26 + wave2) / (0.32 * uSmoothness), 2.0));

  float baseT = smoothstep(-0.75 * aspect, 0.75 * aspect, u + wave1 * 0.6);
  vec3 col = mixPerceptual(uLab3, uLab0, baseT);
  col = mixPerceptual(col, uLab1, clamp(band1 * 0.85, 0.0, 1.0));
  col = mixPerceptual(col, uLab2, clamp(band2 * 0.65, 0.0, 1.0));

  // Respect user-dragged anchor & highlight corners
  float dAnchor = length((uv - uPt0) * sc);
  float dHigh = length((uv - uPt3) * sc);
  col = mixPerceptual(col, uLab0, exp(-dAnchor * dAnchor * 3.2) * 0.55);
  col = mixPerceptual(col, uLab3, exp(-dHigh * dHigh * 2.8) * 0.55);
  return col;
}

// Mode 3: Corner Spotlight (Sculptural cone of light from highlight corner into velvety dark)
vec3 modeCornerSpotlight(vec2 uv, float aspect) {
  vec2 sc = vec2(aspect, 1.0);
  vec2 fromHi = (uv - uPt3) * sc;
  vec2 beamDir = normalize((uPt0 - uPt3) * sc + vec2(0.0001));
  float dist = length(fromHi);
  float alignment = dot(normalize(fromHi + vec2(0.0001)), beamDir);

  float cone = smoothstep(0.15, 0.98, alignment * 0.5 + 0.5);
  float falloff = exp(-dist * (1.25 / max(0.35, uSpread)));

  vec3 col = uLab0;
  col = mixPerceptual(col, uLab1, clamp(falloff * (0.65 + 0.55 * cone), 0.0, 1.0));
  col = mixPerceptual(col, uLab2, clamp(pow(falloff, 1.4) * cone * 0.75, 0.0, 1.0));
  col = mixPerceptual(col, uLab3, clamp(exp(-dist * dist * (3.2 / max(0.4, uSmoothness))), 0.0, 1.0));

  float heroSpot = exp(-dot((uv - uPt1) * sc, (uv - uPt1) * sc) * 2.5);
  col = mixPerceptual(col, uLab1, heroSpot * 0.35);
  return col;
}

// Mode 4: Editorial Wash (Calm curved duotone/tritone directional sweep)
vec3 modeEditorialWash(vec2 uv, float aspect) {
  vec2 sc = vec2(aspect, 1.0);
  vec2 dir = normalize((uPt0 - uPt3) * sc + vec2(0.0001));
  vec2 perp = vec2(-dir.y, dir.x);
  vec2 rel = (uv - uPt3) * sc;
  float span = max(0.4, length((uPt0 - uPt3) * sc));

  float proj = dot(rel, dir) / span;
  float curve = pow(dot(rel, perp), 2.0) * 0.16 * uSpread;
  float t = clamp((proj + curve - 0.04) / max(0.45, uSmoothness * 0.92), 0.0, 1.0);

  vec3 col = mixPerceptual(uLab3, uLab2, smoothstep(0.0, 0.42, t));
  col = mixPerceptual(col, uLab1, smoothstep(0.28, 0.72, t));
  col = mixPerceptual(col, uLab0, smoothstep(0.58, 1.0, t));
  return col;
}

// Mode 5: Ambient Aura (Ultra-soft frosted cloud lobes)
vec3 modeAmbientBlur(vec2 uv, float aspect) {
  vec2 sc = vec2(aspect, 1.0);
  float k = 1.45 / (max(0.35, uSmoothness) * max(0.4, uSpread));
  float w0 = exp(-dot((uv - uPt0) * sc, (uv - uPt0) * sc) * k * 1.15);
  float w1 = exp(-dot((uv - uPt1) * sc, (uv - uPt1) * sc) * k * 0.8);
  float w2 = exp(-dot((uv - uPt2) * sc, (uv - uPt2) * sc) * k * 0.85);
  float w3 = exp(-dot((uv - uPt3) * sc, (uv - uPt3) * sc) * k * 1.0);
  float total = w0 + w1 + w2 + w3 + 0.0001;

  vec3 col = (uLab0 * w0 + uLab1 * w1 + uLab2 * w2 + uLab3 * w3) / total;
  // Gentle frosted glow toward center-highlight
  float haze = smoothstep(1.1, 0.0, length((uv - 0.5) * sc));
  col.x = mix(col.x, clamp(col.x + 0.03, 0.0, 1.0), haze * 0.45);
  return col;
}

// Mode 6: Radial Bloom (Backlit hero halo surrounded by deep edge framing)
vec3 modeRadialBloom(vec2 uv, float aspect) {
  vec2 sc = vec2(aspect, 1.0);
  float dHero = length((uv - uPt1) * sc);
  float dHigh = length((uv - uPt3) * sc);
  float dAnchor = length((uv - uPt0) * sc);

  float bloom = exp(-dHero * dHero * (1.75 / max(0.35, uSpread)));
  float core = exp(-dHigh * dHigh * (2.6 / max(0.35, uSmoothness)));
  float rim = clamp(smoothstep(0.15, 1.15, dHero / max(0.4, uSpread)), 0.0, 1.0);

  vec3 col = mixPerceptual(uLab1, uLab0, pow(rim, 0.9));
  col = mixPerceptual(col, uLab2, bloom * 0.55);
  col = mixPerceptual(col, uLab3, clamp(core * 0.78, 0.0, 1.0));
  col = mixPerceptual(col, uLab0, exp(-dAnchor * dAnchor * 2.4) * 0.5);
  return col;
}

void main() {
  // Flip Y so uv.y = 0 is top (matching screen/canvas coordinates)
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
  float aspect = uResolution.x / max(1.0, uResolution.y);

  vec3 lab;
  if (uMode == 0) {
    lab = modeOrbitalArc(uv, aspect);
  } else if (uMode == 1) {
    lab = modeSoftMesh(uv, aspect);
  } else if (uMode == 2) {
    lab = modeAuroraRibbons(uv, aspect);
  } else if (uMode == 3) {
    lab = modeCornerSpotlight(uv, aspect);
  } else if (uMode == 4) {
    lab = modeEditorialWash(uv, aspect);
  } else if (uMode == 5) {
    lab = modeAmbientBlur(uv, aspect);
  } else {
    lab = modeRadialBloom(uv, aspect);
  }

  vec3 srgb = linearToSrgb(oklabToLinearSrgb(lab));

  // Band-free triangular dithering + optional tactile film grain
  vec2 px = gl_FragCoord.xy + vec2(uSeed * 17.3, uSeed * 31.7);
  float n1 = ign(px);
  float n2 = ign(px + vec2(13.1, 7.7));
  float triNoise = (n1 + n2) - 1.0; // -1..1 triangular distribution

  // Always apply 1/255 anti-banding dither + user grain
  srgb += triNoise * (1.0 / 255.0 + uGrain * 0.65);

  outColor = vec4(clamp(srgb, 0.0, 1.0), 1.0);
}
`

class WebGLGradientEngine {
  private canvas: HTMLCanvasElement
  private gl: WebGL2RenderingContext | null = null
  private program: WebGLProgram | null = null
  private vao: WebGLVertexArrayObject | null = null
  private uniforms: Record<string, WebGLUniformLocation | null> = {}

  constructor() {
    this.canvas = document.createElement('canvas')
    this.init()
  }

  private init() {
    const gl = this.canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    })
    if (!gl) return

    const vs = this.compile(gl, gl.VERTEX_SHADER, VERT_SRC)
    const fs = this.compile(gl, gl.FRAGMENT_SHADER, FRAG_SRC)
    if (!vs || !fs) return

    const prog = gl.createProgram()!
    gl.attachShader(prog, vs)
    gl.attachShader(prog, fs)
    gl.linkProgram(prog)

    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error('Gradient shader link error:', gl.getProgramInfoLog(prog))
      return
    }

    gl.deleteShader(vs)
    gl.deleteShader(fs)

    this.gl = gl
    this.program = prog
    this.vao = gl.createVertexArray()

    const names = [
      'uResolution',
      'uMode',
      'uLab0',
      'uLab1',
      'uLab2',
      'uLab3',
      'uPt0',
      'uPt1',
      'uPt2',
      'uPt3',
      'uAngleRad',
      'uSpread',
      'uSmoothness',
      'uGrain',
      'uSeed',
    ]
    for (const name of names) {
      this.uniforms[name] = gl.getUniformLocation(prog, name)
    }
  }

  private compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
    const sh = gl.createShader(type)
    if (!sh) return null
    gl.shaderSource(sh, src)
    gl.compileShader(sh)
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error('Shader compile error:', gl.getShaderInfoLog(sh))
      gl.deleteShader(sh)
      return null
    }
    return sh
  }

  public isAvailable(): boolean {
    return this.gl !== null && this.program !== null
  }

  public renderToCanvas(
    target: HTMLCanvasElement,
    config: GradientConfig,
    width: number,
    height: number,
    seed = 0
  ): void {
    const w = Math.max(2, Math.round(width))
    const h = Math.max(2, Math.round(height))

    if (!this.gl || !this.program || !this.vao) {
      renderFallback2D(target, config, w, h)
      return
    }

    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w
      this.canvas.height = h
    }

    const gl = this.gl
    gl.viewport(0, 0, w, h)
    gl.useProgram(this.program)
    gl.bindVertexArray(this.vao)

    const presetMeta =
      GRADIENT_PRESETS.find((p) => p.id === config.preset) ?? GRADIENT_PRESETS[0]

    const swatchHex = (role: string, fallback: string) => {
      const raw = config.swatches.find((s) => s.role === role)?.hex ?? fallback
      if (config.vibrance === 0 && config.brightness === 0) return raw
      return adjustHexMood(raw, config.vibrance, config.brightness)
    }

    const lab0 = rgbToOklab(hexToRgb(swatchHex('anchor', '#022737')))
    const lab1 = rgbToOklab(hexToRgb(swatchHex('hero', '#00B8FF')))
    const lab2 = rgbToOklab(hexToRgb(swatchHex('secondary', '#74D7F5')))
    const lab3 = rgbToOklab(hexToRgb(swatchHex('highlight', '#FCE4CC')))

    const pt = (role: string, fx: number, fy: number) => {
      const found = config.points.find((p) => p.role === role)
      return found ? [found.x, found.y] : [fx, fy]
    }
    const p0 = pt('anchor', 0.93, 0.09)
    const p1 = pt('hero', 0.5, 0.44)
    const p2 = pt('secondary', 0.24, 0.22)
    const p3 = pt('highlight', 0.07, 0.91)

    gl.uniform2f(this.uniforms.uResolution, w, h)
    gl.uniform1i(this.uniforms.uMode, presetMeta.shaderIndex)
    gl.uniform3f(this.uniforms.uLab0, lab0.L, lab0.a, lab0.b)
    gl.uniform3f(this.uniforms.uLab1, lab1.L, lab1.a, lab1.b)
    gl.uniform3f(this.uniforms.uLab2, lab2.L, lab2.a, lab2.b)
    gl.uniform3f(this.uniforms.uLab3, lab3.L, lab3.a, lab3.b)
    gl.uniform2f(this.uniforms.uPt0, p0[0], p0[1])
    gl.uniform2f(this.uniforms.uPt1, p1[0], p1[1])
    gl.uniform2f(this.uniforms.uPt2, p2[0], p2[1])
    gl.uniform2f(this.uniforms.uPt3, p3[0], p3[1])
    gl.uniform1f(this.uniforms.uAngleRad, (config.angle * Math.PI) / 180)
    gl.uniform1f(this.uniforms.uSpread, config.spread)
    gl.uniform1f(this.uniforms.uSmoothness, config.smoothness)
    gl.uniform1f(this.uniforms.uGrain, config.grain)
    gl.uniform1f(this.uniforms.uSeed, seed)

    gl.drawArrays(gl.TRIANGLES, 0, 3)

    if (target.width !== w || target.height !== h) {
      target.width = w
      target.height = h
    }
    const ctx = target.getContext('2d')
    if (ctx) {
      ctx.drawImage(this.canvas, 0, 0, w, h)
    }
  }

  public renderToDataUrl(config: GradientConfig, width: number, height: number): string {
    const tmp = document.createElement('canvas')
    this.renderToCanvas(tmp, config, width, height, 0)
    return tmp.toDataURL('image/png')
  }
}

function renderFallback2D(
  target: HTMLCanvasElement,
  config: GradientConfig,
  w: number,
  h: number
) {
  if (target.width !== w || target.height !== h) {
    target.width = w
    target.height = h
  }
  const ctx = target.getContext('2d')
  if (!ctx) return
  const c0 = config.swatches[0]?.hex ?? '#022737'
  const c1 = config.swatches[1]?.hex ?? '#00B8FF'
  const c3 = config.swatches[3]?.hex ?? '#FCE4CC'
  const p0 = config.points[0] ?? { x: 0.93, y: 0.09 }
  const grad = ctx.createRadialGradient(
    p0.x * w,
    p0.y * h,
    0,
    p0.x * w,
    p0.y * h,
    Math.hypot(w, h)
  )
  grad.addColorStop(0, c0)
  grad.addColorStop(0.5, c1)
  grad.addColorStop(1, c3)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)
}

let sharedEngine: WebGLGradientEngine | null = null

export function getGradientEngine(): WebGLGradientEngine {
  if (!sharedEngine) {
    sharedEngine = new WebGLGradientEngine()
  }
  return sharedEngine
}
