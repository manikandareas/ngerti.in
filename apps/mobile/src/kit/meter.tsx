import { View } from 'react-native'

/** A part of a whole. `value` runs from 0 to 1; `warn` is for one that nears its end. */
export function Meter({
  value,
  label,
  warn = false,
}: {
  value: number
  label: string
  warn?: boolean
}) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100)

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      className="h-2 overflow-hidden rounded-full bg-surface-sunken"
    >
      <View
        style={{ width: `${String(percent)}%` }}
        className={`h-full rounded-full ${warn ? 'bg-status-danger' : 'bg-accent-primary'}`}
      />
    </View>
  )
}
