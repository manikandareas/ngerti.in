import { TabList, Tabs, TabSlot, TabTrigger } from 'expo-router/ui'

import { useDecisions } from '../../src/features/deck/use-decisions'
import { Gate } from '../../src/features/shell/gate'
import { Tab, TabBar } from '../../src/features/shell/tab-bar'

export default function TabsLayout() {
  const { waiting } = useDecisions()

  return (
    <Gate>
      <Tabs>
        <TabSlot />
        <TabList asChild>
          <TabBar>
            <TabTrigger name="index" href="/" asChild>
              <Tab name="office" badge={waiting.length} />
            </TabTrigger>
            <TabTrigger name="chats" href="/chats" asChild>
              <Tab name="chats" />
            </TabTrigger>
            <TabTrigger name="code" href="/code" asChild>
              <Tab name="code" />
            </TabTrigger>
          </TabBar>
        </TabList>
      </Tabs>
    </Gate>
  )
}
