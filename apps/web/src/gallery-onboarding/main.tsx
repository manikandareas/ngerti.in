import { createRoot } from 'react-dom/client'

import '../index.css'

const container = document.getElementById('root')

if (!container) throw new Error('Missing gallery container')
const root = createRoot(container)

import.meta.hot?.dispose(() => root.unmount())

// The dialog portals, focus trap and mobile breakpoints belong to the preview window.
if (window.parent !== window && location.search === '?preview') {
  void import('./stage').then(({ mount }) => mount(root))
} else {
  void import('./Gallery').then(({ Gallery }) => root.render(<Gallery />))
}
