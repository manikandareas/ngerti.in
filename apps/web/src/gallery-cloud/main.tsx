// CLOUD-3 prototype. Compare three ways to show remaining allowances under ?screen=usage&variant=A|B|C.
import '../index.css'
import './gallery.css'
import { createRoot } from 'react-dom/client'

import { Playground } from './Playground'

const root = document.getElementById('root')

if (import.meta.env.DEV && root) createRoot(root).render(<Playground />)
