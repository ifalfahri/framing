import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  ColorRole,
  FrameConfig,
  GradientConfig,
  GradientPresetId,
  HarmonyMode,
  ImageAnalysis,
  MediaSource,
  SavedPreset,
} from './types/studio'
import { computeCompositeLayout } from './engine/compositor'
import { copyImageToClipboard } from './engine/exporter'
import {
  analyzeMediaElement,
  computePresetFocalPoints,
  synthesizeHarmonizedPalette,
} from './engine/harmonizer'
import {
  DEFAULT_FRAME_CONFIG,
  GRADIENT_PRESETS,
  INITIAL_GRADIENT_CONFIG,
} from './engine/presets'
import {
  createSavedPreset,
  loadSavedPresets,
  persistSavedPresets,
} from './engine/presetStorage'
import { getBuiltInSamples } from './engine/samples'
import { CodeModal } from './components/CodeModal'
import { ExportModal } from './components/ExportModal'
import { InspectorPanel } from './components/InspectorPanel'
import { StudioStage } from './components/StudioStage'
import { TopBar } from './components/TopBar'

function getInitialTheme(): 'dark' | 'light' {
  try {
    const saved = localStorage.getItem('framing-color-scheme')
    if (saved === 'light') return 'light'
    if (saved === 'dark') return 'dark'
  } catch {
    // ignore
  }
  const meta = document.querySelector('meta[name="color-scheme"]')?.getAttribute('content')
  return meta === 'light' ? 'light' : 'dark'
}

export function App() {
  const samples = useMemo(() => getBuiltInSamples(), [])

  const [theme, setTheme] = useState<'dark' | 'light'>(getInitialTheme)
  const [mediaSource, setMediaSource] = useState<MediaSource>(samples[0])
  const [mediaEl, setMediaEl] = useState<HTMLImageElement | HTMLVideoElement | null>(null)
  const [analysis, setAnalysis] = useState<ImageAnalysis | null>(null)

  const [gradient, setGradient] = useState<GradientConfig>(INITIAL_GRADIENT_CONFIG)
  const [frame, setFrame] = useState<FrameConfig>(DEFAULT_FRAME_CONFIG)

  const [showHandles, setShowHandles] = useState(false)
  const [hideMedia, setHideMedia] = useState(false)
  const [eyedropperRole, setEyedropperRole] = useState<ColorRole | null>(null)

  const [codeModalOpen, setCodeModalOpen] = useState(false)
  const [exportModalOpen, setExportModalOpen] = useState(false)
  const [copiedState, setCopiedState] = useState<'idle' | 'copying' | 'copied'>('idle')
  const [savedPresets, setSavedPresets] = useState<SavedPreset[]>(() => loadSavedPresets())

  const objectUrlRef = useRef<string | null>(null)
  const gradientRef = useRef(gradient)
  gradientRef.current = gradient

  // Apply theme to <meta name="color-scheme"> cleanly
  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark'
      const meta = document.querySelector('meta[name="color-scheme"]')
      if (meta) meta.setAttribute('content', next)
      try {
        localStorage.setItem('framing-color-scheme', next)
      } catch {
        // ignore
      }
      return next
    })
  }, [])

  // Run perceptual analysis + harmonization on a loaded media element
  const runHarmonization = useCallback(
    (el: HTMLImageElement | HTMLVideoElement, preserveLocked = true) => {
      const result = analyzeMediaElement(el)
      setAnalysis(result)
      setGradient((curr) => {
        const swatches = synthesizeHarmonizedPalette(
          result,
          curr.harmonyMode,
          preserveLocked ? curr.swatches : undefined
        )
        const { points, angle } = computePresetFocalPoints(
          curr.preset,
          result.corners,
          curr.edgeAware
        )
        return {
          ...curr,
          swatches,
          points,
          angle,
        }
      })
    },
    []
  )

  // Load media element whenever mediaSource changes
  useEffect(() => {
    let cancelled = false

    if (mediaSource.kind === 'image') {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => {
        if (cancelled) return
        setMediaEl(img)
        if (img.naturalWidth && img.naturalHeight) {
          setMediaSource((prev) =>
            prev.id === mediaSource.id &&
            (prev.width !== img.naturalWidth || prev.height !== img.naturalHeight)
              ? { ...prev, width: img.naturalWidth, height: img.naturalHeight }
              : prev
          )
        }
        runHarmonization(img, true)
      }
      img.src = mediaSource.url
    } else {
      const video = document.createElement('video')
      video.src = mediaSource.url
      video.loop = true
      video.muted = true
      video.playsInline = true
      video.crossOrigin = 'anonymous'

      const onLoadedData = () => {
        if (cancelled) return
        setMediaEl(video)
        if (video.videoWidth && video.videoHeight) {
          setMediaSource((prev) =>
            prev.id === mediaSource.id
              ? {
                  ...prev,
                  width: video.videoWidth,
                  height: video.videoHeight,
                  duration: video.duration,
                }
              : prev
          )
        }
        runHarmonization(video, true)
        video.play().catch(() => {})
      }

      video.addEventListener('loadeddata', onLoadedData, { once: true })
      video.load()

      return () => {
        cancelled = true
        video.pause()
        video.src = ''
      }
    }

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaSource.id, mediaSource.url, mediaSource.kind])

  // Upload image or video file
  const handleFileUpload = useCallback((file: File) => {
    const isVideo = file.type.startsWith('video/')
    const isImage = file.type.startsWith('image/')
    if (!isVideo && !isImage) return

    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current)
    }
    const url = URL.createObjectURL(file)
    objectUrlRef.current = url

    setMediaSource({
      id: `upload-${Date.now()}`,
      name: file.name || (isVideo ? 'Uploaded video' : 'Pasted image'),
      kind: isVideo ? 'video' : 'image',
      url,
      width: 1280,
      height: 800,
    })
  }, [])

  // Global Cmd/Ctrl+V clipboard paste & Esc key
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items
      if (!items) return
      for (const item of items) {
        if (item.type.startsWith('image/') || item.type.startsWith('video/')) {
          const file = item.getAsFile()
          if (file) {
            e.preventDefault()
            handleFileUpload(file)
            return
          }
        }
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && eyedropperRole) {
        setEyedropperRole(null)
      }
    }
    window.addEventListener('paste', onPaste)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('paste', onPaste)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [handleFileUpload, eyedropperRole])

  // Inspector Handlers
  const handleChangeHarmonyMode = (harmonyMode: HarmonyMode) => {
    setGradient((curr) => {
      if (!analysis) return { ...curr, harmonyMode }
      const swatches = synthesizeHarmonizedPalette(analysis, harmonyMode, curr.swatches)
      return { ...curr, harmonyMode, swatches }
    })
  }

  const handleToggleEdgeAware = () => {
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

  const handleUpdateSwatch = (role: ColorRole, hex: string) => {
    setGradient((curr) => ({
      ...curr,
      swatches: curr.swatches.map((s) => (s.role === role ? { ...s, hex } : s)),
    }))
  }

  const handleToggleLockSwatch = (role: ColorRole) => {
    setGradient((curr) => ({
      ...curr,
      swatches: curr.swatches.map((s) =>
        s.role === role ? { ...s, locked: !s.locked } : s
      ),
    }))
  }

  const handleShuffleSwatches = () => {
    setGradient((curr) => {
      const unlockedIndices = curr.swatches
        .map((s, i) => (s.locked ? -1 : i))
        .filter((i) => i >= 0)
      if (unlockedIndices.length < 2) return curr

      const unlockedHexes = unlockedIndices.map((i) => curr.swatches[i].hex)
      // Rotate hexes deterministically + visibly by 1 slot
      const rotated = [...unlockedHexes.slice(1), unlockedHexes[0]]
      const next = curr.swatches.map((s) => ({ ...s }))
      unlockedIndices.forEach((idx, j) => {
        next[idx].hex = rotated[j]
      })
      return { ...curr, swatches: next }
    })
  }

  const handleReextractPalette = () => {
    if (!mediaEl) return
    runHarmonization(mediaEl, false)
  }

  const handleFlipPoints = (axis: 'h' | 'v') => {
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

  const handleRotatePoints90 = () => {
    setGradient((curr) => ({
      ...curr,
      points: curr.points.map((pt) => ({
        ...pt,
        x: 1 - pt.y,
        y: pt.x,
      })),
      angle: (curr.angle + 90) % 360,
    }))
  }

  const handleMoveFocalPoint = useCallback((role: ColorRole, x: number, y: number) => {
    setGradient((curr) => ({
      ...curr,
      points: curr.points.map((pt) => (pt.role === role ? { ...pt, x, y } : pt)),
    }))
  }, [])

  const handleQuickCopy = async () => {
    setCopiedState('copying')
    try {
      await copyImageToClipboard({
        mediaSource,
        mediaEl,
        gradient: gradientRef.current,
        frame,
        isDarkMedia: analysis?.corners.isDarkMedia ?? false,
        scale: 2,
        gradientOnly: hideMedia,
      })
      setCopiedState('copied')
      setTimeout(() => setCopiedState('idle'), 1800)
    } catch {
      setCopiedState('idle')
    }
  }

  const handleSavePreset = (name: string, keepColors: boolean) => {
    const entry = createSavedPreset(name, gradient, frame, keepColors)
    setSavedPresets((prev) => {
      const next = [entry, ...prev]
      persistSavedPresets(next)
      return next
    })
  }

  const handleApplySavedPreset = (preset: SavedPreset) => {
    setFrame({ ...DEFAULT_FRAME_CONFIG, ...preset.frame })
    setGradient((curr) => {
      const nextSwatches =
        preset.gradient.keepColors && preset.gradient.swatches
          ? preset.gradient.swatches.map((s) => ({ ...s }))
          : analysis
            ? synthesizeHarmonizedPalette(analysis, preset.gradient.harmonyMode)
            : curr.swatches

      return {
        ...curr,
        preset: preset.gradient.preset,
        harmonyMode: preset.gradient.harmonyMode,
        edgeAware: preset.gradient.edgeAware,
        points: preset.gradient.points.map((p) => ({ ...p })),
        angle: preset.gradient.angle,
        spread: preset.gradient.spread,
        smoothness: preset.gradient.smoothness,
        vibrance: preset.gradient.vibrance,
        brightness: preset.gradient.brightness,
        grain: preset.gradient.grain,
        swatches: nextSwatches,
      }
    })
  }

  const handleDeleteSavedPreset = (id: string) => {
    setSavedPresets((prev) => {
      const next = prev.filter((p) => p.id !== id)
      persistSavedPresets(next)
      return next
    })
  }

  const layoutDims = computeCompositeLayout(mediaSource.width, mediaSource.height, frame, 1600)

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden">
      <TopBar
        samples={samples}
        activeMediaId={mediaSource.id}
        onSelectSample={(s) => setMediaSource(s)}
        onUploadFile={handleFileUpload}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenCode={() => setCodeModalOpen(true)}
        onOpenExport={() => setExportModalOpen(true)}
        onQuickCopy={handleQuickCopy}
        copiedState={copiedState}
      />

      <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
        <StudioStage
          mediaSource={mediaSource}
          mediaEl={mediaEl}
          analysis={analysis}
          gradient={gradient}
          frame={frame}
          showHandles={showHandles}
          onToggleHandles={() => setShowHandles((v) => !v)}
          hideMedia={hideMedia}
          onToggleHideMedia={() => setHideMedia((v) => !v)}
          eyedropperRole={eyedropperRole}
          onEyedropperPick={(role, hex) => {
            handleUpdateSwatch(role, hex)
            setEyedropperRole(null)
          }}
          onCancelEyedropper={() => setEyedropperRole(null)}
          onMoveFocalPoint={handleMoveFocalPoint}
          onFileUpload={handleFileUpload}
          onResampleVideoFrame={() => {
            if (mediaEl) runHarmonization(mediaEl, true)
          }}
        />

        <InspectorPanel
          gradient={gradient}
          frame={frame}
          analysis={analysis}
          eyedropperRole={eyedropperRole}
          savedPresets={savedPresets}
          onChangeHarmonyMode={handleChangeHarmonyMode}
          onToggleEdgeAware={handleToggleEdgeAware}
          onSelectPreset={handleSelectPreset}
          onUpdateSwatch={handleUpdateSwatch}
          onToggleLockSwatch={handleToggleLockSwatch}
          onStartEyedropper={(role) =>
            setEyedropperRole((curr) => (curr === role ? null : role))
          }
          onShuffleSwatches={handleShuffleSwatches}
          onReextractPalette={handleReextractPalette}
          onFlipPoints={handleFlipPoints}
          onRotatePoints90={handleRotatePoints90}
          onUpdateGradient={(patch) => setGradient((curr) => ({ ...curr, ...patch }))}
          onUpdateFrame={(patch) => setFrame((curr) => ({ ...curr, ...patch }))}
          onResetFrame={() => setFrame(DEFAULT_FRAME_CONFIG)}
          onSavePreset={handleSavePreset}
          onApplySavedPreset={handleApplySavedPreset}
          onDeleteSavedPreset={handleDeleteSavedPreset}
        />
      </div>

      <CodeModal
        open={codeModalOpen}
        onClose={() => setCodeModalOpen(false)}
        gradient={gradient}
        canvasWidth={layoutDims.canvasW}
        canvasHeight={layoutDims.canvasH}
        outerRadius={frame.outerRadius}
      />

      <ExportModal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        mediaSource={mediaSource}
        mediaEl={mediaEl}
        gradient={gradient}
        frame={frame}
        isDarkMedia={analysis?.corners.isDarkMedia ?? false}
      />
    </div>
  )
}

export default App
