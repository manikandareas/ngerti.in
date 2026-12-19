import { Component } from 'react'

import type { ReactNode } from 'react'

export class PreviewBoundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {}
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    return this.state.error ? (
      <div className="m-6 overflow-auto rounded-lg border border-line-control p-4 text-sm">
        <p className="font-medium">Preview failed</p>
        <pre className="mt-3 whitespace-pre-wrap text-xs text-secondary">
          {this.state.error.stack ?? this.state.error.message}
        </pre>
      </div>
    ) : (
      this.props.children
    )
  }
}

/** macOS window with an overlay titlebar, as the Tauri app draws it. */
export function DesktopFrame({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex h-full max-h-[820px] w-full max-w-[1280px] flex-col overflow-hidden rounded-[12px] border border-line-control shadow-2xl">
      <div
        className="pointer-events-none absolute left-[14px] top-[15px] z-50 flex gap-2"
        aria-hidden
      >
        <span className="size-3 rounded-full bg-[#ff5f57]" />
        <span className="size-3 rounded-full bg-[#febc2e]" />
        <span className="size-3 rounded-full bg-[#28c840]" />
      </div>
      {children}
    </div>
  )
}

/** Browser window: its chrome sits outside the page, so the page starts below it. */
export function WebFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full max-h-[820px] w-full max-w-[1280px] flex-col overflow-hidden rounded-[12px] border border-line-control shadow-2xl">
      <div className="flex h-9 shrink-0 items-center gap-3 border-b border-line-control bg-surface-sunken px-3">
        <div className="flex gap-1.5" aria-hidden>
          <span className="size-2.5 rounded-full bg-line-control" />
          <span className="size-2.5 rounded-full bg-line-control" />
          <span className="size-2.5 rounded-full bg-line-control" />
        </div>
        <div className="mx-auto w-full max-w-md truncate rounded-md bg-surface-primary px-3 py-1 text-center text-[11px] text-tertiary">
          app.ngertiin.com/onboarding
        </div>
      </div>
      {children}
    </div>
  )
}
