import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { build } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdirSync, renameSync, rmSync, existsSync } from 'node:fs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const rootDir = resolve(__dirname, '..')
const distDir = resolve(__dirname, 'dist')

mkdirSync(distDir, { recursive: true })

console.log('1/2 Building Figma plugin UI (single-file bundle)...')
await build({
  root: rootDir,
  publicDir: false,
  configFile: false,
  plugins: [react(), tailwindcss(), viteSingleFile()],
  build: {
    outDir: distDir,
    emptyOutDir: true,
    target: 'es2020',
    assetsInlineLimit: 100000000,
    cssCodeSplit: false,
    rollupOptions: {
      input: resolve(__dirname, 'ui.html'),
    },
  },
})

// Move nested figma-plugin/ui.html -> dist/ui.html if Vite preserved input path
const nestedDir = resolve(distDir, 'figma-plugin')
const nestedUi = resolve(nestedDir, 'ui.html')
const flatUi = resolve(distDir, 'ui.html')
if (existsSync(nestedUi)) {
  renameSync(nestedUi, flatUi)
  rmSync(nestedDir, { recursive: true, force: true })
}

console.log('2/2 Building Figma sandbox controller (code.js)...')
await build({
  root: rootDir,
  publicDir: false,
  configFile: false,
  build: {
    outDir: distDir,
    emptyOutDir: false,
    target: 'es2017',
    lib: {
      entry: resolve(__dirname, 'src/code.ts'),
      formats: ['iife'],
      name: 'FramingFigmaPlugin',
      fileName: () => 'code.js',
    },
  },
})

console.log('✓ Figma plugin built cleanly into figma-plugin/dist/')
