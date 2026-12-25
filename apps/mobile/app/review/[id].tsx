import { useLocalSearchParams } from 'expo-router'

import { Review } from '../../src/features/review/screen'

export default function ReviewRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()

  return <Review key={id} id={id} />
}
