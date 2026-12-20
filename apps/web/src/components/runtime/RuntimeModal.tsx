import { Modal } from '../Modal'

import { Scenery } from './Scenery'

import type { Scene } from './Scenery'
import type { ComponentProps } from 'react'

export function RuntimeArtwork({ scene }: { scene: Scene }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none shrink-0 overflow-hidden [&>svg]:max-h-[min(20dvh,148px)] [&>svg]:overflow-visible [@media(max-height:400px)]:hidden"
    >
      <Scenery scene={scene} />
    </div>
  )
}

export function RuntimeModal({ scene, ...props }: ComponentProps<typeof Modal> & { scene: Scene }) {
  return (
    <Modal
      {...props}
      appearance="prompt"
      headerDivider={false}
      headerArtwork={<RuntimeArtwork scene={scene} />}
    />
  )
}
