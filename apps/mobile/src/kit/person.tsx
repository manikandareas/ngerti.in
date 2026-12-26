import { Image, View } from 'react-native'

import { T } from './text'

export function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join('')
    .toUpperCase()
}

/** A person: their photo, or the first letter of their name. */
export function Person({
  name,
  photo,
  size = 48,
}: {
  name: string
  photo?: string
  size?: number
}) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size }}
      className="shrink-0 items-center justify-center overflow-hidden rounded-full bg-avatar-sand"
    >
      {photo ? (
        <Image
          source={{ uri: photo }}
          accessibilityIgnoresInvertColors
          style={{ width: size, height: size }}
        />
      ) : (
        <T
          allowFontScaling={false}
          style={{ fontSize: size * 0.42, lineHeight: size * 0.56 }}
          className="font-semibold text-[#3f3a33]"
        >
          {Array.from(name.trim())[0]?.toUpperCase()}
        </T>
      )}
    </View>
  )
}
