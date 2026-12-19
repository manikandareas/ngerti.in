import { useState } from 'react'

import { BindAccountDialog } from '../BindAccountDialog'

import { IntegrationCatalog } from './team-home-table'

import type { TeamHomeViewProps } from './team-home-props'

export function TeamHomeView(props: TeamHomeViewProps) {
  const [binding, setBinding] = useState(false)

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <IntegrationCatalog {...props} onBind={() => setBinding(true)} />
      {binding && (
        <BindAccountDialog
          open
          teamId={props.teamId}
          initialProvider="instabox"
          onClose={() => setBinding(false)}
          onBound={props.onChanged}
        />
      )}
    </div>
  )
}
