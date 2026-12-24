import { ChangeBotAvatarHost } from '../components/agent/ChangeBotAvatarDialog'
import { StepUpPrompt } from '../components/MfaCodeDialog'
import { AgentSetupHost } from '../views/onboarding/setup/AgentSetupHost'
import { BoxPaywallHost } from '../views/settings/BoxPaywall'

// Load account-scoped dialogs with the workspace that can open them.
export default function WorkspaceDialogs() {
  return (
    <>
      <BoxPaywallHost />
      <AgentSetupHost />
      <ChangeBotAvatarHost />
      <StepUpPrompt />
    </>
  )
}
