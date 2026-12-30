import './preferences'
import { createRoot } from 'react-dom/client'

import '../index.css'

import { ink, params, section, design } from './options'

const mount = document.getElementById('root')

if (!mount) throw new Error('Missing gallery root')
const root = createRoot(mount)

document.documentElement.classList.toggle('light', !ink)
document.documentElement.lang = 'id'
if (params.has('preview')) {
  document.documentElement.classList.toggle('web-shell', section !== 'sidebar')
  if (design === 'actual') {
    const { installPreview } = await import('./fixtures')

    installPreview()
    const { Actual } = await import('./Actual')

    root.render(<Actual />)
  } else {
    const { Preview } = await import('./Preview')

    root.render(<Preview />)
  }
} else {
  const { Gallery } = await import('./Gallery')

  root.render(<Gallery />)
}
import.meta.hot?.dispose(() => root.unmount())
