// Redesign: a runtime's panel on the Computers page. The production card is the body as it is:
// its sign-in, update, fallback and usage controls are too many to redraw for a preview.
// shortcut: only the panel around the card is new (and redesign.css aligns its headings); redraw
// the card in the panel's sections if the redesign ships.
import { RuntimeInstanceCard } from '../../views/settings/RuntimeInstanceCard'

import { DetailPanel } from './DetailPanel'

import type { RuntimeInstance, RuntimeQuota } from '../../types/runtime'

export function RuntimePanel({
  teamId,
  instance,
  quota,
  isAdmin,
  onClose,
}: {
  teamId: string
  instance: RuntimeInstance
  quota?: RuntimeQuota
  isAdmin: boolean
  onClose: () => void
}) {
  return (
    <DetailPanel label={instance.label} kind="Runtime" onClose={onClose}>
      <RuntimeInstanceCard
        key={instance.id}
        teamId={teamId}
        instance={instance}
        quota={quota}
        isAdmin={isAdmin}
      />
    </DetailPanel>
  )
}
