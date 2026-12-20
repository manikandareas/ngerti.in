import { useState } from 'react'

import { AddAgentDialog } from '../../../views/settings/AddAgentDialog'

import type { RuntimeInstance } from '../../../types/runtime'

/** The composer's "Add new agent": the dialog opens in place and selects what it added. */
export function useAddAgent(
  teamId: string | undefined,
  select: (runtimeId: string) => void,
  firstChatAccounts?: readonly RuntimeInstance[],
) {
  const [open, setOpen] = useState(false)

  return {
    dialog: open && teamId && (
      <AddAgentDialog
        teamId={teamId}
        onClose={() => setOpen(false)}
        onAdded={select}
        firstChatAccounts={firstChatAccounts}
      />
    ),
    control: teamId ? { onAddAgent: () => setOpen(true) } : {},
  }
}
