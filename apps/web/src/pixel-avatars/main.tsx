import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import './pixel-avatars.css'

import { PixelAvatarLab } from './PixelAvatarLab'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PixelAvatarLab />
  </StrictMode>,
)
