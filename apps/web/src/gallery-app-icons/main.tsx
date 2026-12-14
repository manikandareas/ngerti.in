import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import './app-icons.css'

import { AppIconStudio } from './AppIconStudio'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppIconStudio />
  </StrictMode>,
)
