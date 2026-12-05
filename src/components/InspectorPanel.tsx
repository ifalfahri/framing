import React, { useMemo, useState } from 'react'
import {
  Bookmark,
  FlipHorizontal2,
  FlipVertical2,
  Lock,
  Pipette,
  RotateCcw,
  RotateCw,
  Shuffle,
  Sparkles,
  Trash2,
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
  SavedPreset,
} from '../types/studio'
import { getGradientEngine } from '../engine/gradientRenderer'
import { computeHarmonyScore, computePresetFocalPoints } from '../engine/harmonizer'
import {
  ASPECT_RATIOS,
  BEZEL_STYLES,
  GRADIENT_PRESETS,
  HARMONY_MODES,
} from '../engine/presets'

interface InspectorPanelProps {
  gradient: GradientConfig
  frame: FrameConfig
  analysis: ImageAnalysis | null
  eyedropperRole: ColorRole | null
  savedPresets: SavedPreset[]
  onChangeHarmonyMode: (mode: HarmonyMode) => void
  onToggleEdgeAware: () => void
  onSelectPreset: (preset: GradientPresetId) => void
  onUpdateSwatch: (role: ColorRole, hex: string) => void
  onToggleLockSwatch: (role: ColorRole) => void
  onStartEyedropper: (role: ColorRole) => void
  onShuffleSwatches: () => void
  onReextractPalette: () => void
  onFlipPoints: (axis: 'h' | 'v') => void
  onRotatePoints90: () => void
  onUpdateGradient: (patch: Partial<GradientConfig>) => void
  onUpdateFrame: (patch: Partial<FrameConfig>) => void
  onResetFrame: () => void
  onSavePreset: (name: string, keepColors: boolean) => void
  onApplySavedPreset: (preset: SavedPreset) => void
  onDeleteSavedPreset: (id: string) => void
}

type TabId = 'gradient' | 'frame' | 'saved'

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

const SliderRow: React.FC<{
  label: string
  valueDisplay: string
  min: number
  max: number
  step: number
  value: number
  onChange: (v: number) => void
}> = ({ label, valueDisplay, min, max, step, value, onChange }) => (
  <div className="space-y-1.5">
    <div className="flex items-center justify-between text-xs">
      <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
      <span className="font-mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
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

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  gradient,
  frame,
  analysis,
  eyedropperRole,
  savedPresets,
  onChangeHarmonyMode,
  onToggleEdgeAware,
  onSelectPreset,
  onUpdateSwatch,
  onToggleLockSwatch,
  onStartEyedropper,
  onShuffleSwatches,
  onReextractPalette,
  onFlipPoints,
  onRotatePoints90,
  onUpdateGradient,
  onUpdateFrame,
  onResetFrame,
  onSavePreset,
  onApplySavedPreset,
  onDeleteSavedPreset,
}) => {
  const [tab, setTab] = useState<TabId>('gradient')
  const [presetName, setPresetName] = useState('')
  const [keepColors, setKeepColors] = useState(false)

  const harmonyVerdict = useMemo(() => {
    if (!analysis) return null
    return computeHarmonyScore(analysis.corners, gradient.swatches)
  }, [analysis, gradient.swatches])

  // Generate live mini thumbnails for all 7 adaptive presets using current swatches
  const presetThumbs = useMemo(() => {
    const engine = getGradientEngine()
    const map: Record<string, string> = {}
    for (const p of GRADIENT_PRESETS) {
      const { points, angle } = computePresetFocalPoints(
        p.id,
        analysis?.corners,
        gradient.edgeAware
      )
      const cfg: GradientConfig = {
        ...gradient,
        preset: p.id,
        points,
        angle,
        spread: p.defaultSpread,
        smoothness: p.defaultSmoothness,
        grain: 0.015,
      }
      map[p.id] = engine.renderToDataUrl(cfg, 148, 96)
    }
    return map
  }, [
    gradient.swatches,
    gradient.vibrance,
    gradient.brightness,
    gradient.edgeAware,
    analysis?.corners,
  ])

  const handleSaveSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!presetName.trim()) return
    onSavePreset(presetName, keepColors)
    setPresetName('')
  }

  return (
    <aside
      className="w-full md:w-[324px] shrink-0 flex flex-col h-[46vh] md:h-full overflow-hidden"
      style={{
        background: 'var(--bg-panel)',
        borderLeft: '1px solid var(--border)',
        borderTop: '1px solid var(--border)',
      }}
    >
      {/* Inspector Tab Switcher */}
      <div
        className="p-2.5 shrink-0"
        style={{ borderBottom: '1px solid var(--border)' }}
      >
        <div
          className="grid grid-cols-3 p-0.5 rounded-lg"
          style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
        >
          {(
            [
              { id: 'gradient', label: 'Gradient' },
              { id: 'frame', label: 'Frame' },
              { id: 'saved', label: `Saved${savedPresets.length ? ` (${savedPresets.length})` : ''}` },
            ] as const
          ).map((item) => {
            const active = tab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className="py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer"
                style={{
                  background: active ? 'var(--bg-active)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                {item.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 overflow-y-auto studio-scroll p-4 space-y-5">
        {tab === 'gradient' && (
          <>
            {/* Section: Harmony Engine */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                  Color harmony
                </h2>
                <button
                  type="button"
                  onClick={onToggleEdgeAware}
                  className="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium cursor-pointer transition-colors"
                  style={{
                    background: gradient.edgeAware ? 'var(--bg-active)' : 'var(--bg-elevated)',
                    color: gradient.edgeAware ? 'var(--text-primary)' : 'var(--text-muted)',
                    border: '1px solid var(--border)',
                  }}
                  title="Automatically places the dark anchor behind your image's brightest edge"
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{
                      background: gradient.edgeAware ? '#34d399' : 'var(--text-muted)',
                    }}
                  />
                  <span>Edge-aware</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {HARMONY_MODES.map((m) => {
                  const active = gradient.harmonyMode === m.id
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onChangeHarmonyMode(m.id)}
                      title={m.hint}
                      className="flex-auto py-1.5 px-2.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors text-center whitespace-nowrap"
                      style={{
                        background: active ? 'var(--accent-bg)' : 'var(--bg-elevated)',
                        color: active ? 'var(--accent-fg)' : 'var(--text-secondary)',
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
                  className="px-2.5 py-2 rounded-lg text-[11px] flex flex-col gap-0.5"
                  style={{
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                    {harmonyVerdict.label}
                  </span>
                  <span style={{ color: 'var(--text-muted)' }}>{harmonyVerdict.detail}</span>
                </div>
              )}
            </section>

            {/* Section: Palette Swatches */}
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                  Extracted palette
                </h2>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={onShuffleSwatches}
                    title="Shuffle unlocked color roles"
                    className="p-1.5 rounded-md cursor-pointer transition-colors"
                    style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={onReextractPalette}
                    title="Re-extract fresh harmonized colors from media"
                    className="p-1.5 rounded-md cursor-pointer transition-colors"
                    style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                {gradient.swatches.map((sw) => {
                  const isPicking = eyedropperRole === sw.role
                  return (
                    <div
                      key={sw.role}
                      className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg"
                      style={{
                        background: 'var(--bg-elevated)',
                        border: isPicking
                          ? '1px solid var(--text-primary)'
                          : '1px solid var(--border)',
                      }}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <label
                          className="relative w-6 h-6 rounded-md shrink-0 cursor-pointer overflow-hidden"
                          style={{
                            background: sw.hex,
                            border: '1px solid rgba(128,128,128,0.35)',
                          }}
                          title={`Pick custom ${sw.label} color`}
                        >
                          <input
                            type="color"
                            value={sw.hex}
                            onChange={(e) => onUpdateSwatch(sw.role, e.target.value.toUpperCase())}
                            className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                          />
                        </label>
                        <div className="min-w-0">
                          <div
                            className="text-[11px] font-medium leading-tight truncate"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {sw.label}
                          </div>
                          <div
                            className="font-mono-num text-[10px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {sw.hex}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onStartEyedropper(sw.role)}
                          title="Sample color from canvas"
                          className="p-1.5 rounded-md cursor-pointer transition-colors"
                          style={{
                            background: isPicking ? 'var(--bg-active)' : 'transparent',
                            color: isPicking ? 'var(--text-primary)' : 'var(--text-muted)',
                          }}
                        >
                          <Pipette className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleLockSwatch(sw.role)}
                          title={sw.locked ? 'Unlock swatch' : 'Lock swatch'}
                          className="p-1.5 rounded-md cursor-pointer transition-colors"
                          style={{
                            color: sw.locked ? 'var(--text-primary)' : 'var(--text-muted)',
                          }}
                        >
                          {sw.locked ? (
                            <Lock className="w-3.5 h-3.5" />
                          ) : (
                            <Unlock className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>

            {/* Section: Adaptive Gradient Styles */}
            <section className="space-y-2.5">
              <h2 className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                Style presets
              </h2>
              <div className="grid grid-cols-2 gap-2">
                {GRADIENT_PRESETS.map((p) => {
                  const active = gradient.preset === p.id
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onSelectPreset(p.id)}
                      className="group text-left rounded-lg overflow-hidden cursor-pointer transition-all"
                      style={{
                        background: 'var(--bg-elevated)',
                        border: active
                          ? '1.5px solid var(--text-primary)'
                          : '1px solid var(--border)',
                      }}
                    >
                      <div className="w-full aspect-[16/10] overflow-hidden relative">
                        <img
                          src={presetThumbs[p.id]}
                          alt={p.name}
                          className="w-full h-full object-cover block"
                        />
                      </div>
                      <div className="px-2 py-1.5">
                        <div
                          className="text-[11px] font-medium truncate"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {p.name}
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>
            </section>

            {/* Section: Geometry & Mood */}
            <section className="space-y-3.5 pt-1" style={{ borderTop: '1px solid var(--border)' }}>
              <div className="flex items-center justify-between pt-2">
                <h2 className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                  Orientation & mood
                </h2>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onFlipPoints('h')}
                    title="Flip horizontally"
                    className="p-1.5 rounded-md cursor-pointer"
                    style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onFlipPoints('v')}
                    title="Flip vertically"
                    className="p-1.5 rounded-md cursor-pointer"
                    style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                  >
                    <FlipVertical2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={onRotatePoints90}
                    title="Rotate 90°"
                    className="p-1.5 rounded-md cursor-pointer"
                    style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                  >
                    <RotateCw className="w-3.5 h-3.5" />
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
                onChange={(spread) => onUpdateGradient({ spread })}
              />
              <SliderRow
                label="Smoothness"
                valueDisplay={`${Math.round(gradient.smoothness * 100)}%`}
                min={0.35}
                max={1.6}
                step={0.02}
                value={gradient.smoothness}
                onChange={(smoothness) => onUpdateGradient({ smoothness })}
              />
              <SliderRow
                label="Vibrance"
                valueDisplay={`${gradient.vibrance >= 0 ? '+' : ''}${Math.round(gradient.vibrance * 100)}%`}
                min={-0.4}
                max={0.45}
                step={0.02}
                value={gradient.vibrance}
                onChange={(vibrance) => onUpdateGradient({ vibrance })}
              />
              <SliderRow
                label="Brightness"
                valueDisplay={`${gradient.brightness >= 0 ? '+' : ''}${Math.round(gradient.brightness * 100)}%`}
                min={-0.2}
                max={0.2}
                step={0.01}
                value={gradient.brightness}
                onChange={(brightness) => onUpdateGradient({ brightness })}
              />
              <SliderRow
                label="Film grain"
                valueDisplay={`${Math.round(gradient.grain * 1000)}`}
                min={0}
                max={0.12}
                step={0.004}
                value={gradient.grain}
                onChange={(grain) => onUpdateGradient({ grain })}
              />
            </section>
          </>
        )}

        {tab === 'frame' && (
          <>
            {/* Aspect Ratio */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                  Aspect ratio
                </h2>
                <button
                  type="button"
                  onClick={onResetFrame}
                  className="flex items-center gap-1 text-[11px] cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {ASPECT_RATIOS.map((ar) => {
                  const active = frame.aspectRatio === ar.id
                  return (
                    <button
                      key={ar.id}
                      type="button"
                      onClick={() => onUpdateFrame({ aspectRatio: ar.id })}
                      className="py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors"
                      style={{
                        background: active ? 'var(--accent-bg)' : 'var(--bg-elevated)',
                        color: active ? 'var(--accent-fg)' : 'var(--text-secondary)',
                        border: active ? '1px solid transparent' : '1px solid var(--border)',
                      }}
                    >
                      {ar.label}
                    </button>
                  )
                })}
              </div>
            </section>

            {/* Bezel Style */}
            <section className="space-y-2.5">
              <h2 className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                Window bezel
              </h2>
              <div className="grid grid-cols-4 gap-1.5">
                {BEZEL_STYLES.map((b) => {
                  const active = frame.bezel === b.id
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => onUpdateFrame({ bezel: b.id })}
                      className="py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors"
                      style={{
                        background: active ? 'var(--accent-bg)' : 'var(--bg-elevated)',
                        color: active ? 'var(--accent-fg)' : 'var(--text-secondary)',
                        border: active ? '1px solid transparent' : '1px solid var(--border)',
                      }}
                    >
                      {b.label}
                    </button>
                  )
                })}
              </div>
            </section>

            {/* Layout Sliders */}
            <section className="space-y-3.5 pt-2" style={{ borderTop: '1px solid var(--border)' }}>
              <SliderRow
                label="Padding"
                valueDisplay={`${frame.padding} px`}
                min={0}
                max={220}
                step={4}
                value={frame.padding}
                onChange={(padding) => onUpdateFrame({ padding })}
              />
              <SliderRow
                label="Media scale"
                valueDisplay={`${Math.round(frame.scale * 100)}%`}
                min={0.65}
                max={1.15}
                step={0.01}
                value={frame.scale}
                onChange={(scale) => onUpdateFrame({ scale })}
              />
              <SliderRow
                label="Frame radius"
                valueDisplay={`${frame.outerRadius} px`}
                min={0}
                max={96}
                step={2}
                value={frame.outerRadius}
                onChange={(outerRadius) => onUpdateFrame({ outerRadius })}
              />
              <SliderRow
                label="Media radius"
                valueDisplay={`${frame.radius} px`}
                min={0}
                max={42}
                step={1}
                value={frame.radius}
                onChange={(radius) => onUpdateFrame({ radius })}
              />

              {/* 9-point alignment grid */}
              <div className="flex items-center justify-between pt-1">
                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Position
                </span>
                <div
                  className="grid grid-cols-3 gap-1 p-1.5 rounded-lg"
                  style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
                >
                  {ALIGNMENTS.map((pos) => {
                    const active = frame.alignment === pos
                    return (
                      <button
                        key={pos}
                        type="button"
                        aria-label={`Align ${pos}`}
                        onClick={() => onUpdateFrame({ alignment: pos })}
                        className="w-5 h-5 rounded flex items-center justify-center cursor-pointer"
                        style={{
                          background: active ? 'var(--bg-active)' : 'transparent',
                        }}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{
                            background: active ? 'var(--text-primary)' : 'var(--text-muted)',
                          }}
                        />
                      </button>
                    )
                  })}
                </div>
              </div>
            </section>

            {/* Shadow, Glow, 3D Tilt */}
            <section className="space-y-3.5 pt-2" style={{ borderTop: '1px solid var(--border)' }}>
              <SliderRow
                label="Drop shadow"
                valueDisplay={`${Math.round(frame.shadow * 100)}%`}
                min={0}
                max={1}
                step={0.02}
                value={frame.shadow}
                onChange={(shadow) => onUpdateFrame({ shadow })}
              />
              <SliderRow
                label="Ambient glow"
                valueDisplay={`${Math.round(frame.ambientGlow * 100)}%`}
                min={0}
                max={1}
                step={0.02}
                value={frame.ambientGlow}
                onChange={(ambientGlow) => onUpdateFrame({ ambientGlow })}
              />

              <div className="flex items-center justify-between pt-1">
                <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                  3D perspective tilt
                </span>
                {(frame.tiltX !== 0 || frame.tiltY !== 0) && (
                  <button
                    type="button"
                    onClick={() => onUpdateFrame({ tiltX: 0, tiltY: 0 })}
                    className="text-[11px] cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Flatten
                  </button>
                )}
              </div>
              <SliderRow
                label="Tilt vertical (X)"
                valueDisplay={`${frame.tiltX}°`}
                min={-16}
                max={16}
                step={1}
                value={frame.tiltX}
                onChange={(tiltX) => onUpdateFrame({ tiltX })}
              />
              <SliderRow
                label="Tilt horizontal (Y)"
                valueDisplay={`${frame.tiltY}°`}
                min={-16}
                max={16}
                step={1}
                value={frame.tiltY}
                onChange={(tiltY) => onUpdateFrame({ tiltY })}
              />
            </section>
          </>
        )}

        {tab === 'saved' && (
          <section className="space-y-4">
            <form onSubmit={handleSaveSubmit} className="space-y-2.5">
              <label className="block text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                Save current studio setup
              </label>
              <input
                type="text"
                placeholder="e.g. Dribbble Orbital Shot"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg text-xs"
                style={{
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-primary)',
                }}
              />
              <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
                <input
                  type="checkbox"
                  checked={keepColors}
                  onChange={(e) => setKeepColors(e.target.checked)}
                />
                <span>Pin exact palette colors (otherwise adapt to each image)</span>
              </label>
              <button
                type="submit"
                disabled={!presetName.trim()}
                className="w-full py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
                style={{
                  background: 'var(--accent-bg)',
                  color: 'var(--accent-fg)',
                }}
              >
                <Bookmark className="w-3.5 h-3.5" />
                <span>Save preset</span>
              </button>
            </form>

            <div className="space-y-2 pt-2" style={{ borderTop: '1px solid var(--border)' }}>
              <h3 className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                Your presets
              </h3>
              {savedPresets.length === 0 ? (
                <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  No saved presets yet. Save your favorite gradient style, bezel, and padding combo to reuse on future screenshots and videos.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {savedPresets.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg"
                      style={{
                        background: 'var(--bg-elevated)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => onApplySavedPreset(item)}
                        className="flex-1 text-left cursor-pointer min-w-0"
                      >
                        <div className="text-xs font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                          {item.name}
                        </div>
                        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {item.gradient.preset} · {item.frame.aspectRatio} · {item.frame.bezel}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSavedPreset(item.id)}
                        aria-label={`Delete ${item.name}`}
                        className="p-1.5 rounded-md cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    </aside>
  )
}
