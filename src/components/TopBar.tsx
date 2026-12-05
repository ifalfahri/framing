import React, { useRef } from 'react'
import {
  Check,
  Code2,
  Copy,
  Download,
  Moon,
  Sun,
  Upload,
} from 'lucide-react'
import type { MediaSource } from '../types/studio'

interface TopBarProps {
  samples: MediaSource[]
  activeMediaId: string
  onSelectSample: (sample: MediaSource) => void
  onUploadFile: (file: File) => void
  theme: 'dark' | 'light'
  onToggleTheme: () => void
  onOpenCode: () => void
  onOpenExport: () => void
  onQuickCopy: () => void
  copiedState: 'idle' | 'copying' | 'copied'
}

export const TopBar: React.FC<TopBarProps> = ({
  samples,
  activeMediaId,
  onSelectSample,
  onUploadFile,
  theme,
  onToggleTheme,
  onOpenCode,
  onOpenExport,
  onQuickCopy,
  copiedState,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  return (
    <header
      className="h-[52px] shrink-0 flex items-center justify-between px-4 gap-3 z-20"
      style={{
        background: 'var(--bg-panel)',
        borderBottom: '1px solid var(--border)',
      }}
    >
      {/* Left: Brand & Samples */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2 shrink-0 pr-1">
          <svg
            width="20"
            height="20"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
          >
            <rect
              x="1.5"
              y="1.5"
              width="17"
              height="17"
              rx="5"
              stroke="currentColor"
              strokeWidth="1.5"
              opacity="0.45"
            />
            <rect
              x="5"
              y="5"
              width="10"
              height="10"
              rx="2.5"
              fill="currentColor"
            />
          </svg>
          <span className="font-semibold tracking-tight text-[15px]">framing</span>
        </div>

        <div className="hidden md:block w-px h-4 shrink-0" style={{ background: 'var(--border)' }} />

        {/* Sample switcher pills */}
        <nav aria-label="Sample media" className="hidden lg:flex items-center gap-1 min-w-0">
          {samples.map((s) => {
            const active = s.id === activeMediaId
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelectSample(s)}
                className="px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                style={{
                  background: active ? 'var(--bg-active)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                {s.name}
              </button>
            )
          })}
        </nav>

        {/* Upload trigger */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) onUploadFile(file)
            e.target.value = ''
          }}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors shrink-0"
          style={{
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border)',
            color: 'var(--text-primary)',
          }}
          title="Upload an image or video, or press Cmd/Ctrl+V to paste"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Upload</span>
          <span
            className="hidden sm:inline font-mono-num text-[10px] px-1 py-0.2 rounded"
            style={{ background: 'var(--bg-hover)', color: 'var(--text-muted)' }}
          >
            ⌘V
          </span>
        </button>
      </div>

      {/* Right: Studio Actions */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light studio' : 'Switch to dark studio'}
          title={theme === 'dark' ? 'Switch to light studio' : 'Switch to dark studio'}
          className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer transition-colors"
          style={{
            color: 'var(--text-secondary)',
            background: 'transparent',
          }}
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={onOpenCode}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors"
          style={{
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border)',
            color: 'var(--text-primary)',
          }}
        >
          <Code2 className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Code</span>
        </button>

        <button
          type="button"
          onClick={onQuickCopy}
          disabled={copiedState === 'copying'}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors"
          style={{
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border)',
            color: 'var(--text-primary)',
          }}
          title="Copy wrapped PNG to clipboard"
        >
          {copiedState === 'copied' ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden sm:inline">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Copy</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenExport}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-opacity hover:opacity-90"
          style={{
            background: 'var(--accent-bg)',
            color: 'var(--accent-fg)',
          }}
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export</span>
        </button>
      </div>
    </header>
  )
}
