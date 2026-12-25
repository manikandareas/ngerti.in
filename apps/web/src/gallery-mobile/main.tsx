// Mobile client prototype. ?screen=office&os=ios|android&theme=ink&offline=1&wall=1
import { createRoot } from 'react-dom/client'

import '../index.css'

import { Gallery } from './Gallery'
import './mobile.css'

const root = document.getElementById('root')

if (import.meta.env.DEV && root) createRoot(root).render(<Gallery />)
