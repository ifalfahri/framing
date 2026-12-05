import type { FrameConfig, GradientConfig } from '../../src/types/studio'

export type FigmaOutputMode = 'native-fills' | 'mesh-blobs' | 'shader-image'

export interface PersistedFigmaConfig {
  version: 1
  outputMode: FigmaOutputMode
  gradient: GradientConfig
  frame: FrameConfig
}

export interface SelectionPayload {
  hasSelection: boolean
  isExistingFraming: boolean
  nodeId: string | null
  name: string
  width: number
  height: number
  thumbnailBytes: number[] | null
  existingConfig: PersistedFigmaConfig | null
}

export type PluginToUiMessage =
  | { type: 'selection-update'; payload: SelectionPayload }
  | { type: 'apply-complete'; message: string; isExistingFraming: boolean }
  | { type: 'error'; message: string }

export type UiToPluginMessage =
  | { type: 'ready' }
  | { type: 'refresh-selection' }
  | {
      type: 'apply'
      action: 'wrap' | 'backdrop-only'
      outputMode: FigmaOutputMode
      gradient: GradientConfig
      frame: FrameConfig
      isDarkMedia: boolean
      shaderPngBytes?: number[]
      grainPngBytes?: number[]
    }
