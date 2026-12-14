// Standalone visual workbench: real Ngertiin pages, with an isolated sample workspace.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import './fixtures'

import '../index.css'
import { USER, installFixtures } from './fixtures'
import { ToastProvider } from '../components/ui/ToastProvider'
import { ThemeProvider } from '../hooks/ThemeProvider'
import { CurrentUserContext } from '../hooks/useCurrentUser'
import { queryClient } from '../lib/query/client'

import './redesign/redesign.css'
import { putFilePreview } from '../lib/filePreviews'

import { Gallery } from './Gallery'

installFixtures()
document.documentElement.classList.add('web-shell')
queryClient.setDefaultOptions({ queries: { retry: false, refetchOnWindowFocus: false } })
putFilePreview(
  '~file-gallery-report',
  'Release readiness.md',
  '# Release readiness\n\n**Status: Ready for review**\n\n- Responsive layout verified\n- Design tokens updated\n- Accessibility review in progress\n\n## Next steps\n\nConfirm the mobile layout and publish the release notes.',
)

const root = createRoot(document.getElementById('root')!)

import.meta.hot?.dispose(() => root.unmount())
root.render(
  <QueryClientProvider client={queryClient}>
    <CurrentUserContext.Provider value={USER}>
      <ThemeProvider>
        <ToastProvider>
          <Gallery />
        </ToastProvider>
      </ThemeProvider>
    </CurrentUserContext.Provider>
  </QueryClientProvider>,
)
