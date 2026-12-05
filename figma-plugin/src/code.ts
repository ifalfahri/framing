import type { FrameConfig, GradientConfig } from '../../src/types/studio'
import { adjustHexMood, hexToRgb } from '../../src/engine/oklch'
import { ASPECT_RATIOS } from '../../src/engine/presets'
import { buildMeshBlobSpecs, buildNativeFigmaPaints } from './figmaGradients'
import type {
  FigmaOutputMode,
  PersistedFigmaConfig,
  PluginToUiMessage,
  SelectionPayload,
  UiToPluginMessage,
} from './protocol'

const CONFIG_KEY = 'framing-config'
const ROLE_KEY = 'framing-role'

figma.showUI(__html__, {
  width: 384,
  height: 660,
  themeColors: true,
  title: 'framing',
})

function postToUi(msg: PluginToUiMessage) {
  figma.ui.postMessage(msg)
}

function readPersistedConfig(node: SceneNode): PersistedFigmaConfig | null {
  try {
    const raw = node.getPluginData(CONFIG_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as PersistedFigmaConfig
    if (parsed && parsed.version === 1 && parsed.gradient && parsed.frame) {
      return parsed
    }
  } catch {
    // ignore malformed plugin data
  }
  return null
}

function findFramingWrapper(node: SceneNode): FrameNode | null {
  let curr: BaseNode | null = node
  while (curr && curr.type !== 'PAGE' && curr.type !== 'DOCUMENT') {
    if (curr.type === 'FRAME' && curr.getPluginData(CONFIG_KEY)) {
      return curr
    }
    curr = curr.parent
  }
  return null
}

function findRoleChild(parent: FrameNode, role: string): SceneNode | null {
  for (const child of parent.children) {
    if (child.getPluginData(ROLE_KEY) === role) return child
    if ('children' in child) {
      for (const grand of child.children) {
        if (grand.getPluginData(ROLE_KEY) === role) return grand
      }
    }
  }
  return null
}

async function exportSmallThumbnail(node: SceneNode): Promise<number[] | null> {
  if (!('exportAsync' in node)) return null
  try {
    const bytes = await node.exportAsync({
      format: 'PNG',
      constraint: { type: 'WIDTH', value: 160 },
    })
    return Array.from(bytes)
  } catch {
    return null
  }
}

async function sendCurrentSelection() {
  const sel = figma.currentPage.selection
  if (sel.length === 0) {
    const payload: SelectionPayload = {
      hasSelection: false,
      isExistingFraming: false,
      nodeId: null,
      name: 'Gradient Frame',
      width: 1200,
      height: 900,
      thumbnailBytes: null,
      existingConfig: null,
    }
    postToUi({ type: 'selection-update', payload })
    return
  }

  const node = sel[0]
  const existingWrapper = findFramingWrapper(node)

  if (existingWrapper) {
    const existingConfig = readPersistedConfig(existingWrapper)
    const contentNode = findRoleChild(existingWrapper, 'content')
    const sampleTarget = contentNode ?? existingWrapper
    const thumbnailBytes = contentNode ? await exportSmallThumbnail(contentNode) : null

    const payload: SelectionPayload = {
      hasSelection: true,
      isExistingFraming: true,
      nodeId: existingWrapper.id,
      name: contentNode?.name ?? existingWrapper.name.replace(/^framing\s*[—-]\s*/i, ''),
      width: Math.round(sampleTarget.width || existingWrapper.width),
      height: Math.round(sampleTarget.height || existingWrapper.height),
      thumbnailBytes,
      existingConfig,
    }
    postToUi({ type: 'selection-update', payload })
    return
  }

  const thumbnailBytes = await exportSmallThumbnail(node)
  const payload: SelectionPayload = {
    hasSelection: true,
    isExistingFraming: false,
    nodeId: node.id,
    name: node.name,
    width: Math.max(1, Math.round(node.width)),
    height: Math.max(1, Math.round(node.height)),
    thumbnailBytes,
    existingConfig: null,
  }
  postToUi({ type: 'selection-update', payload })
}

async function loadSafeFont(): Promise<FontName | null> {
  const candidates: FontName[] = [
    { family: 'Inter', style: 'Medium' },
    { family: 'Inter', style: 'Regular' },
    { family: 'Roboto', style: 'Medium' },
    { family: 'Roboto', style: 'Regular' },
  ]
  for (const font of candidates) {
    try {
      await figma.loadFontAsync(font)
      return font
    } catch {
      // try next font
    }
  }
  return null
}

function clearPreviousBackdrop(wrapper: FrameNode) {
  // Remove any previous mesh-blobs layer
  for (const child of [...wrapper.children]) {
    if (child.getPluginData(ROLE_KEY) === 'backdrop-mesh') {
      child.remove()
    }
  }
}

function applyBackdropToFrame(
  wrapper: FrameNode,
  outputMode: FigmaOutputMode,
  gradient: GradientConfig,
  shaderPngBytes?: number[],
  grainPngBytes?: number[]
) {
  clearPreviousBackdrop(wrapper)

  let grainHash: string | undefined
  if (grainPngBytes && grainPngBytes.length > 0 && gradient.grain > 0.005) {
    grainHash = figma.createImage(new Uint8Array(grainPngBytes)).hash
  }

  if (outputMode === 'shader-image' && shaderPngBytes && shaderPngBytes.length > 0) {
    const img = figma.createImage(new Uint8Array(shaderPngBytes))
    wrapper.fills = [
      {
        type: 'IMAGE',
        imageHash: img.hash,
        scaleMode: 'FILL',
      },
    ]
    return
  }

  if (outputMode === 'mesh-blobs') {
    const { baseHex, blobs } = buildMeshBlobSpecs(gradient, wrapper.width, wrapper.height)
    wrapper.fills = [{ type: 'SOLID', color: hexToRgb(baseHex) }]

    const meshFrame = figma.createFrame()
    meshFrame.name = 'Gradient Mesh (Editable)'
    meshFrame.setPluginData(ROLE_KEY, 'backdrop-mesh')
    meshFrame.resize(wrapper.width, wrapper.height)
    meshFrame.x = 0
    meshFrame.y = 0
    meshFrame.clipsContent = true
    meshFrame.fills = [{ type: 'SOLID', color: hexToRgb(baseHex) }]
    meshFrame.constraints = { horizontal: 'SCALE', vertical: 'SCALE' }

    for (const b of blobs) {
      const el = figma.createEllipse()
      el.name = b.name
      el.resize(Math.max(10, b.diameter), Math.max(10, b.diameter))
      el.x = b.cx - b.diameter * 0.5
      el.y = b.cy - b.diameter * 0.5
      el.fills = [{ type: 'SOLID', color: hexToRgb(b.hex), opacity: b.opacity }]
      el.effects = [
        {
          type: 'LAYER_BLUR',
          blurType: 'NORMAL',
          radius: Math.max(4, b.blurRadius),
          visible: true,
        },
      ]
      el.constraints = { horizontal: 'SCALE', vertical: 'SCALE' }
      meshFrame.appendChild(el)
    }

    if (grainHash && gradient.grain > 0.005) {
      const grainRect = figma.createRectangle()
      grainRect.name = 'Film Grain'
      grainRect.resize(wrapper.width, wrapper.height)
      grainRect.x = 0
      grainRect.y = 0
      grainRect.fills = [
        {
          type: 'IMAGE',
          imageHash: grainHash,
          scaleMode: 'TILE',
          scalingFactor: 0.5,
          blendMode: 'OVERLAY',
          opacity: Math.min(0.45, gradient.grain * 2.6),
        },
      ]
      grainRect.constraints = { horizontal: 'SCALE', vertical: 'SCALE' }
      meshFrame.appendChild(grainRect)
    }

    // Place mesh behind any content
    wrapper.insertChild(0, meshFrame)
    return
  }

  // Default: 'native-fills' — 100% natively editable Figma radial/linear Paint stack
  wrapper.fills = buildNativeFigmaPaints(gradient, wrapper.width, wrapper.height, grainHash)
}

function buildCardEffects(
  gradient: GradientConfig,
  frame: FrameConfig,
  scaleFactor: number
): Effect[] {
  const effects: Effect[] = []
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

  if (frame.ambientGlow > 0.01) {
    effects.push({
      type: 'DROP_SHADOW',
      color: { r: heroRgb.r, g: heroRgb.g, b: heroRgb.b, a: 0.36 * frame.ambientGlow },
      offset: { x: 0, y: Math.round(10 * scaleFactor) },
      radius: Math.round(72 * scaleFactor * (0.6 + frame.ambientGlow * 0.7)),
      spread: 0,
      visible: true,
      blendMode: 'NORMAL',
    })
  }

  if (frame.shadow > 0.01) {
    // Broad tinted ambient shadow
    effects.push({
      type: 'DROP_SHADOW',
      color: {
        r: anchorRgb.r * 0.35,
        g: anchorRgb.g * 0.35,
        b: anchorRgb.b * 0.35,
        a: 0.32 * frame.shadow,
      },
      offset: { x: 0, y: Math.round(24 * scaleFactor * frame.shadow) },
      radius: Math.round(64 * scaleFactor * (0.4 + frame.shadow * 0.8)),
      spread: 0,
      visible: true,
      blendMode: 'NORMAL',
    })
    // Crisp tight contact shadow
    effects.push({
      type: 'DROP_SHADOW',
      color: { r: 0, g: 0, b: 0, a: 0.2 * frame.shadow },
      offset: { x: 0, y: Math.round(6 * scaleFactor * frame.shadow) },
      radius: Math.round(16 * scaleFactor),
      spread: 0,
      visible: true,
      blendMode: 'NORMAL',
    })
  }

  return effects
}

async function buildChromeBar(
  bezel: 'macos' | 'browser',
  width: number,
  height: number,
  title: string,
  isDarkMedia: boolean,
  sf: number
): Promise<FrameNode> {
  const bar = figma.createFrame()
  bar.name = bezel === 'browser' ? 'Browser Bar' : 'Window Bar'
  bar.setPluginData(ROLE_KEY, 'bezel-bar')
  bar.resize(width, height)
  bar.clipsContent = true
  bar.fills = [
    {
      type: 'SOLID',
      color: isDarkMedia ? hexToRgb('#1C1D22') : hexToRgb('#F4F4F6'),
    },
  ]

  // Traffic light circles
  const dotSize = Math.max(6, Math.round(11 * sf))
  const dotY = Math.round((height - dotSize) * 0.5)
  const startX = Math.round(14 * sf)
  const gap = Math.round(18 * sf)
  const colors = ['#FF5F57', '#FEBC2E', '#28C840']
  colors.forEach((hex, idx) => {
    const dot = figma.createEllipse()
    dot.name = idx === 0 ? 'Close' : idx === 1 ? 'Minimize' : 'Zoom'
    dot.resize(dotSize, dotSize)
    dot.x = startX + idx * gap
    dot.y = dotY
    dot.fills = [{ type: 'SOLID', color: hexToRgb(hex) }]
    bar.appendChild(dot)
  })

  // Bottom hairline divider
  const divider = figma.createRectangle()
  divider.name = 'Divider'
  divider.resize(width, Math.max(1, Math.round(sf)))
  divider.x = 0
  divider.y = height - Math.max(1, Math.round(sf))
  divider.fills = [
    {
      type: 'SOLID',
      color: isDarkMedia ? { r: 1, g: 1, b: 1 } : { r: 0, g: 0, b: 0 },
      opacity: 0.08,
    },
  ]
  bar.appendChild(divider)

  const font = await loadSafeFont()
  if (bezel === 'browser') {
    const pillW = Math.min(Math.round(width * 0.44), Math.round(320 * sf))
    const pillH = Math.round(height * 0.56)
    const pill = figma.createFrame()
    pill.name = 'URL Bar'
    pill.resize(pillW, pillH)
    pill.x = Math.round((width - pillW) * 0.5)
    pill.y = Math.round((height - pillH) * 0.5)
    pill.cornerRadius = Math.round(6 * sf)
    pill.fills = [
      {
        type: 'SOLID',
        color: isDarkMedia ? { r: 1, g: 1, b: 1 } : { r: 0, g: 0, b: 0 },
        opacity: isDarkMedia ? 0.08 : 0.055,
      },
    ]
    if (font) {
      const txt = figma.createText()
      txt.fontName = font
      txt.fontSize = Math.max(10, Math.round(12 * sf))
      const slug =
        title
          .toLowerCase()
          .replace(/\.[^.]+$/, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'preview'
      txt.characters = `${slug}.app`
      txt.fills = [
        {
          type: 'SOLID',
          color: isDarkMedia ? { r: 1, g: 1, b: 1 } : { r: 0, g: 0, b: 0 },
          opacity: 0.6,
        },
      ]
      txt.x = Math.round((pillW - txt.width) * 0.5)
      txt.y = Math.round((pillH - txt.height) * 0.5)
      pill.appendChild(txt)
    }
    bar.appendChild(pill)
  } else if (font) {
    const txt = figma.createText()
    txt.fontName = font
    txt.fontSize = Math.max(10, Math.round(12 * sf))
    txt.characters = title
    txt.fills = [
      {
        type: 'SOLID',
        color: isDarkMedia ? { r: 1, g: 1, b: 1 } : { r: 0, g: 0, b: 0 },
        opacity: 0.58,
      },
    ]
    txt.x = Math.round((width - txt.width) * 0.5)
    txt.y = Math.round((height - txt.height) * 0.5)
    bar.appendChild(txt)
  }

  return bar
}

function persistMetadata(
  wrapper: FrameNode,
  outputMode: FigmaOutputMode,
  gradient: GradientConfig,
  frame: FrameConfig
) {
  const persisted: PersistedFigmaConfig = {
    version: 1,
    outputMode,
    gradient,
    frame,
  }
  wrapper.setPluginData(CONFIG_KEY, JSON.stringify(persisted))
  wrapper.setRelaunchData({
    edit: 'Edit harmonized gradient & frame',
  })
}

async function handleApply(msg: Extract<UiToPluginMessage, { type: 'apply' }>) {
  const { action, outputMode, gradient, frame, isDarkMedia, shaderPngBytes, grainPngBytes } = msg
  const sel = figma.currentPage.selection
  const selectedNode = sel[0] ?? null
  const existingWrapper = selectedNode ? findFramingWrapper(selectedNode) : null

  // Case 1: Standalone backdrop-only OR nothing selected
  if (action === 'backdrop-only' || !selectedNode) {
    let targetFrame: FrameNode
    if (existingWrapper && !findRoleChild(existingWrapper, 'content')) {
      targetFrame = existingWrapper
    } else {
      targetFrame = figma.createFrame()
      targetFrame.name = `framing — ${gradient.preset}`
      const ratioObj = ASPECT_RATIOS.find((r) => r.id === frame.aspectRatio)
      const w = 1200
      const h = ratioObj && ratioObj.ratio ? Math.round(w / ratioObj.ratio) : 900
      targetFrame.resize(w, h)
      const center = figma.viewport.center
      targetFrame.x = Math.round(center.x - w * 0.5)
      targetFrame.y = Math.round(center.y - h * 0.5)
      figma.currentPage.appendChild(targetFrame)
    }

    const sf = targetFrame.width / 1600
    targetFrame.clipsContent = true
    targetFrame.cornerRadius = Math.round((frame.outerRadius ?? 0) * sf)
    applyBackdropToFrame(targetFrame, outputMode, gradient, shaderPngBytes, grainPngBytes)
    persistMetadata(targetFrame, outputMode, gradient, frame)

    figma.currentPage.selection = [targetFrame]
    figma.viewport.scrollAndZoomIntoView([targetFrame])
    postToUi({
      type: 'apply-complete',
      message: 'Created editable gradient backdrop',
      isExistingFraming: true,
    })
    return
  }

  // Case 2: Wrap selected node OR update existing framing wrapper non-destructively
  let wrapper: FrameNode
  let contentNode: SceneNode
  let parentContainer: BaseNode & ChildrenMixin
  let insertIndex: number | null = null
  let originX: number
  let originY: number

  if (existingWrapper) {
    wrapper = existingWrapper
    const foundContent = findRoleChild(existingWrapper, 'content')
    if (!foundContent) {
      // Wrapper has no content child; just update its backdrop
      const sf = wrapper.width / 1600
      wrapper.cornerRadius = Math.round((frame.outerRadius ?? 0) * sf)
      applyBackdropToFrame(wrapper, outputMode, gradient, shaderPngBytes, grainPngBytes)
      persistMetadata(wrapper, outputMode, gradient, frame)
      postToUi({
        type: 'apply-complete',
        message: 'Updated gradient frame',
        isExistingFraming: true,
      })
      return
    }
    contentNode = foundContent
    parentContainer = (wrapper.parent as BaseNode & ChildrenMixin) ?? figma.currentPage
    originX = wrapper.x + wrapper.width * 0.5
    originY = wrapper.y + wrapper.height * 0.5

    // Rescue live content node before rebuilding bezel/card container cleanly
    wrapper.appendChild(contentNode)
    for (const child of [...wrapper.children]) {
      if (child !== contentNode) child.remove()
    }
  } else {
    contentNode = selectedNode
    parentContainer = (selectedNode.parent as BaseNode & ChildrenMixin) ?? figma.currentPage
    if ('children' in parentContainer) {
      const idx = parentContainer.children.indexOf(selectedNode)
      if (idx >= 0) insertIndex = idx
    }
    originX = selectedNode.x + selectedNode.width * 0.5
    originY = selectedNode.y + selectedNode.height * 0.5

    wrapper = figma.createFrame()
    wrapper.name = `framing — ${selectedNode.name}`
    if (insertIndex !== null) {
      parentContainer.insertChild(insertIndex, wrapper)
    } else {
      parentContainer.appendChild(wrapper)
    }
  }

  contentNode.setPluginData(ROLE_KEY, 'content')

  const mediaW = Math.max(1, contentNode.width)
  const mediaH = Math.max(1, contentNode.height)
  const sf = Math.max(0.5, mediaW / 1200)

  const pad = Math.round(frame.padding * sf)
  const chromeH =
    frame.bezel === 'macos'
      ? Math.round(34 * sf)
      : frame.bezel === 'browser'
        ? Math.round(44 * sf)
        : 0
  const glassInset = frame.bezel === 'glass' ? Math.round(14 * sf) : 0
  const cardW = mediaW + glassInset * 2
  const cardH = mediaH + glassInset * 2 + chromeH

  // Compute wrapper dimensions honoring aspect ratio if set
  const ratioObj = ASPECT_RATIOS.find((r) => r.id === frame.aspectRatio)
  let wrapW = Math.round(cardW + pad * 2)
  let wrapH = Math.round(cardH + pad * 2)
  if (ratioObj && ratioObj.ratio !== null) {
    const currentRatio = wrapW / wrapH
    if (currentRatio < ratioObj.ratio) {
      wrapW = Math.round(wrapH * ratioObj.ratio)
    } else {
      wrapH = Math.round(wrapW / ratioObj.ratio)
    }
  }

  wrapper.resize(wrapW, wrapH)
  wrapper.x = Math.round(originX - wrapW * 0.5)
  wrapper.y = Math.round(originY - wrapH * 0.5)
  wrapper.clipsContent = true
  wrapper.cornerRadius = Math.round((frame.outerRadius ?? 0) * (wrapW / 1600))

  // Build framed media card container (preserving original live Figma node inside!)
  const card = figma.createFrame()
  card.name = 'Framed Media'
  card.setPluginData(ROLE_KEY, 'card')
  card.resize(cardW, cardH)
  card.clipsContent = true
  card.cornerRadius = Math.round(frame.radius * sf)
  card.effects = buildCardEffects(gradient, frame, sf)

  if (frame.bezel === 'glass') {
    card.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 }, opacity: 0.24 }]
    card.strokes = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 }, opacity: 0.45 }]
    card.strokeWeight = Math.max(1, Math.round(1.5 * sf))
    card.strokeAlign = 'INSIDE'

    const innerMask = figma.createFrame()
    innerMask.name = 'Media Mask'
    innerMask.resize(mediaW, mediaH)
    innerMask.x = glassInset
    innerMask.y = glassInset
    innerMask.clipsContent = true
    innerMask.cornerRadius = Math.max(0, Math.round((frame.radius - 6) * sf))
    innerMask.fills = []
    innerMask.appendChild(contentNode)
    contentNode.x = 0
    contentNode.y = 0
    card.appendChild(innerMask)
  } else if (frame.bezel === 'macos' || frame.bezel === 'browser') {
    card.fills = []
    card.strokes = [
      {
        type: 'SOLID',
        color: isDarkMedia ? { r: 1, g: 1, b: 1 } : { r: 0, g: 0, b: 0 },
        opacity: 0.1,
      },
    ]
    card.strokeWeight = Math.max(1, Math.round(sf))
    card.strokeAlign = 'INSIDE'

    const chrome = await buildChromeBar(
      frame.bezel,
      cardW,
      chromeH,
      contentNode.name,
      isDarkMedia,
      sf
    )
    chrome.x = 0
    chrome.y = 0
    card.appendChild(chrome)

    card.appendChild(contentNode)
    contentNode.x = 0
    contentNode.y = chromeH
  } else {
    card.fills = []
    card.strokes = [
      {
        type: 'SOLID',
        color: isDarkMedia ? { r: 1, g: 1, b: 1 } : { r: 0, g: 0, b: 0 },
        opacity: isDarkMedia ? 0.1 : 0.06,
      },
    ]
    card.strokeWeight = Math.max(1, Math.round(sf))
    card.strokeAlign = 'INSIDE'
    card.appendChild(contentNode)
    contentNode.x = 0
    contentNode.y = 0
  }

  // Position card using 9-point alignment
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

  card.x = Math.round(
    horiz === 'left' ? pad : horiz === 'right' ? wrapW - pad - cardW : (wrapW - cardW) * 0.5
  )
  card.y = Math.round(
    vert === 'top' ? pad : vert === 'bottom' ? wrapH - pad - cardH : (wrapH - cardH) * 0.5
  )

  wrapper.appendChild(card)

  // Apply chosen gradient mode (Native Fills, Editable Mesh Blobs, or Exact Shader Image)
  applyBackdropToFrame(wrapper, outputMode, gradient, shaderPngBytes, grainPngBytes)
  persistMetadata(wrapper, outputMode, gradient, frame)

  figma.currentPage.selection = [wrapper]
  figma.viewport.scrollAndZoomIntoView([wrapper])

  postToUi({
    type: 'apply-complete',
    message: existingWrapper ? 'Updated framing wrapper' : 'Wrapped selection in framing',
    isExistingFraming: true,
  })
}

figma.on('selectionchange', () => {
  sendCurrentSelection().catch(() => {})
})

figma.ui.onmessage = async (msg: UiToPluginMessage) => {
  try {
    if (msg.type === 'ready' || msg.type === 'refresh-selection') {
      await sendCurrentSelection()
    } else if (msg.type === 'apply') {
      await handleApply(msg)
    }
  } catch (err) {
    postToUi({
      type: 'error',
      message: (err as Error).message || 'Unexpected Figma plugin error',
    })
  }
}
