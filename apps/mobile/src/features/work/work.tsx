// The Work tab: the day, the Board and the Goals.
import { Plus } from 'lucide-react-native'
import { useState } from 'react'
import { View } from 'react-native'

import { copy } from '../../copy'
import { TabHeader } from '../../kit/bars'
import { IconButton } from '../../kit/buttons'
import { Segmented } from '../../kit/segmented'
import { newTask } from '../talk/new-task'

import { BoardView } from './board-view'
import { GoalsView } from './goals-view'
import { Today } from './today'

const VIEWS = { today: Today, board: BoardView, goals: GoalsView } as const

export type WorkView = keyof typeof VIEWS

export function Work({ first = 'today' }: { first?: WorkView }) {
  const [view, setView] = useState(first)
  const words = copy().work
  const View_ = VIEWS[view]

  return (
    <View className="flex-1 bg-surface-canvas">
      <TabHeader title={words.title}>
        <IconButton icon={Plus} label={copy().talk.title} onPress={() => newTask.write()} />
      </TabHeader>
      <Segmented
        label={words.view}
        options={[
          ['today', words.views.today],
          ['board', words.views.board],
          ['goals', words.views.goals],
        ]}
        value={view}
        onChange={setView}
      />
      <View_ />
    </View>
  )
}
