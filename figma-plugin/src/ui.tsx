import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Check,
  Crosshair,
  FlipHorizontal2,
  FlipVertical2,
  Layers,
  Lock,
  RefreshCw,
  RotateCw,
  Shuffle,
  Sparkles,
  Unlock,
} from 'lucide-react'
import type {
  ColorRole,
  FrameAlignment,
  FrameConfig,
  GradientConfig,
  GradientPresetId,
  HarmonyMode,
  ImageAnalysis,
} from '../../src/types/studio'
import { renderComposition } from '../../src/engine/compositor'
import { getGradientEngine } from '../../src/engine/gradientRenderer'
import {
  analyzeMediaElement,
  computeHarmonyScore,
  computePresetFocalPoints,
  synthesizeHarmonizedPalette,
} from '../../src/engine/harmonizer'
import { adjustHexMood } from '../../src/engine/oklch'
import {
  ASPECT_RATIOS,
  BEZEL_STYLES,
  DEFAULT_FRAME_CONFIG,
  GRADIENT_PRESETS,
  HARMONY_MODES,
  INITIAL_GRADIENT_CONFIG,
} from '../../src/engine/presets'
import type {
  FigmaOutputMode,
  PluginToUiMessage,
  SelectionPayload,
  UiToPluginMessage,
} from './protocol'
import './ui.css'

const ALIGNMENTS: FrameAlignment[] = [
  'top-left',
  'top',
  'top-right',
  'left',
  'center',
  'right',
  'bottom-left',
  'bottom',
  'bottom-right',
]

const OUTPUT_MODES: { id: FigmaOutputMode; label: string; hint: string }[] = [
  {
    id: 'native-fills',
    label: 'Native Fills',
    hint: 'Editable Figma radial/linear gradient stops in the Fill panel',
  },
  {
    id: 'mesh-blobs',
    label: 'Mesh Blobs',
    hint: 'Draggable blurred vector ellipses inside a clipped backdrop',
  },
  {
    id: 'shader-image',
    label: 'Shader PNG',
    hint: 'Pixel-exact WebGL2 shader render with organic grain',
  },
]

function postToPlugin(msg: UiToPluginMessage) {
  parent.postMessage({ pluginMessage: msg }, '*')
}

let cachedGrainBytes: number[] | null = null
async function getGrainTilePngBytes(): Promise<number[]> {
  if (cachedGrainBytes) return cachedGrainBytes
  const size = 128
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(size, size)
  // Deterministic soft monochrome noise centered at 128 for OVERLAY blend mode
  let seed = 1337
  const rand = () => {
    seed = (seed * 16807) % 2147483647
    return (seed - 1) / 2147483646
  }
  for (let i = 0; i < img.data.length; i += 4) {
    const tri = (rand() + rand()) * 0.5
    const v = Math.round(tri * 255)
    img.data[i] = v
    img.data[i + 1] = v
    img.data[i + 2] = v
    img.data[i + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'))
  if (!blob) return []
  const buf = await blob.arrayBuffer()
  cachedGrainBytes = Array.from(new Uint8Array(buf))
  return cachedGrainBytes
}

async function renderShaderPngBytes(
  gradient: GradientConfig,
  width: number,
  height: number
): Promise<number[]> {
  const maxDim = 2200
  const scale = Math.min(2, maxDim / Math.max(1, width, height))
  const w = Math.max(64, Math.round(width * scale))
  const h = Math.max(64, Math.round(height * scale))
  const c = document.createElement('canvas')
  getGradientEngine().renderToCanvas(c, gradient, w, h, 0)
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'))
  if (!blob) return []
  const buf = await blob.arrayBuffer()
  return Array.from(new Uint8Array(buf))
}

const SliderRow: React.FC<{
  label: string
  valueDisplay: string
  min: number
  max: number
  step: number
  value: number
  onChange: (v: number) => void
}> = ({ label, valueDisplay, min, max, step, value, onChange }) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-[11px]">
      <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
      <span className="font-mono-num text-[10px]" style={{ color: 'var(--text-muted)' }}>
        {valueDisplay}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="studio-slider"
    />
  </div>
)

function FigmaPluginApp() {
  const [selection, setSelection] = useState<SelectionPayload>({
    hasSelection: false,
    isExistingFraming: false,
    nodeId: null,
    name: 'Gradient Frame',
    width: 1200,
    height: 900,
    thumbnailBytes: null,
    existingConfig: null,
  })
  const [thumbImg, setThumbImg] = useState<HTMLImageElement | null>(null)
  const [analysis, setAnalysis] = useState<ImageAnalysis | null>(null)

  const [gradient, setGradient] = useState<GradientConfig>(INITIAL_GRADIENT_CONFIG)
  const [frame, setFrame] = useState<FrameConfig>(DEFAULT_FRAME_CONFIG)
  const [outputMode, setOutputMode] = useState<FigmaOutputMode>('native-fills')
  const [tab, setTab] = useState<'gradient' | 'frame'>('gradient')
  const [showHandles, setShowHandles] = useState(false)
  const [draggingRole, setDraggingRole] = useState<ColorRole | null>(null)
  const [applying, setApplying] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const previewBoxRef = useRef<HTMLDivElement | null>(null)
  const thumbUrlRef = useRef<string | null>(null)

  const showToast = useCallback((text: string) => {
    setToast(text)
    setTimeout(() => {
      setToast((curr) => (curr === text ? null : curr))
    }, 2200)
  }, [])

  // Receive selection updates & completion events from Figma sandbox
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const msg = event.data?.pluginMessage as PluginToUiMessage | undefined
      if (!msg) return

      if (msg.type === 'selection-update') {
        const p = msg.payload
        setSelection(p)

        if (p.existingConfig) {
          setOutputMode(p.existingConfig.outputMode)
          setGradient(p.existingConfig.gradient)
          setFrame({ ...DEFAULT_FRAME_CONFIG, ...p.existingConfig.frame })
        }

        if (thumbUrlRef.current) {
          URL.revokeObjectURL(thumbUrlRef.current)
          thumbUrlRef.current = null
        }

        if (p.thumbnailBytes && p.thumbnailBytes.length > 0) {
          const blob = new Blob([new Uint8Array(p.thumbnailBytes)], { type: 'image/png' })
          const url = URL.createObjectURL(blob)
          thumbUrlRef.current = url
          const img = new Image()
          img.onload = () => {
            setThumbImg(img)
            const res = analyzeMediaElement(img)
            setAnalysis(res)
            // Only auto-harmonize fresh selections; preserve saved config on existing framing nodes
            if (!p.existingConfig) {
              setGradient((curr) => {
                const swatches = synthesizeHarmonizedPalette(res, curr.harmonyMode, curr.swatches)
                const { points, angle } = computePresetFocalPoints(
                  curr.preset,
                  res.corners,
                  curr.edgeAware
                )
                return { ...curr, swatches, points, angle }
              })
            }
          }
          img.src = url
        } else {
          setThumbImg(null)
          setAnalysis(null)
        }
      } else if (msg.type === 'apply-complete') {
        setApplying(false)
        setSelection((prev) => ({ ...prev, isExistingFraming: msg.isExistingFraming }))
        showToast(msg.message)
      } else if (msg.type === 'error') {
        setApplying(false)
        showToast(`Error: ${msg.message}`)
      }
    }

    window.addEventListener('message', onMessage)
    postToPlugin({ type: 'ready' })
    return () => {
      window.removeEventListener('message', onMessage)
      if (thumbUrlRef.current) URL.revokeObjectURL(thumbUrlRef.current)
    }
  }, [showToast])

  // Render live WebGL2 preview canvas
  useEffect(() => {
    if (!previewCanvasRef.current) return
    renderComposition({
      target: previewCanvasRef.current,
      media: thumbImg,
      mediaWidth: selection.width || 1200,
      mediaHeight: selection.height || 900,
      mediaName: selection.name,
      gradient,
      frame: { ...frame, tiltX: 0, tiltY: 0 },
      baseWidth: 720,
      hideMedia: !thumbImg,
      isDarkMedia: analysis?.corners.isDarkMedia ?? false,
    })
  }, [thumbImg, selection.width, selection.height, selection.name, gradient, frame, analysis])

  // Pointer drag for focal points on preview
  useEffect(() => {
    if (!draggingRole) return
    const onMove = (e: PointerEvent) => {
      if (!previewBoxRef.current) return
      const r = previewBoxRef.current.getBoundingClientRect()
      const x = Math.max(0.02, Math.min(0.98, (e.clientX - r.left) / r.width))
      const y = Math.max(0.02, Math.min(0.98, (e.clientY - r.top) / r.height))
      setGradient((curr) => ({
        ...curr,
        points: curr.points.map((pt) => (pt.role === draggingRole ? { ...pt, x, y } : pt)),
      }))
    }
    const onUp = () => setDraggingRole(null)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [draggingRole])

  // Live preset thumbnails
  const presetThumbs = useMemo(() => {
    const engine = getGradientEngine()
    const map: Record<string, string> = {}
    for (const p of GRADIENT_PRESETS) {
      const { points, angle } = computePresetFocalPoints(p.id, analysis?.corners, gradient.edgeAware)
      map[p.id] = engine.renderToDataUrl(
        {
          ...gradient,
          preset: p.id,
          points,
          angle,
          spread: p.defaultSpread,
          smoothness: p.defaultSmoothness,
          grain: 0.015,
        },
        132,
        82
      )
    }
    return map
  }, [gradient.swatches, gradient.vibrance, gradient.brightness, gradient.edgeAware, analysis?.corners])

  const harmonyVerdict = useMemo(() => {
    if (!analysis) return null
    return computeHarmonyScore(analysis.corners, gradient.swatches)
  }, [analysis, gradient.swatches])

  const handleApply = async (action: 'wrap' | 'backdrop-only') => {
    setApplying(true)
    try {
      const ratioObj = ASPECT_RATIOS.find((r) => r.id === frame.aspectRatio)
      const outW = Math.max(600, selection.width + frame.padding * 2)
      const outH =
        ratioObj && ratioObj.ratio
          ? Math.round(outW / ratioObj.ratio)
          : Math.max(450, selection.height + frame.padding * 2)

      let shaderPngBytes: number[] | undefined
      let grainPngBytes: number[] | undefined

      if (outputMode === 'shader-image') {
        shaderPngBytes = await renderShaderPngBytes(gradient, outW, outH)
      } else if (gradient.grain > 0.005) {
        grainPngBytes = await getGrainTilePngBytes()
      }

      postToPlugin({
        type: 'apply',
        action,
        outputMode,
        gradient,
        frame,
        isDarkMedia: analysis?.corners.isDarkMedia ?? false,
        shaderPngBytes,
        grainPngBytes,
      })
    } catch (err) {
      setApplying(false)
      showToast((err as Error).message || 'Failed to prepare gradient')
    }
  }

  const handleHarmonyMode = (harmonyMode: HarmonyMode) => {
    setGradient((curr) => {
      if (!analysis) return { ...curr, harmonyMode }
      const swatches = synthesizeHarmonizedPalette(analysis, harmonyMode, curr.swatches)
      return { ...curr, harmonyMode, swatches }
    })
  }

  const handleSelectPreset = (preset: GradientPresetId) => {
    const meta = GRADIENT_PRESETS.find((p) => p.id === preset)
    setGradient((curr) => {
      const { points, angle } = computePresetFocalPoints(
        preset,
        analysis?.corners,
        curr.edgeAware
      )
      return {
        ...curr,
        preset,
        points,
        angle,
        spread: meta?.defaultSpread ?? curr.spread,
        smoothness: meta?.defaultSmoothness ?? curr.smoothness,
      }
    })
  }

  const handleShuffle = () => {
    setGradient((curr) => {
      const unlocked = curr.swatches.map((s, i) => (s.locked ? -1 : i)).filter((i) => i >= 0)
      if (unlocked.length < 2) return curr
      const hexes = unlocked.map((i) => curr.swatches[i].hex)
      const rotated = [...hexes.slice(1), hexes[0]]
      const next = curr.swatches.map((s) => ({ ...s }))
      unlocked.forEach((idx, j) => {
        next[idx].hex = rotated[j]
      })
      return { ...curr, swatches: next }
    })
  }

  const handleFlip = (axis: 'h' | 'v') => {
    setGradient((curr) => ({
      ...curr,
      points: curr.points.map((pt) => ({
        ...pt,
        x: axis === 'h' ? 1 - pt.x : pt.x,
        y: axis === 'v' ? 1 - pt.y : pt.y,
      })),
      angle: axis === 'h' ? (180 - curr.angle + 360) % 360 : (360 - curr.angle) % 360,
    }))
  }

  const handleRotate90 = () => {
    setGradient((curr) => ({
      ...curr,
      points: curr.points.map((pt) => ({ ...pt, x: 1 - pt.y, y: pt.x })),
      angle: (curr.angle + 90) % 360,
    }))
  }

  const activeOutputMeta = OUTPUT_MODES.find((m) => m.id === outputMode)!

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden">
      {/* Top Selection Status Bar */}
      <div
        className="px-3 py-2 flex items-center justify-between gap-2 shrink-0"
        style={{ borderBottom: '1px solid var(--border)' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ background: selection.hasSelection ? '#34d399' : 'var(--text-muted)' }}
          />
          <span className="text-[11px] font-medium truncate">
            {selection.hasSelection
              ? `${selection.name} (${selection.width}×${selection.height})`
              : 'Select a layer or insert gradient'}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setShowHandles((v) => !v)}
            title="Toggle draggable focal points"
            className="p-1 rounded cursor-pointer"
            style={{
              background: showHandles ? 'var(--bg-active)' : 'transparent',
              color: showHandles ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
          >
            <Crosshair className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => postToPlugin({ type: 'refresh-selection' })}
            title="Re-sample current Figma selection"
            className="p-1 rounded cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Live Preview Stage */}
      <div
        className="px-3 py-3 flex items-center justify-center shrink-0"
        style={{
          background: 'var(--bg-canvas)',
          borderBottom: '1px solid var(--border)',
          height: 190,
        }}
      >
        <div
          ref={previewBoxRef}
          className="relative max-h-full max-w-full flex items-center justify-center"
          style={{ filter: 'drop-shadow(0 10px 24px rgba(0,0,0,0.35))' }}
        >
          <canvas
            ref={previewCanvasRef}
            className="block max-h-[164px] max-w-full w-auto h-auto"
          />
          {showHandles &&
            gradient.points.map((pt) => {
              const sw = gradient.swatches.find((s) => s.role === pt.role)
              const hex = adjustHexMood(sw?.hex ?? '#00B8FF', gradient.vibrance, gradient.brightness)
              return (
                <button
                  key={pt.role}
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault()
                    setDraggingRole(pt.role)
                  }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full cursor-grab active:cursor-grabbing"
                  style={{
                    left: `${pt.x * 100}%`,
                    top: `${pt.y * 100}%`,
                    width: 18,
                    height: 18,
                    background: hex,
                    border: '2px solid #ffffff',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.45)',
                  }}
                  title={sw?.label ?? pt.role}
                />
              )
            })}
        </div>
      </div>

      {/* Output Mode + Tabs */}
      <div className="px-3 pt-2.5 pb-2 space-y-2 shrink-0" style={{ borderBottom: '1px solid var(--border)' }}>
        <div className="space-y-1">
          <div className="grid grid-cols-3 gap-1">
            {OUTPUT_MODES.map((m) => {
              const active = outputMode === m.id
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setOutputMode(m.id)}
                  className="py-1 px-1.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors"
                  style={{
                    background: active ? 'var(--bg-active)' : 'var(--bg-elevated)',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    border: active ? '1px solid var(--text-primary)' : '1px solid var(--border)',
                  }}
                >
                  {m.label}
                </button>
              )
            })}
          </div>
          <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
            {activeOutputMeta.hint}
          </p>
        </div>

        <div
          className="grid grid-cols-2 p-0.5 rounded-md"
          style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
        >
          {(['gradient', 'frame'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className="py-1 rounded text-[11px] font-medium capitalize cursor-pointer"
              style={{
                background: tab === t ? 'var(--bg-active)' : 'transparent',
                color: tab === t ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Inspector */}
      <div className="flex-1 overflow-y-auto plugin-scroll px-3 py-3 space-y-4">
        {tab === 'gradient' ? (
          <>
            {/* Harmony Mode */}
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium">Color harmony</span>
                <button
                  type="button"
                  onClick={() =>
                    setGradient((curr) => {
                      const edgeAware = !curr.edgeAware
                      const { points, angle } = computePresetFocalPoints(
                        curr.preset,
                        analysis?.corners,
                        edgeAware
                      )
                      return { ...curr, edgeAware, points, angle }
                    })
                  }
                  className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] cursor-pointer"
                  style={{
                    background: gradient.edgeAware ? 'var(--bg-active)' : 'var(--bg-elevated)',
                    border: '1px solid var(--border)',
                    color: gradient.edgeAware ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ background: gradient.edgeAware ? '#34d399' : 'var(--text-muted)' }}
                  />
                  <span>Edge-aware</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-1">
                {HARMONY_MODES.map((m) => {
                  const active = gradient.harmonyMode === m.id
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleHarmonyMode(m.id)}
                      className="flex-auto py-1 px-2 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap"
                      style={{
                        background: active ? 'var(--text-primary)' : 'var(--bg-elevated)',
                        color: active ? 'var(--bg-panel)' : 'var(--text-secondary)',
                        border: active ? '1px solid transparent' : '1px solid var(--border)',
                      }}
                    >
                      {m.label}
                    </button>
                  )
                })}
              </div>
              {harmonyVerdict && (
                <div
                  className="px-2 py-1.5 rounded-md text-[10px]"
                  style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                >
                  <strong style={{ color: 'var(--text-primary)' }}>{harmonyVerdict.label}</strong> —{' '}
                  {harmonyVerdict.detail}
                </div>
              )}
            </section>

            {/* Palette Swatches */}
            <section className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium">Palette</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleShuffle}
                    title="Shuffle unlocked roles"
                    className="p-1 rounded cursor-pointer"
                    style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                  >
                    <Shuffle className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!analysis) return
                      setGradient((curr) => ({
                        ...curr,
                        swatches: synthesizeHarmonizedPalette(analysis, curr.harmonyMode),
                      }))
                    }}
                    title="Re-extract fresh palette"
                    className="p-1 rounded cursor-pointer"
                    style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                  >
                    <Sparkles className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {gradient.swatches.map((sw) => (
                  <div
                    key={sw.role}
                    className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-md"
                    style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <label
                        className="relative w-5 h-5 rounded shrink-0 cursor-pointer overflow-hidden"
                        style={{
                          background: sw.hex,
                          border: '1px solid rgba(128,128,128,0.35)',
                        }}
                      >
                        <input
                          type="color"
                          value={sw.hex}
                          onChange={(e) =>
                            setGradient((curr) => ({
                              ...curr,
                              swatches: curr.swatches.map((item) =>
                                item.role === sw.role
                                  ? { ...item, hex: e.target.value.toUpperCase() }
                                  : item
                              ),
                            }))
                          }
                          className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                        />
                      </label>
                      <div className="min-w-0">
                        <div className="text-[10px] font-medium truncate">{sw.label}</div>
                        <div className="font-mono-num text-[9px]" style={{ color: 'var(--text-muted)' }}>
                          {sw.hex}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setGradient((curr) => ({
                          ...curr,
                          swatches: curr.swatches.map((item) =>
                            item.role === sw.role ? { ...item, locked: !item.locked } : item
                          ),
                        }))
                      }
                      className="p-1 cursor-pointer"
                      style={{ color: sw.locked ? 'var(--text-primary)' : 'var(--text-muted)' }}
                    >
                      {sw.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    </button>
                  </div>
                ))}
              </div>
            </section>

            {/* Style Presets */}
            <section className="space-y-1.5">
              <span className="text-[11px] font-medium">Styles</span>
              <div className="grid grid-cols-2 gap-1.5">
                {GRADIENT_PRESETS.map((p) => {
                  const active = gradient.preset === p.id
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectPreset(p.id)}
                      className="text-left rounded-md overflow-hidden cursor-pointer"
                      style={{
                        background: 'var(--bg-elevated)',
                        border: active
                          ? '1.5px solid var(--text-primary)'
                          : '1px solid var(--border)',
                      }}
                    >
                      <img
                        src={presetThumbs[p.id]}
                        alt={p.name}
                        className="w-full aspect-[16/9] object-cover block"
                      />
                      <div className="px-2 py-1 text-[10px] font-medium truncate">{p.name}</div>
                    </button>
                  )
                })}
              </div>
            </section>

            {/* Orientation & Mood */}
            <section className="space-y-2.5 pt-1" style={{ borderTop: '1px solid var(--border)' }}>
              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] font-medium">Orientation & mood</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleFlip('h')}
                    className="p-1 rounded cursor-pointer"
                    style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                    title="Flip horizontally"
                  >
                    <FlipHorizontal2 className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleFlip('v')}
                    className="p-1 rounded cursor-pointer"
                    style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                    title="Flip vertically"
                  >
                    <FlipVertical2 className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={handleRotate90}
                    className="p-1 rounded cursor-pointer"
                    style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                    title="Rotate 90°"
                  >
                    <RotateCw className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <SliderRow
                label="Spread"
                valueDisplay={`${Math.round(gradient.spread * 100)}%`}
                min={0.4}
                max={1.7}
                step={0.02}
                value={gradient.spread}
                onChange={(spread) => setGradient((c) => ({ ...c, spread }))}
              />
              <SliderRow
                label="Smoothness"
                valueDisplay={`${Math.round(gradient.smoothness * 100)}%`}
                min={0.35}
                max={1.6}
                step={0.02}
                value={gradient.smoothness}
                onChange={(smoothness) => setGradient((c) => ({ ...c, smoothness }))}
              />
              <SliderRow
                label="Vibrance"
                valueDisplay={`${gradient.vibrance >= 0 ? '+' : ''}${Math.round(gradient.vibrance * 100)}%`}
                min={-0.4}
                max={0.45}
                step={0.02}
                value={gradient.vibrance}
                onChange={(vibrance) => setGradient((c) => ({ ...c, vibrance }))}
              />
              <SliderRow
                label="Brightness"
                valueDisplay={`${gradient.brightness >= 0 ? '+' : ''}${Math.round(gradient.brightness * 100)}%`}
                min={-0.2}
                max={0.2}
                step={0.01}
                value={gradient.brightness}
                onChange={(brightness) => setGradient((c) => ({ ...c, brightness }))}
              />
              <SliderRow
                label="Film grain"
                valueDisplay={`${Math.round(gradient.grain * 1000)}`}
                min={0}
                max={0.12}
                step={0.004}
                value={gradient.grain}
                onChange={(grain) => setGradient((c) => ({ ...c, grain }))}
              />
            </section>
          </>
        ) : (
          <>
            {/* Aspect Ratio */}
            <section className="space-y-1.5">
              <span className="text-[11px] font-medium">Aspect ratio</span>
              <div className="grid grid-cols-3 gap-1">
                {ASPECT_RATIOS.map((ar) => (
                  <button
                    key={ar.id}
                    type="button"
                    onClick={() => setFrame((c) => ({ ...c, aspectRatio: ar.id }))}
                    className="py-1 rounded text-[11px] font-medium cursor-pointer"
                    style={{
                      background:
                        frame.aspectRatio === ar.id ? 'var(--text-primary)' : 'var(--bg-elevated)',
                      color:
                        frame.aspectRatio === ar.id ? 'var(--bg-panel)' : 'var(--text-secondary)',
                      border:
                        frame.aspectRatio === ar.id
                          ? '1px solid transparent'
                          : '1px solid var(--border)',
                    }}
                  >
                    {ar.label}
                  </button>
                ))}
              </div>
            </section>

            {/* Bezel */}
            <section className="space-y-1.5">
              <span className="text-[11px] font-medium">Window bezel</span>
              <div className="grid grid-cols-4 gap-1">
                {BEZEL_STYLES.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setFrame((c) => ({ ...c, bezel: b.id }))}
                    className="py-1 rounded text-[11px] font-medium cursor-pointer"
                    style={{
                      background:
                        frame.bezel === b.id ? 'var(--text-primary)' : 'var(--bg-elevated)',
                      color: frame.bezel === b.id ? 'var(--bg-panel)' : 'var(--text-secondary)',
                      border:
                        frame.bezel === b.id
                          ? '1px solid transparent'
                          : '1px solid var(--border)',
                    }}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </section>

            {/* Dimensions & Radii */}
            <section className="space-y-2.5 pt-1" style={{ borderTop: '1px solid var(--border)' }}>
              <SliderRow
                label="Padding"
                valueDisplay={`${frame.padding} px`}
                min={0}
                max={220}
                step={4}
                value={frame.padding}
                onChange={(padding) => setFrame((c) => ({ ...c, padding }))}
              />
              <SliderRow
                label="Frame radius"
                valueDisplay={`${frame.outerRadius} px`}
                min={0}
                max={96}
                step={2}
                value={frame.outerRadius}
                onChange={(outerRadius) => setFrame((c) => ({ ...c, outerRadius }))}
              />
              <SliderRow
                label="Media radius"
                valueDisplay={`${frame.radius} px`}
                min={0}
                max={42}
                step={1}
                value={frame.radius}
                onChange={(radius) => setFrame((c) => ({ ...c, radius }))}
              />

              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Position
                </span>
                <div
                  className="grid grid-cols-3 gap-0.5 p-1 rounded-md"
                  style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
                >
                  {ALIGNMENTS.map((pos) => (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => setFrame((c) => ({ ...c, alignment: pos }))}
                      className="w-5 h-5 rounded flex items-center justify-center cursor-pointer"
                      style={{
                        background: frame.alignment === pos ? 'var(--bg-active)' : 'transparent',
                      }}
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{
                          background:
                            frame.alignment === pos ? 'var(--text-primary)' : 'var(--text-muted)',
                        }}
                      />
                    </button>
                  ))}
                </div>
              </div>

              <SliderRow
                label="Drop shadow"
                valueDisplay={`${Math.round(frame.shadow * 100)}%`}
                min={0}
                max={1}
                step={0.02}
                value={frame.shadow}
                onChange={(shadow) => setFrame((c) => ({ ...c, shadow }))}
              />
              <SliderRow
                label="Ambient glow"
                valueDisplay={`${Math.round(frame.ambientGlow * 100)}%`}
                min={0}
                max={1}
                step={0.02}
                value={frame.ambientGlow}
                onChange={(ambientGlow) => setFrame((c) => ({ ...c, ambientGlow }))}
              />
            </section>
          </>
        )}
      </div>

      {/* Sticky Footer Action Bar */}
      <div
        className="px-3 py-2.5 shrink-0 space-y-1.5"
        style={{ borderTop: '1px solid var(--border)', background: 'var(--bg-panel)' }}
      >
        {toast && (
          <div
            className="flex items-center gap-1.5 text-[11px] font-medium px-2 py-1 rounded"
            style={{ background: 'var(--bg-elevated)', color: 'var(--text-primary)' }}
          >
            <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="truncate">{toast}</span>
          </div>
        )}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={applying}
            onClick={() => handleApply('backdrop-only')}
            className="flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg text-[11px] font-medium cursor-pointer disabled:opacity-50"
            style={{
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border)',
              color: 'var(--text-primary)',
            }}
            title="Insert standalone editable gradient frame"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Backdrop</span>
          </button>
          <button
            type="button"
            disabled={applying}
            onClick={() => handleApply(selection.hasSelection ? 'wrap' : 'backdrop-only')}
            className="flex-1 py-2 px-3 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
            style={{ background: 'var(--accent-bg)', color: 'var(--accent-fg)' }}
          >
            {applying
              ? 'Applying...'
              : selection.isExistingFraming
                ? 'Update Frame'
                : selection.hasSelection
                  ? 'Wrap Selection'
                  : 'Insert Gradient Frame'}
          </button>
        </div>
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <FigmaPluginApp />
  </React.StrictMode>
)
