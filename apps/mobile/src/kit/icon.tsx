import { useResolveClassNames } from 'uniwind'

import type { LucideIcon } from 'lucide-react-native'

export type { LucideIcon }

/** An icon coloured by a text class. It says nothing to a screen reader: its button does. */
export function Icon({
  of: Drawing,
  size = 22,
  stroke = 1.9,
  className = 'text-primary',
}: {
  of: LucideIcon
  size?: number
  stroke?: number
  className?: string
}) {
  const { color } = useResolveClassNames(className)

  return <Drawing size={size} strokeWidth={stroke} color={color} />
}
