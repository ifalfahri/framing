import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Crosshair,
  Eye,
  EyeOff,
  Pause,
  Pipette,
  Play,
  Sparkles,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react'
import type {
  ColorRole,
  FrameConfig,
  GradientConfig,
  ImageAnalysis,
  MediaSource,
} from '../types/studio'
import { computeCompositeLayout, renderComposition } from '../engine/compositor'
import { adjustHexMood, rgbToHex } from '../engine/oklch'

interface StudioStageProps {
  mediaSource: MediaSource
  mediaEl: HTMLImageElement | HTMLVideoElement | null
  analysis: ImageAnalysis | null
  gradient: GradientConfig
  frame: FrameConfig
  showHandles: boolean
  onToggleHandles: () => void
  hideMedia: boolean
  onToggleHideMedia: () => void
  eyedropperRole: ColorRole | null
  onEyedropperPick: (role: ColorRole, hex: string) => void
  onCancelEyedropper: () => void
  onMoveFocalPoint: (role: ColorRole, x: number, y: number) => void
  onFileUpload: (file: File) => void
  onResampleVideoFrame: () => void
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

export const StudioStage: React.FC<StudioStageProps> = ({
  mediaSource,
  mediaEl,
  analysis,
  gradient,
  frame,
  showHandles,
  onToggleHandles,
  hideMedia,
  onToggleHideMedia,
  eyedropperRole,
  onEyedropperPick,
  onCancelEyedropper,
  onMoveFocalPoint,
  onFileUpload,
  onResampleVideoFrame,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const [draggingRole, setDraggingRole] = useState<ColorRole | null>(null)
  const [isDragOver, setIsDragOver] = useState(false)

  // Video playback state
  const [isPlaying, setIsPlaying] = useState(true)
  const [isMuted, setIsMuted] = useState(true)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)

  const layout = computeCompositeLayout(mediaSource.width, mediaSource.height, frame, 1600)

  // Render live canvas whenever state changes, or continuously via rAF while video plays
  useEffect(() => {
    let rafId = 0
    let active = true

    const draw = () => {
      if (!active || !canvasRef.current) return
      // Render preview at crisp ~1200w for buttery 60fps dragging & video playback
      renderComposition({
        target: canvasRef.current,
        media: mediaEl,
        mediaWidth: mediaSource.width,
        mediaHeight: mediaSource.height,
        mediaName: mediaSource.name,
        gradient,
        frame,
        baseWidth: 1200,
        hideMedia,
        isDarkMedia: analysis?.corners.isDarkMedia ?? false,
        grainSeed: 0,
      })

      if (mediaSource.kind === 'video' && mediaEl instanceof HTMLVideoElement) {
        if (!mediaEl.paused && !mediaEl.ended) {
          setCurrentTime(mediaEl.currentTime)
          rafId = requestAnimationFrame(draw)
        }
      }
    }

    draw()

    return () => {
      active = false
      if (rafId) cancelAnimationFrame(rafId)
    }
  }, [mediaEl, mediaSource, gradient, frame, hideMedia, analysis, isPlaying])

  // Keep video element synced with playback events
  useEffect(() => {
    if (mediaSource.kind !== 'video' || !(mediaEl instanceof HTMLVideoElement)) return

    const onTime = () => setCurrentTime(mediaEl.currentTime)
    const onMeta = () => setDuration(mediaEl.duration || 0)
    const onPlay = () => setIsPlaying(true)
    const onPause = () => setIsPlaying(false)

    setDuration(mediaEl.duration || 0)
    setCurrentTime(mediaEl.currentTime || 0)
    setIsPlaying(!mediaEl.paused)
    setIsMuted(mediaEl.muted)

    mediaEl.addEventListener('timeupdate', onTime)
    mediaEl.addEventListener('loadedmetadata', onMeta)
    mediaEl.addEventListener('play', onPlay)
    mediaEl.addEventListener('pause', onPause)
    return () => {
      mediaEl.removeEventListener('timeupdate', onTime)
      mediaEl.removeEventListener('loadedmetadata', onMeta)
      mediaEl.removeEventListener('play', onPlay)
      mediaEl.removeEventListener('pause', onPause)
    }
  }, [mediaEl, mediaSource.kind])

  // Pointer dragging for focal handles
  const updatePointFromClient = useCallback(
    (role: ColorRole, clientX: number, clientY: number) => {
      if (!wrapperRef.current) return
      const rect = wrapperRef.current.getBoundingClientRect()
      const x = Math.max(0.01, Math.min(0.99, (clientX - rect.left) / rect.width))
      const y = Math.max(0.01, Math.min(0.99, (clientY - rect.top) / rect.height))
      onMoveFocalPoint(role, x, y)
    },
    [onMoveFocalPoint]
  )

  useEffect(() => {
    if (!draggingRole) return
    const onMove = (e: PointerEvent) => {
      updatePointFromClient(draggingRole, e.clientX, e.clientY)
    }
    const onUp = () => setDraggingRole(null)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [draggingRole, updatePointFromClient])

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!eyedropperRole || !canvasRef.current) return
    const rect = canvasRef.current.getBoundingClientRect()
    const px = Math.floor(((e.clientX - rect.left) / rect.width) * canvasRef.current.width)
    const py = Math.floor(((e.clientY - rect.top) / rect.height) * canvasRef.current.height)
    const ctx = canvasRef.current.getContext('2d')
    if (!ctx) return
    const pixel = ctx.getImageData(
      Math.max(0, Math.min(canvasRef.current.width - 1, px)),
      Math.max(0, Math.min(canvasRef.current.height - 1, py)),
      1,
      1
    ).data
    const hex = rgbToHex({ r: pixel[0] / 255, g: pixel[1] / 255, b: pixel[2] / 255 })
    onEyedropperPick(eyedropperRole, hex)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(false)
    const file = e.dataTransfer.files?.[0]
    if (file && (file.type.startsWith('image/') || file.type.startsWith('video/'))) {
      onFileUpload(file)
    }
  }

  const togglePlay = () => {
    if (!(mediaEl instanceof HTMLVideoElement)) return
    if (mediaEl.paused) {
      mediaEl.play().catch(() => {})
    } else {
      mediaEl.pause()
    }
  }

  const toggleMute = () => {
    if (!(mediaEl instanceof HTMLVideoElement)) return
    mediaEl.muted = !mediaEl.muted
    setIsMuted(mediaEl.muted)
  }

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!(mediaEl instanceof HTMLVideoElement)) return
    const t = parseFloat(e.target.value)
    mediaEl.currentTime = t
    setCurrentTime(t)
    // Force single frame redraw when paused
    if (mediaEl.paused && canvasRef.current) {
      const onSeeked = () => {
        if (!canvasRef.current) return
        renderComposition({
          target: canvasRef.current,
          media: mediaEl,
          mediaWidth: mediaSource.width,
          mediaHeight: mediaSource.height,
          mediaName: mediaSource.name,
          gradient,
          frame,
          baseWidth: 1200,
          hideMedia,
          isDarkMedia: analysis?.corners.isDarkMedia ?? false,
        })
      }
      mediaEl.addEventListener('seeked', onSeeked, { once: true })
    }
  }

  const aspectRatioCss = `${layout.canvasW} / ${layout.canvasH}`

  return (
    <main
      className="relative flex-1 flex flex-col items-center justify-center overflow-hidden studio-stage-grid select-none p-5 md:p-8"
      onDragOver={(e) => {
        e.preventDefault()
        setIsDragOver(true)
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragOver(false)
      }}
      onDrop={handleDrop}
    >
      {/* Eyedropper helper banner */}
      {eyedropperRole && (
        <div
          className="absolute top-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5 px-3.5 py-1.5 rounded-full text-xs font-medium shadow-lg"
          style={{
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          <Pipette className="w-3.5 h-3.5" />
          <span>Click anywhere on the canvas to sample into {eyedropperRole}</span>
          <button
            type="button"
            onClick={onCancelEyedropper}
            className="ml-1 px-2 py-0.5 rounded-full text-[11px] cursor-pointer"
            style={{ background: 'var(--bg-hover)', color: 'var(--text-secondary)' }}
          >
            Esc
          </button>
        </div>
      )}

      {/* Drag & drop overlay */}
      {isDragOver && (
        <div
          className="absolute inset-4 z-40 rounded-2xl flex flex-col items-center justify-center gap-2 backdrop-blur-sm pointer-events-none"
          style={{
            background: 'color-mix(in oklab, var(--bg-panel) 84%, transparent)',
            border: '2px dashed var(--border-strong)',
          }}
        >
          <Upload className="w-7 h-7" style={{ color: 'var(--text-primary)' }} />
          <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
            Drop image or video to frame & harmonize
          </p>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            PNG, JPG, WebP, MP4, WebM, MOV
          </p>
        </div>
      )}

      {/* Live Canvas Stage Box */}
      <div className="relative flex items-center justify-center w-full h-full max-w-full max-h-full pb-12">
        <div
          ref={wrapperRef}
          className="relative max-w-full max-h-full"
          style={{
            aspectRatio: aspectRatioCss,
            height: layout.canvasH >= layout.canvasW ? '100%' : 'auto',
            width: layout.canvasW > layout.canvasH ? 'min(100%, 980px)' : 'auto',
            maxHeight: '100%',
            filter: 'drop-shadow(0 24px 54px rgba(0, 0, 0, 0.36))',
          }}
        >
          <canvas
            ref={canvasRef}
            onClick={handleCanvasClick}
            className={`block w-full h-full object-contain ${
              eyedropperRole ? 'cursor-crosshair' : 'cursor-default'
            }`}
          />

          {/* Interactive Draggable Focal Point Handles */}
          {showHandles && !eyedropperRole && (
            <div className="absolute inset-0 pointer-events-none">
              {gradient.points.map((pt) => {
                const sw = gradient.swatches.find((s) => s.role === pt.role)
                const displayHex = adjustHexMood(
                  sw?.hex ?? '#00B8FF',
                  gradient.vibrance,
                  gradient.brightness
                )
                const isDragging = draggingRole === pt.role
                return (
                  <button
                    key={pt.role}
                    type="button"
                    aria-label={`Drag ${sw?.label ?? pt.role} focal point`}
                    onPointerDown={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setDraggingRole(pt.role)
                    }}
                    className={`group absolute -translate-x-1/2 -translate-y-1/2 pointer-events-auto cursor-grab active:cursor-grabbing flex items-center justify-center rounded-full transition-transform ${
                      isDragging ? 'scale-125 z-20' : 'hover:scale-115 z-10'
                    }`}
                    style={{
                      left: `${pt.x * 100}%`,
                      top: `${pt.y * 100}%`,
                      width: 24,
                      height: 24,
                      background: displayHex,
                      border: '2.5px solid #ffffff',
                      boxShadow: '0 2px 10px rgba(0,0,0,0.45), 0 0 0 1px rgba(0,0,0,0.22)',
                    }}
                  >
                    <span
                      className={`pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap px-2 py-0.5 rounded-md text-[11px] font-medium transition-opacity ${
                        isDragging ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                      }`}
                      style={{
                        background: 'rgba(14,14,16,0.88)',
                        color: '#ffffff',
                      }}
                    >
                      {sw?.label ?? pt.role}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Floating Controls: Video Bar (when video) + Stage Quick Pills */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center justify-center gap-2 max-w-[calc(100%-24px)]">
        {mediaSource.kind === 'video' && (
          <div
            className="flex items-center gap-2.5 px-3 py-1.5 rounded-full shadow-lg backdrop-blur-md"
            style={{
              background: 'color-mix(in oklab, var(--bg-panel) 90%, transparent)',
              border: '1px solid var(--border-strong)',
            }}
          >
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause video' : 'Play video'}
              className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors"
              style={{ background: 'var(--bg-elevated)', color: 'var(--text-primary)' }}
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
            </button>

            <input
              type="range"
              min={0}
              max={duration || 1}
              step={0.02}
              value={Math.min(currentTime, duration || 1)}
              onChange={handleSeek}
              aria-label="Seek video"
              className="studio-slider w-28 sm:w-44"
            />

            <span className="font-mono-num text-[11px] min-w-[68px] text-center" style={{ color: 'var(--text-secondary)' }}>
              {formatTime(currentTime)} / {formatTime(duration)}
            </span>

            <button
              type="button"
              onClick={toggleMute}
              aria-label={isMuted ? 'Unmute video' : 'Mute video'}
              className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors"
              style={{ color: 'var(--text-secondary)' }}
            >
              {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>

            <div className="w-px h-4" style={{ background: 'var(--border)' }} />

            <button
              type="button"
              onClick={onResampleVideoFrame}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors"
              style={{
                background: 'var(--bg-elevated)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border)',
              }}
              title="Extract & harmonize colors from the current video frame"
            >
              <Sparkles className="w-3 h-3" />
              <span>Sample frame</span>
            </button>
          </div>
        )}

        {/* Stage info & view pills */}
        <div
          className="flex items-center gap-1 px-2 py-1 rounded-full shadow-md backdrop-blur-md text-xs whitespace-nowrap"
          style={{
            background: 'color-mix(in oklab, var(--bg-panel) 88%, transparent)',
            border: '1px solid var(--border)',
            color: 'var(--text-secondary)',
          }}
        >
          <span className="font-mono-num px-2 text-[11px] whitespace-nowrap">
            {layout.canvasW} × {layout.canvasH}
          </span>

          <div className="w-px h-3.5 shrink-0" style={{ background: 'var(--border)' }} />

          <button
            type="button"
            onClick={onToggleHandles}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors whitespace-nowrap"
            style={{
              background: showHandles ? 'var(--bg-active)' : 'transparent',
              color: showHandles ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
            title="Show/hide draggable gradient focal handles"
          >
            <Crosshair className="w-3.5 h-3.5 shrink-0" />
            <span>Points</span>
          </button>

          <button
            type="button"
            onClick={onToggleHideMedia}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors whitespace-nowrap"
            style={{
              background: hideMedia ? 'var(--bg-active)' : 'transparent',
              color: hideMedia ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
            title="Inspect pure gradient backdrop without media"
          >
            {hideMedia ? <Eye className="w-3.5 h-3.5 shrink-0" /> : <EyeOff className="w-3.5 h-3.5 shrink-0" />}
            <span>{hideMedia ? 'Show media' : 'Gradient only'}</span>
          </button>
        </div>
      </div>
    </main>
  )
}
