import { createRoot } from 'react-dom/client'

import '../../index.css'
import { Gallery } from './Gallery'
import './inspector.css'

const root = document.getElementById('root')

if (import.meta.env.DEV && root) createRoot(root).render(<Gallery />)
