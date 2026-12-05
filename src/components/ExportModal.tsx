import React, { useEffect, useRef, useState } from 'react'
import { Download, Film, Image as ImageIcon, Layers, X } from 'lucide-react'
import type { FrameConfig, GradientConfig, MediaSource } from '../types/studio'
import { computeCompositeLayout } from '../engine/compositor'
import {
  exportImageFile,
  exportWrappedVideo,
  type ExportScale,
  type ImageFormat,
} from '../engine/exporter'

interface ExportModalProps {
  open: boolean
  onClose: () => void
  mediaSource: MediaSource
  mediaEl: HTMLImageElement | HTMLVideoElement | null
  gradient: GradientConfig
  frame: FrameConfig
  isDarkMedia: boolean
}

type ExportTarget = 'wrapped-image' | 'gradient-only' | 'wrapped-video'

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  onClose,
  mediaSource,
  mediaEl,
  gradient,
  frame,
  isDarkMedia,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const [target, setTarget] = useState<ExportTarget>(
    mediaSource.kind === 'video' ? 'wrapped-video' : 'wrapped-image'
  )
  const [imageFormat, setImageFormat] = useState<ImageFormat>('png')
  const [scale, setScale] = useState<ExportScale>(2)
  const [videoFormat, setVideoFormat] = useState<'mp4' | 'webm'>('mp4')
  const [videoRes, setVideoRes] = useState<1080 | 1440>(1080)
  const [videoFps, setVideoFps] = useState<30 | 60>(30)

  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [statusText, setStatusText] = useState('')
  const [errorText, setErrorText] = useState('')

  useEffect(() => {
    setTarget(mediaSource.kind === 'video' ? 'wrapped-video' : 'wrapped-image')
  }, [mediaSource.kind])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      setErrorText('')
      setStatusText('')
      setProgress(0)
      dialog.showModal()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const onCloseEvent = () => {
      abortRef.current?.abort()
      onClose()
    }
    let pressedOutside = false
    const outside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect()
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
    }
    const onDown = (e: PointerEvent) => {
      pressedOutside = outside(e)
    }
    const onUp = (e: PointerEvent) => {
      if (!busy && pressedOutside && outside(e)) dialog.close()
    }
    dialog.addEventListener('close', onCloseEvent)
    dialog.addEventListener('pointerdown', onDown)
    dialog.addEventListener('pointerup', onUp)
    return () => {
      dialog.removeEventListener('close', onCloseEvent)
      dialog.removeEventListener('pointerdown', onDown)
      dialog.removeEventListener('pointerup', onUp)
    }
  }, [onClose, busy])

  const baseW = target === 'wrapped-video' ? videoRes : scale === 1 ? 1200 : scale === 2 ? 1920 : 2880
  const outDims = computeCompositeLayout(mediaSource.width, mediaSource.height, frame, baseW)

  const handleExport = async () => {
    setBusy(true)
    setErrorText('')
    setProgress(0)
    setStatusText('')

    try {
      if (target === 'wrapped-video') {
        const ctrl = new AbortController()
        abortRef.current = ctrl
        await exportWrappedVideo({
          mediaSource,
          gradient,
          frame,
          isDarkMedia,
          format: videoFormat,
          resolution: videoRes,
          fps: videoFps,
          onProgress: (r, txt) => {
            setProgress(r)
            setStatusText(txt)
          },
          signal: ctrl.signal,
        })
      } else {
        setStatusText('Rendering full-resolution canvas...')
        await exportImageFile({
          mediaSource,
          mediaEl,
          gradient,
          frame,
          isDarkMedia,
          format: imageFormat,
          scale,
          gradientOnly: target === 'gradient-only',
        })
        setProgress(1)
        setStatusText('Downloaded')
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setErrorText((err as Error).message || 'Export failed')
      }
    } finally {
      setBusy(false)
      abortRef.current = null
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="export-modal-title"
      className="studio-dialog"
      {...({ closedby: busy ? 'none' : 'any' } as Record<string, string>)}
    >
      <div
        className="flex items-center justify-between px-5 py-3.5"
        style={{ borderBottom: '1px solid var(--border)' }}
      >
        <h1 id="export-modal-title" className="text-sm font-semibold">
          Export asset
        </h1>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close export modal"
          className="p-1.5 rounded-lg cursor-pointer"
          style={{ color: 'var(--text-secondary)' }}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 space-y-5">
        {/* Target Type Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => setTarget('wrapped-image')}
            className="flex flex-col items-start gap-1.5 p-3 rounded-xl text-left cursor-pointer transition-colors"
            style={{
              background: target === 'wrapped-image' ? 'var(--bg-active)' : 'var(--bg-elevated)',
              border:
                target === 'wrapped-image'
                  ? '1.5px solid var(--text-primary)'
                  : '1px solid var(--border)',
            }}
          >
            <ImageIcon className="w-4 h-4" />
            <div>
              <div className="text-xs font-medium">Framed image</div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Media + gradient
              </div>
            </div>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => setTarget('gradient-only')}
            className="flex flex-col items-start gap-1.5 p-3 rounded-xl text-left cursor-pointer transition-colors"
            style={{
              background: target === 'gradient-only' ? 'var(--bg-active)' : 'var(--bg-elevated)',
              border:
                target === 'gradient-only'
                  ? '1.5px solid var(--text-primary)'
                  : '1px solid var(--border)',
            }}
          >
            <Layers className="w-4 h-4" />
            <div>
              <div className="text-xs font-medium">Gradient only</div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Pure backdrop
              </div>
            </div>
          </button>

          <button
            type="button"
            disabled={busy || mediaSource.kind !== 'video'}
            onClick={() => setTarget('wrapped-video')}
            className="flex flex-col items-start gap-1.5 p-3 rounded-xl text-left cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            style={{
              background: target === 'wrapped-video' ? 'var(--bg-active)' : 'var(--bg-elevated)',
              border:
                target === 'wrapped-video'
                  ? '1.5px solid var(--text-primary)'
                  : '1px solid var(--border)',
            }}
          >
            <Film className="w-4 h-4" />
            <div>
              <div className="text-xs font-medium">Framed video</div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {mediaSource.kind === 'video' ? 'MP4 / WebM + audio' : 'Upload a video'}
              </div>
            </div>
          </button>
        </div>

        {/* Options */}
        {target !== 'wrapped-video' ? (
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Format
              </span>
              <div className="grid grid-cols-3 gap-1">
                {(['png', 'jpeg', 'webp'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setImageFormat(fmt)}
                    className="py-1.5 rounded-lg text-xs font-medium uppercase cursor-pointer"
                    style={{
                      background: imageFormat === fmt ? 'var(--accent-bg)' : 'var(--bg-elevated)',
                      color: imageFormat === fmt ? 'var(--accent-fg)' : 'var(--text-secondary)',
                      border: imageFormat === fmt ? '1px solid transparent' : '1px solid var(--border)',
                    }}
                  >
                    {fmt === 'jpeg' ? 'JPG' : fmt}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Resolution scale
              </span>
              <div className="grid grid-cols-3 gap-1">
                {([1, 2, 3] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setScale(s)}
                    className="py-1.5 rounded-lg text-xs font-mono-num font-medium cursor-pointer"
                    style={{
                      background: scale === s ? 'var(--accent-bg)' : 'var(--bg-elevated)',
                      color: scale === s ? 'var(--accent-fg)' : 'var(--text-secondary)',
                      border: scale === s ? '1px solid transparent' : '1px solid var(--border)',
                    }}
                  >
                    {s}x
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-2">
              <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Container
              </span>
              <div className="grid grid-cols-2 gap-1">
                {(['mp4', 'webm'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setVideoFormat(fmt)}
                    className="py-1.5 rounded-lg text-xs font-medium uppercase cursor-pointer"
                    style={{
                      background: videoFormat === fmt ? 'var(--accent-bg)' : 'var(--bg-elevated)',
                      color: videoFormat === fmt ? 'var(--accent-fg)' : 'var(--text-secondary)',
                      border: videoFormat === fmt ? '1px solid transparent' : '1px solid var(--border)',
                    }}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Width
              </span>
              <div className="grid grid-cols-2 gap-1">
                {([1080, 1440] as const).map((res) => (
                  <button
                    key={res}
                    type="button"
                    onClick={() => setVideoRes(res)}
                    className="py-1.5 rounded-lg text-xs font-mono-num font-medium cursor-pointer"
                    style={{
                      background: videoRes === res ? 'var(--accent-bg)' : 'var(--bg-elevated)',
                      color: videoRes === res ? 'var(--accent-fg)' : 'var(--text-secondary)',
                      border: videoRes === res ? '1px solid transparent' : '1px solid var(--border)',
                    }}
                  >
                    {res}w
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Frame rate
              </span>
              <div className="grid grid-cols-2 gap-1">
                {([30, 60] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setVideoFps(f)}
                    className="py-1.5 rounded-lg text-xs font-mono-num font-medium cursor-pointer"
                    style={{
                      background: videoFps === f ? 'var(--accent-bg)' : 'var(--bg-elevated)',
                      color: videoFps === f ? 'var(--accent-fg)' : 'var(--text-secondary)',
                      border: videoFps === f ? '1px solid transparent' : '1px solid var(--border)',
                    }}
                  >
                    {f}fps
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Progress / Status */}
        {(busy || statusText || errorText) && (
          <div className="space-y-1.5">
            {busy && (
              <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--bg-elevated)' }}>
                <div
                  className="h-full transition-all duration-150"
                  style={{
                    width: `${Math.max(4, Math.round(progress * 100))}%`,
                    background: 'var(--text-primary)',
                  }}
                />
              </div>
            )}
            {statusText && (
              <p className="text-xs font-mono-num" style={{ color: 'var(--text-secondary)' }}>
                {statusText}
              </p>
            )}
            {errorText && <p className="text-xs text-red-400">{errorText}</p>}
          </div>
        )}

        {/* Footer CTA */}
        <div
          className="flex items-center justify-between pt-3"
          style={{ borderTop: '1px solid var(--border)' }}
        >
          <span className="font-mono-num text-xs" style={{ color: 'var(--text-muted)' }}>
            Output: {outDims.canvasW} × {outDims.canvasH} px
          </span>
          <div className="flex items-center gap-2">
            {busy && (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="px-3 py-2 rounded-lg text-xs font-medium cursor-pointer"
                style={{
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-primary)',
                }}
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={handleExport}
              autoFocus
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
              style={{ background: 'var(--accent-bg)', color: 'var(--accent-fg)' }}
            >
              <Download className="w-3.5 h-3.5" />
              <span>
                {busy
                  ? 'Exporting...'
                  : target === 'wrapped-video'
                    ? `Download ${videoFormat.toUpperCase()}`
                    : `Download ${imageFormat === 'jpeg' ? 'JPG' : imageFormat.toUpperCase()}`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </dialog>
  )
}
