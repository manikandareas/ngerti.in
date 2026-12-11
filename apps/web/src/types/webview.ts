// The members of Electron's `<webview>` element that the browser pane uses,
// declared here so the renderer does not depend on the `electron` package.

export type NativeImage = {
  getSize(): { width: number; height: number }
  isEmpty(): boolean
  resize(options: { width?: number; height?: number }): NativeImage
  toDataURL(): string
  toPNG(): Uint8Array
}

export type DidNavigateInPageEvent = Event & {
  isMainFrame: boolean
  url: string
}

export type DidFailLoadEvent = Event & {
  errorCode: number
  errorDescription: string
  validatedURL: string
  isMainFrame: boolean
}

export type PageTitleUpdatedEvent = Event & {
  title: string
  explicitSet: boolean
}

type Rectangle = { x: number; y: number; width: number; height: number }

type LifecycleEvent = 'dom-ready' | 'did-navigate' | 'did-start-loading' | 'did-stop-loading'

type WebviewListeners = {
  (event: 'did-navigate-in-page', listener: (event: DidNavigateInPageEvent) => void): void
  (event: 'did-fail-load', listener: (event: DidFailLoadEvent) => void): void
  (event: 'page-title-updated', listener: (event: PageTitleUpdatedEvent) => void): void
  (event: LifecycleEvent, listener: (event: Event) => void): void
}

export type WebviewTag = HTMLElement & {
  src: string
  addEventListener: WebviewListeners
  removeEventListener: WebviewListeners
  canGoBack(): boolean
  canGoForward(): boolean
  capturePage(rect?: Rectangle): Promise<NativeImage>
  executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>
  getTitle(): string
  getURL(): string
  getWebContentsId(): number
  goBack(): void
  goForward(): void
  reload(): void
  setZoomFactor(factor: number): void
  stop(): void
}

declare global {
  // eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- merges into the DOM's tag map
  interface HTMLElementTagNameMap {
    webview: WebviewTag
  }
}
