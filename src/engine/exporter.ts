import { ArrayBufferTarget, Muxer } from 'mp4-muxer'
import type { FrameConfig, GradientConfig, MediaSource } from '../types/studio'
import { computeCompositeLayout, renderComposition } from './compositor'

export type ImageFormat = 'png' | 'jpeg' | 'webp'
export type ExportScale = 1 | 2 | 3

export interface ImageExportOptions {
  mediaSource: MediaSource
  mediaEl: HTMLImageElement | HTMLVideoElement | null
  gradient: GradientConfig
  frame: FrameConfig
  isDarkMedia: boolean
  format: ImageFormat
  scale: ExportScale
  gradientOnly: boolean
}

const BASE_WIDTH_BY_SCALE: Record<ExportScale, number> = {
  1: 1200,
  2: 1920,
  3: 2880,
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

function sanitizeBaseName(name: string): string {
  return (
    name
      .replace(/\.[^.]+$/, '')
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-|-$/g, '') || 'framing'
  )
}

export async function renderExportBlob(opts: ImageExportOptions): Promise<Blob> {
  const canvas = document.createElement('canvas')
  renderComposition({
    target: canvas,
    media: opts.mediaEl,
    mediaWidth: opts.mediaSource.width,
    mediaHeight: opts.mediaSource.height,
    mediaName: opts.mediaSource.name,
    gradient: opts.gradient,
    frame: opts.frame,
    baseWidth: BASE_WIDTH_BY_SCALE[opts.scale],
    hideMedia: opts.gradientOnly,
    isDarkMedia: opts.isDarkMedia,
  })

  const mime =
    opts.format === 'jpeg'
      ? 'image/jpeg'
      : opts.format === 'webp'
        ? 'image/webp'
        : 'image/png'
  const quality = opts.format === 'png' ? undefined : 0.94

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob)
        else reject(new Error('Failed to encode canvas image'))
      },
      mime,
      quality
    )
  })
}

export async function exportImageFile(opts: ImageExportOptions): Promise<void> {
  const blob = await renderExportBlob(opts)
  const ext = opts.format === 'jpeg' ? 'jpg' : opts.format
  const suffix = opts.gradientOnly ? 'gradient' : `${opts.scale}x`
  const filename = `${sanitizeBaseName(opts.mediaSource.name)}-${suffix}.${ext}`
  triggerDownload(blob, filename)
}

export async function copyImageToClipboard(opts: Omit<ImageExportOptions, 'format'>): Promise<void> {
  const blob = await renderExportBlob({ ...opts, format: 'png' })
  if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
    throw new Error('Clipboard image copy is not supported in this browser')
  }
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
}

export interface VideoExportOptions {
  mediaSource: MediaSource
  gradient: GradientConfig
  frame: FrameConfig
  isDarkMedia: boolean
  format: 'mp4' | 'webm'
  resolution: 1080 | 1440
  fps: 30 | 60
  onProgress: (ratio: number, status: string) => void
  signal?: AbortSignal
}

/**
 * Exports the wrapped video client-side.
 * - MP4 uses hardware-accelerated WebCodecs (H.264 + AAC audio decoded from source) + mp4-muxer.
 * - WebM (or browsers without WebCodecs) uses MediaRecorder with audio stream passthrough.
 */
export async function exportWrappedVideo(opts: VideoExportOptions): Promise<void> {
  const canWebCodecs =
    typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined'

  if (opts.format === 'mp4' && canWebCodecs) {
    try {
      await exportMp4WebCodecs(opts)
      return
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err
      console.warn('WebCodecs MP4 export failed, falling back to MediaRecorder:', err)
    }
  }

  await exportViaMediaRecorder(opts)
}

async function decodeVideoAudio(url: string): Promise<AudioBuffer | null> {
  try {
    const resp = await fetch(url)
    const buf = await resp.arrayBuffer()
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = new AudioCtx()
    try {
      const decoded = await ctx.decodeAudioData(buf.slice(0))
      return decoded
    } finally {
      await ctx.close()
    }
  } catch {
    return null
  }
}

async function exportMp4WebCodecs(opts: VideoExportOptions): Promise<void> {
  const { mediaSource, gradient, frame, isDarkMedia, resolution, fps, onProgress, signal } = opts

  onProgress(0.02, 'Preparing video decoder...')

  // Create a dedicated offscreen video element for deterministic frame stepping
  const video = document.createElement('video')
  video.src = mediaSource.url
  video.muted = true
  video.playsInline = true
  video.crossOrigin = 'anonymous'

  await new Promise<void>((resolve, reject) => {
    video.onloadedmetadata = () => resolve()
    video.onerror = () => reject(new Error('Failed to load video for export'))
  })

  const duration = Math.max(0.1, video.duration || 1)
  const layout = computeCompositeLayout(
    video.videoWidth || mediaSource.width,
    video.videoHeight || mediaSource.height,
    frame,
    resolution
  )

  const width = layout.canvasW
  const height = layout.canvasH

  // Attempt to decode source audio and verify AudioEncoder AAC support
  onProgress(0.05, 'Checking audio track...')
  let audioBuffer: AudioBuffer | null = null
  let useAudio = false
  if (typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined') {
    audioBuffer = await decodeVideoAudio(mediaSource.url)
    if (audioBuffer && audioBuffer.numberOfChannels > 0) {
      const support = await AudioEncoder.isConfigSupported({
        codec: 'mp4a.40.2',
        numberOfChannels: Math.min(2, audioBuffer.numberOfChannels),
        sampleRate: audioBuffer.sampleRate,
        bitrate: 128_000,
      })
      useAudio = Boolean(support.supported)
    }
  }

  const target = new ArrayBufferTarget()
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
    },
    audio:
      useAudio && audioBuffer
        ? {
            codec: 'aac',
            numberOfChannels: Math.min(2, audioBuffer.numberOfChannels),
            sampleRate: audioBuffer.sampleRate,
          }
        : undefined,
    fastStart: 'in-memory',
  })

  let encoderError: Error | null = null
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => {
      encoderError = e
    },
  })

  videoEncoder.configure({
    codec: 'avc1.640028',
    width,
    height,
    bitrate: resolution >= 1440 ? 12_000_000 : 8_000_000,
    framerate: fps,
  })

  // Encode full audio track upfront if available
  if (useAudio && audioBuffer) {
    onProgress(0.08, 'Encoding audio track...')
    const channels = Math.min(2, audioBuffer.numberOfChannels)
    const sampleRate = audioBuffer.sampleRate
    const audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (e) => {
        console.warn('AudioEncoder error:', e)
      },
    })
    audioEncoder.configure({
      codec: 'mp4a.40.2',
      numberOfChannels: channels,
      sampleRate,
      bitrate: 128_000,
    })

    const chunkFrames = 1024
    const totalSamples = audioBuffer.length
    const chanData: Float32Array[] = []
    for (let ch = 0; ch < channels; ch++) {
      chanData.push(audioBuffer.getChannelData(ch))
    }

    for (let offset = 0; offset < totalSamples; offset += chunkFrames) {
      const count = Math.min(chunkFrames, totalSamples - offset)
      const planar = new Float32Array(count * channels)
      for (let ch = 0; ch < channels; ch++) {
        planar.set(chanData[ch].subarray(offset, offset + count), ch * count)
      }
      const audioData = new AudioData({
        format: 'f32-planar',
        sampleRate,
        numberOfFrames: count,
        numberOfChannels: channels,
        timestamp: Math.round((offset / sampleRate) * 1_000_000),
        data: planar,
      })
      audioEncoder.encode(audioData)
      audioData.close()
    }
    await audioEncoder.flush()
    audioEncoder.close()
  }

  // Step frame-by-frame cleanly across the entire video duration
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height

  const totalFrames = Math.max(1, Math.ceil(duration * fps))
  const frameDurationUs = Math.round(1_000_000 / fps)

  for (let i = 0; i < totalFrames; i++) {
    if (signal?.aborted) {
      videoEncoder.close()
      const err = new Error('Export cancelled')
      err.name = 'AbortError'
      throw err
    }
    if (encoderError) throw encoderError

    const timeSec = Math.min(duration - 0.001, i / fps)
    await seekVideo(video, timeSec)

    renderComposition({
      target: canvas,
      media: video,
      mediaWidth: video.videoWidth || mediaSource.width,
      mediaHeight: video.videoHeight || mediaSource.height,
      mediaName: mediaSource.name,
      gradient,
      frame,
      baseWidth: resolution,
      isDarkMedia,
      grainSeed: 0,
    })

    const frameObj = new VideoFrame(canvas, {
      timestamp: i * frameDurationUs,
      duration: frameDurationUs,
    })

    // Backpressure guard so memory stays low on long videos
    while (videoEncoder.encodeQueueSize > 8) {
      await new Promise((r) => setTimeout(r, 10))
    }
    videoEncoder.encode(frameObj, { keyFrame: i % (fps * 2) === 0 })
    frameObj.close()

    const pct = 0.1 + (i / totalFrames) * 0.85
    onProgress(pct, `Rendering frame ${i + 1} of ${totalFrames}`)
  }

  onProgress(0.96, 'Finalizing MP4 container...')
  await videoEncoder.flush()
  videoEncoder.close()
  muxer.finalize()

  const blob = new Blob([target.buffer], { type: 'video/mp4' })
  onProgress(1, 'Done')
  triggerDownload(blob, `${sanitizeBaseName(mediaSource.name)}-framed.mp4`)
}

function seekVideo(video: HTMLVideoElement, timeSec: number): Promise<void> {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - timeSec) < 0.001 && video.readyState >= 2) {
      resolve()
      return
    }
    const onSeeked = () => resolve()
    video.addEventListener('seeked', onSeeked, { once: true })
    video.currentTime = timeSec
  })
}

async function exportViaMediaRecorder(opts: VideoExportOptions): Promise<void> {
  const { mediaSource, gradient, frame, isDarkMedia, resolution, fps, onProgress, signal } = opts

  onProgress(0.05, 'Starting real-time WebM recording...')

  const video = document.createElement('video')
  video.src = mediaSource.url
  video.playsInline = true
  video.crossOrigin = 'anonymous'
  video.muted = false
  video.volume = 1

  await new Promise<void>((resolve, reject) => {
    video.onloadedmetadata = () => resolve()
    video.onerror = () => reject(new Error('Unable to load video'))
  })

  const duration = Math.max(0.1, video.duration || 1)
  const layout = computeCompositeLayout(
    video.videoWidth || mediaSource.width,
    video.videoHeight || mediaSource.height,
    frame,
    resolution
  )

  const canvas = document.createElement('canvas')
  canvas.width = layout.canvasW
  canvas.height = layout.canvasH

  const canvasStream = canvas.captureStream(fps)
  const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()]

  // Route video audio into MediaStream without playing loudly through speakers
  let audioCtx: AudioContext | null = null
  try {
    audioCtx = new AudioContext()
    const sourceNode = audioCtx.createMediaElementSource(video)
    const dest = audioCtx.createMediaStreamDestination()
    sourceNode.connect(dest)
    const audioTracks = dest.stream.getAudioTracks()
    if (audioTracks.length > 0) tracks.push(...audioTracks)
  } catch {
    video.muted = true
  }

  const combined = new MediaStream(tracks)
  const mimeCandidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ]
  const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? 'video/webm'

  const recorder = new MediaRecorder(combined, {
    mimeType,
    videoBitsPerSecond: 8_000_000,
  })
  const chunks: BlobPart[] = []
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data)
  }

  let rafId = 0
  let stopped = false

  const done = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: mimeType }))
    }
    recorder.onerror = () => reject(new Error('MediaRecorder error'))
    signal?.addEventListener('abort', () => {
      stopped = true
      cancelAnimationFrame(rafId)
      video.pause()
      if (recorder.state !== 'inactive') recorder.stop()
      const err = new Error('Export cancelled')
      err.name = 'AbortError'
      reject(err)
    })
  })

  recorder.start(200)
  video.currentTime = 0
  await video.play()

  const tick = () => {
    if (stopped) return
    renderComposition({
      target: canvas,
      media: video,
      mediaWidth: video.videoWidth || mediaSource.width,
      mediaHeight: video.videoHeight || mediaSource.height,
      mediaName: mediaSource.name,
      gradient,
      frame,
      baseWidth: resolution,
      isDarkMedia,
    })
    onProgress(
      Math.min(0.95, 0.05 + (video.currentTime / duration) * 0.9),
      `Recording ${(video.currentTime).toFixed(1)}s / ${duration.toFixed(1)}s`
    )
    if (video.ended) {
      stopped = true
      recorder.stop()
    } else {
      rafId = requestAnimationFrame(tick)
    }
  }
  rafId = requestAnimationFrame(tick)

  try {
    const blob = await done
    onProgress(1, 'Done')
    triggerDownload(blob, `${sanitizeBaseName(mediaSource.name)}-framed.webm`)
  } finally {
    cancelAnimationFrame(rafId)
    video.pause()
    if (audioCtx) await audioCtx.close().catch(() => {})
  }
}
