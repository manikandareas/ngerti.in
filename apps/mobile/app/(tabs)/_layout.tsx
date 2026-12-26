import { usePathname } from 'expo-router'
import { TabList, Tabs, TabSlot, TabTrigger } from 'expo-router/ui'

import { useServer } from '../../src/api/use-server'
import { useDecisions } from '../../src/features/deck/use-decisions'
import { Gate } from '../../src/features/shell/gate'
import { Dock, Tab } from '../../src/features/shell/tab-bar'
import { WorkspaceFrame } from '../../src/features/shell/workspace'

export default function TabsLayout() {
  const { waiting } = useDecisions()
  const path = usePathname()
  const server = useServer()?.server

  return (
    <Gate>
      <WorkspaceFrame key={server?.id}>
        <Tabs>
          <TabSlot />
          <TabList style={{ display: 'none' }}>
            <TabTrigger name="index" href="/" />
            <TabTrigger name="work" href="/work" />
            <TabTrigger name="code" href="/code" />
          </TabList>
          <Dock active={path === '/code' ? 'code' : path === '/work' ? 'work' : 'chats'}>
            <TabTrigger name="index" asChild>
              <Tab name="chats" />
            </TabTrigger>
            <TabTrigger name="work" asChild>
              <Tab name="work" badge={waiting.length} />
            </TabTrigger>
            <TabTrigger name="code" asChild>
              <Tab name="code" />
            </TabTrigger>
          </Dock>
        </Tabs>
      </WorkspaceFrame>
    </Gate>
  )
}
