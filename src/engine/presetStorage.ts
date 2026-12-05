import type { FrameConfig, GradientConfig, SavedPreset } from '../types/studio'

const STORAGE_KEY = 'framing-saved-presets-v1'

export function loadSavedPresets(): SavedPreset[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function persistSavedPresets(presets: SavedPreset[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(presets))
  } catch {
    // Ignore storage quota / private-mode errors
  }
}

export function createSavedPreset(
  name: string,
  gradient: GradientConfig,
  frame: FrameConfig,
  keepColors: boolean
): SavedPreset {
  const { swatches, ...restGradient } = gradient
  return {
    id: `preset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim() || 'Untitled Preset',
    createdAt: Date.now(),
    gradient: {
      ...restGradient,
      keepColors,
      swatches: keepColors ? swatches.map((s) => ({ ...s })) : undefined,
    },
    frame: { ...frame },
  }
}
