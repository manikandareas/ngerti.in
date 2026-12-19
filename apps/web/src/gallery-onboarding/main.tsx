// Onboarding workbench: the production flow, as web or desktop, on sample data.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import { installFixtures, USER } from './fixtures'

import '../index.css'
import { ToastProvider } from '../components/ui/ToastProvider'
import { ThemeProvider } from '../hooks/ThemeProvider'
import { CurrentUserContext } from '../hooks/useCurrentUser'
import { queryClient } from '../lib/query/client'

import { Gallery } from './Gallery'

installFixtures()
queryClient.setDefaultOptions({ queries: { retry: false, refetchOnWindowFocus: false } })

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
