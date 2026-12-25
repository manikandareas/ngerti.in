import { useLocalSearchParams } from 'expo-router'

import { TerminalScreen } from '../../src/features/terminal/screen'

export default function TerminalRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()

  return <TerminalScreen key={id} id={id} />
}
