import { createRoot } from 'react-dom/client'

import '../index.css'

const container = document.getElementById('root')

if (!container) throw new Error('Missing gallery container')
const root = createRoot(container)

import.meta.hot?.dispose(() => root.unmount())

// A separate document keeps the actual modal focus trap, backdrop and menus inside the preview.
if (window.parent !== window && location.search === '?preview') {
  void import('./stage').then(({ mount }) => mount(root))
} else {
  void import('./Gallery').then(({ Gallery }) => root.render(<Gallery />))
}
