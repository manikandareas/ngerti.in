import { useSyncExternalStore } from 'react'

import { agentSetup } from '../../views/onboarding/setup/agentSetupStore'
import { RuntimeModal } from '../runtime/RuntimeModal'

import type { ComponentProps } from 'react'

/** Keep the unfinished Bot in place until the computer setup closes. */
export function NewBotModal(props: ComponentProps<typeof RuntimeModal>) {
  const setup = useSyncExternalStore(agentSetup.subscribe, agentSetup.current)

  return <RuntimeModal {...props} suspended={Boolean(setup)} />
}
