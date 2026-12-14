import { Globe, ExternalLink } from 'lucide-react'
import { useState } from 'react'
import { api } from '../api'
import { PageMeta } from '../app/pageMeta'
import { Empty } from '../components/secondary-sidebar/rows'
import { Button } from '../components/ui/button'
import { toast } from '../components/ui/toast'
import { t } from '../i18n'
import { normalizeBrowserUrl } from '../lib/browserUrl'
import type { WebviewTag } from '../types/webview'

import { EmbeddedBrowserView } from './EmbeddedBrowserView'

/** The web/Tauri shell cannot host Electron's guest webview. Never present a sample page as loaded. */
export function BrowserView(props: Parameters<typeof EmbeddedBrowserView>[0]) {
  const native =
    typeof document !== 'undefined' &&
    typeof (document.createElement('webview') as Partial<WebviewTag>).getURL === 'function'

  return native ? <EmbeddedBrowserView {...props} /> : <ExternalBrowserPane {...props} />
}

function ExternalBrowserPane({ url, onNavigate }: Parameters<typeof EmbeddedBrowserView>[0]) {
  const [address, setAddress] = useState(url ?? '')
  const [current, setCurrent] = useState<string | undefined>(url)
  const [opened, setOpened] = useState(false)

  async function visit(value: string) {
    const normalized = normalizeBrowserUrl(value.trim())

    if (!/^https?:\/\//i.test(normalized)) return
    setAddress(normalized)
    setCurrent(normalized)
    setOpened(false)
    onNavigate?.(normalized)
    try {
      await api.appOpenExternal(normalized)
      setOpened(true)
    } catch (error) {
      toast.apiError(t('Could not open in browser'), error)
    }
  }

  return (
    <PageMeta
      pageKey="team.browser"
      title={current ?? t('Browser')}
      icon={<Globe className="size-3.5" />}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <form
          className="flex shrink-0 items-center gap-2 border-b border-line-control p-2"
          onSubmit={(event) => {
            event.preventDefault()
            void visit(address)
          }}
        >
          <Globe className="size-4 shrink-0 text-tertiary" />
          <input
            aria-label={t('Address')}
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            placeholder={t('Enter a URL')}
            className="h-8 min-w-0 flex-1 rounded-lg bg-state-selected px-2 text-[12px] text-main outline-none focus-visible:ring-2 focus-visible:ring-line-focus"
          />
          <button
            type="submit"
            disabled={!address.trim()}
            aria-label={t('Open in browser')}
            className="flex size-8 items-center justify-center rounded-md text-secondary hover:bg-state-hover disabled:opacity-40"
          >
            <ExternalLink className="size-4" />
          </button>
        </form>
        <Empty
          icon={<Globe />}
          title={opened ? t('Opened in your browser') : t('Open in your browser')}
          note={
            current ? (
              <span className="break-all">{current}</span>
            ) : (
              t('Enter a URL above to open a page.')
            )
          }
        >
          {current && !opened && (
            <Button size="sm" variant="secondary" onClick={() => void visit(current)}>
              {t('Open in browser')}
            </Button>
          )}
        </Empty>
      </div>
    </PageMeta>
  )
}
