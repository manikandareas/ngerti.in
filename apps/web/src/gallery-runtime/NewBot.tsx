import { useState } from 'react'

import { RuntimeModal } from '../components/runtime/RuntimeModal'
import { NewBotForm } from '../components/sidebar/NewChatButton'
import { Button } from '../components/ui/button'
import { toast } from '../components/ui/toast'
import { LocalAgentSetupCards } from '../views/onboarding/setup/LocalAgentsStep'

import { navigate } from './journeys'
import { teamId } from './samples'

import type { Sample } from './fixtures'

export function NewBot({ sample, close }: { sample: Sample; close: () => void }) {
  const [connecting, setConnecting] = useState(sample.route.current.screen === 'setup')
  const back = () => {
    setConnecting(false)
    sample.follow('bot')
  }

  return (
    <RuntimeModal
      scene={connecting ? 'computer' : 'hello'}
      open
      title={connecting ? 'Connect account' : 'New Bot'}
      width={connecting ? 600 : 460}
      onClose={connecting ? back : close}
    >
      <div className="titlebar-no-drag">
        {connecting && (
          <div className="space-y-4 px-5 pt-3 pb-5">
            <LocalAgentSetupCards teamId={teamId} onCloud={close} />
            <div className="flex justify-end">
              <Button variant="secondary" onClick={back}>
                Back
              </Button>
            </div>
          </div>
        )}
        <div hidden={connecting}>
          <NewBotForm
            teamId={teamId}
            onClose={close}
            onCreated={() => {
              close()
              toast.success('Simulasi selesai. Bot tidak disimpan.')
            }}
            onNeedRuntime={() => {
              setConnecting(true)
              sample.follow('setup')
            }}
            onImport={() => {
              navigate('import', 0)
            }}
          />
        </div>
      </div>
    </RuntimeModal>
  )
}
