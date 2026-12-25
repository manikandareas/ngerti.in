import { useLocalSearchParams } from 'expo-router'

import { Work } from '../../src/features/work/work'

import type { WorkView } from '../../src/features/work/work'

export default function WorkRoute() {
  const { view } = useLocalSearchParams<{ view?: WorkView }>()

  return <Work key={view} first={view} />
}
