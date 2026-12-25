import { Text } from 'react-native'

import type { TextProps } from 'react-native'

/** Body text. `className` can change the size and the colour. */
export function T({ className = '', ...props }: TextProps) {
  return <Text className={`kit-text ${className}`} {...props} />
}
