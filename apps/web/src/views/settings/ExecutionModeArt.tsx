import type { DesktopMode } from '../../workspace-oauth'

/** The lit terminal marks where the runtime lives. Only bridge mode links both machines. */
export function ExecutionModeArt({ mode }: { mode: DesktopMode }) {
  const bridge = mode === 'device_bridge'
  const local = mode === 'full_local_runtime'
  return (
    <svg
      aria-hidden
      viewBox="0 0 260 124"
      className="mode-art"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <g opacity=".12" strokeWidth=".85">
        {[-2, -1, 0, 1, 2].map((i) => (
          <path key={i} transform={`translate(${i * 34} 0)`} d="M42 41l176 88M42 129l176-88" />
        ))}
      </g>
      {bridge && (
        <g className="mode-signal">
          <path d="M78 75l27 13 34-17 33 16" strokeDasharray="3 4" strokeWidth="2" />
          <circle cx="105" cy="88" r="3" fill="currentColor" />
          <circle cx="139" cy="71" r="3" fill="currentColor" />
        </g>
      )}
      {!local && (
        <g transform={bridge ? 'translate(62 72) scale(.79)' : 'translate(130 77)'}>
          {[0, -15, -30].map((y) => (
            <g key={y} transform={`translate(0 ${y})`} fill="var(--machine-surface)">
              <path d="M-41 0V12L0 32l41-20V0L0-20Z" />
              <path d="M-41 0L0 20 41 0 0-20Z" fill="currentColor" fillOpacity=".055" />
              <path d="M0 20v12l41-20V0Z" fill="currentColor" fillOpacity=".12" />
              <path d="M-34 9l15 7.5" opacity=".5" />
              <path d="M-11 20.5l2 1" strokeWidth="3" className="mode-signal" />
              <path d="M8 21l24-12" opacity=".35" />
            </g>
          ))}
          <g transform="translate(0 -30) scale(1 .55) rotate(45)" className="mode-signal">
            <rect
              x="-12"
              y="-12"
              width="24"
              height="24"
              rx="4"
              fill="currentColor"
              fillOpacity=".14"
            />
            <path d="M-6-4l4 4-4 4M1 4h6" strokeWidth="2.5" />
          </g>
        </g>
      )}
      {!bridge && !local && <path d="M75 66v-8m-4 4h8m98-23v-8m-4 4h8" opacity=".45" />}
      {(bridge || local) && (
        <g
          transform={bridge ? 'translate(194 77) scale(.78)' : 'translate(130 83)'}
          fill="var(--machine-surface)"
        >
          <path d="M-54 1l52-23 57 28v4L5 35l-59-29Z" />
          <path d="M-3-22L2-70Q3-74 7-72L60-46Q63-45 62-40L55 6Z" />
          <path d="M6-65L57-40 52-1 2-25Z" fill="currentColor" fillOpacity=".07" />
          <path d="M-54 1L5 30l50-24-58-28Z" fill="var(--machine-surface)" />
          <path d="M-42 2l33-16L36 8 4 24Z" fill="currentColor" fillOpacity=".12" stroke="none" />
          <path d="M-34 3l29 14m-22-18L2 13M-20-4 9 10M-13-7 16 7" opacity=".5" />
          <path d="M-54 1L5 30l50-24" fill="none" />
          <g transform="matrix(1 .49 -.1 1 29 -33)" className="mode-signal" strokeWidth="2.2">
            {bridge ? (
              <path d="M-7-9L8 0 1 2-2 9Z" fill="currentColor" />
            ) : (
              <path d="M-12-7l7 7-7 7M1 7h12" />
            )}
          </g>
        </g>
      )}
    </svg>
  )
}
