import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Copy, Download, X } from 'lucide-react'
import type { GradientConfig } from '../types/studio'
import { generateCssCode, generateSvgCode, generateTailwindCode } from '../engine/codeExporter'

interface CodeModalProps {
  open: boolean
  onClose: () => void
  gradient: GradientConfig
  canvasWidth: number
  canvasHeight: number
  outerRadius: number
}

type CodeTab = 'css' | 'tailwind' | 'svg'

export const CodeModal: React.FC<CodeModalProps> = ({
  open,
  onClose,
  gradient,
  canvasWidth,
  canvasHeight,
  outerRadius,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const [tab, setTab] = useState<CodeTab>('css')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      dialog.showModal()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  // Fallback light-dismiss for browsers without <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const onCloseEvent = () => onClose()
    let pressedOutside = false
    const outside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect()
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
    }
    const onDown = (e: PointerEvent) => {
      pressedOutside = outside(e)
    }
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && outside(e)) dialog.close()
    }
    dialog.addEventListener('close', onCloseEvent)
    dialog.addEventListener('pointerdown', onDown)
    dialog.addEventListener('pointerup', onUp)
    return () => {
      dialog.removeEventListener('close', onCloseEvent)
      dialog.removeEventListener('pointerdown', onDown)
      dialog.removeEventListener('pointerup', onUp)
    }
  }, [onClose])

  const code = useMemo(() => {
    if (tab === 'tailwind') return generateTailwindCode(gradient, outerRadius)
    if (tab === 'svg') return generateSvgCode(gradient, canvasWidth, canvasHeight, outerRadius)
    return generateCssCode(gradient, outerRadius)
  }, [tab, gradient, canvasWidth, canvasHeight, outerRadius])

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code)
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  const handleDownloadSvg = () => {
    const svg = generateSvgCode(gradient, canvasWidth, canvasHeight, outerRadius)
    const blob = new Blob([svg], { type: 'image/svg+xml' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `framing-${gradient.preset}.svg`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 3000)
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="code-modal-title"
      className="studio-dialog"
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div
        className="flex items-center justify-between px-5 py-3.5"
        style={{ borderBottom: '1px solid var(--border)' }}
      >
        <h1 id="code-modal-title" className="text-sm font-semibold">
          Export gradient code
        </h1>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close code modal"
          className="p-1.5 rounded-lg cursor-pointer"
          style={{ color: 'var(--text-secondary)' }}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div
            className="inline-flex p-0.5 rounded-lg"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
          >
            {(
              [
                { id: 'css', label: 'CSS (OKLab)' },
                { id: 'tailwind', label: 'Tailwind' },
                { id: 'svg', label: 'SVG' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className="px-3 py-1 rounded-md text-xs font-medium cursor-pointer"
                style={{
                  background: tab === t.id ? 'var(--bg-active)' : 'transparent',
                  color: tab === t.id ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            {tab === 'svg' && (
              <button
                type="button"
                onClick={handleDownloadSvg}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
                style={{
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-primary)',
                }}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download .svg</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleCopy}
              autoFocus
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
              style={{ background: 'var(--accent-bg)', color: 'var(--accent-fg)' }}
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy snippet'}</span>
            </button>
          </div>
        </div>

        <pre
          className="font-mono-num text-[11.5px] leading-relaxed p-4 rounded-xl overflow-auto max-h-[360px] studio-scroll"
          style={{
            background: 'var(--bg-canvas)',
            border: '1px solid var(--border)',
            color: 'var(--text-primary)',
          }}
        >
          <code>{code}</code>
        </pre>
      </div>
    </dialog>
  )
}
