import { View } from 'react-native'

/** More files than this would leave slivers, so they share one bar. */
const MOST = 20

/** A segment for each file: white is open, green is read. */
export function Progress({
  files,
  current,
  read,
  label,
}: {
  files: number
  current: number
  /** For each file, whether every part of it was marked as read. */
  read: readonly boolean[]
  label: string
}) {
  const done = read.filter(Boolean).length

  return (
    <View
      accessible
      accessibilityLabel={label}
      accessibilityLiveRegion="polite"
      className="flex-row gap-1.5 px-5 py-2"
    >
      {files > MOST ? (
        <View className="h-1 flex-1 overflow-hidden rounded-full bg-white/25">
          <View
            style={{ width: `${(100 * done) / files}%` }}
            className="h-1 rounded-full bg-[#7ee2a8]"
          />
        </View>
      ) : (
        Array.from({ length: files }, (_, i) => (
          <View
            key={i}
            className={`h-1 flex-1 rounded-full ${
              read[i] ? 'bg-[#7ee2a8]' : i === current ? 'bg-white' : 'bg-white/25'
            }`}
          />
        ))
      )}
    </View>
  )
}
