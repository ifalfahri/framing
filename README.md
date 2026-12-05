# framing

A client-side harmonized gradient studio for framing images and videos. Drop or paste any screenshot, photo, or clip and **framing** extracts a perceptual OKLCH palette, orients contrast automatically around your media's edges, and renders band-free WebGL2 gradients ready to export as high-res images, MP4/WebM video, or CSS/Tailwind/SVG code.

## Features

- **OKLCH Perceptual Harmonizer** — Chroma-weighted Oklab clustering pulls signature brand/scene accents without being drowned out by large neutral backgrounds, generating four semantic roles (*Deep Anchor*, *Hero Accent*, *Mid Tone*, *Glow Highlight*).
- **Edge-Aware Auto-Framing** — Samples perimeter luminance across all four corners of your media and anchors darker backdrop tones behind bright edges so cards pop cleanly.
- **Harmony Mode Switcher** — Switch between *Smart*, *Faithful*, *Complement*, *Analogous*, and *Contrast* modes, with per-swatch color picking, locking, shuffling, and live canvas eyedropper.
- **WebGL2 Oklab Shader Engine** — 7 adaptive media-driven presets (*Orbital Arc*, *Soft Mesh*, *Aurora Ribbons*, *Corner Spotlight*, *Editorial Wash*, *Ambient Aura*, *Radial Bloom*) with perceptual blending, anti-banding dithering, film grain, and interactive draggable focal points.
- **Full Mockup Studio** — Adjustable aspect ratios, padding, outer **Frame radius** & inner **Media radius**, 9-point alignment, drop shadow + color-matched ambient glow, window bezels (*Clean*, *Glass*, *macOS*, *Browser*), and WebGL2 3D perspective tilt.
- **100% Client-Side Exports** — Export wrapped images or gradient-only backdrops (`PNG` / `JPG` / `WebP` at `1x`, `2x`, `3x` + clipboard copy), wrapped video (`MP4` via WebCodecs + `mp4-muxer` with audio preserved, plus `WebM` fallback), and copyable `CSS (OKLab)` / `Tailwind` / `SVG` code.

## Development

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
```

## Figma Plugin

**framing** also ships as a local Figma plugin in `figma-plugin/` sharing the exact same OKLCH harmonizer and WebGL2 engine, with three output modes:

1. **Native Fills** *(default)* — Stacked native Figma `GRADIENT_RADIAL` / `GRADIENT_LINEAR` fills with Oklab-sampled intermediate stops so gradients stay luminous and **100% editable in Figma's Fill panel**.
2. **Mesh Blobs** — Clipped backdrop frame with draggable, recolorable `LAYER_BLUR` vector ellipses.
3. **Shader PNG** — Pixel-exact WebGL2 shader render with film grain.

Every wrapped frame also registers an **"Edit in framing"** relaunch button in Figma's right-hand Properties panel.

### Load in Figma Desktop

```bash
npm install
npm run plugin:build
```

Then in Figma Desktop: **Plugins → Development → Import plugin from manifest...** and select `figma-plugin/manifest.json`.

