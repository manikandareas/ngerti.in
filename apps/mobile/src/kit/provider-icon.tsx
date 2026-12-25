import Svg, { Path } from 'react-native-svg'
import { useResolveClassNames } from 'uniwind'

import { marks } from './provider-marks'

/** The mark of the agent that runs a Task; Claude Code's when it is unknown, as on the web. */
export function ProviderIcon({ of, size = 20 }: { of?: string; size?: number }) {
  const { color } = useResolveClassNames('text-secondary')
  const name = of && Object.hasOwn(marks, of) ? (of as keyof typeof marks) : 'claude-code'
  const { box, d } = marks[name]

  return (
    <Svg width={size} height={size} viewBox={box}>
      {d.map((path, i) => (
        <Path
          key={path}
          d={path}
          fill={name === 'claude-code' ? '#D97757' : (color as string)}
          fillRule="evenodd"
          opacity={name === 'opencode' && !i ? 0.4 : 1}
        />
      ))}
    </Svg>
  )
}
