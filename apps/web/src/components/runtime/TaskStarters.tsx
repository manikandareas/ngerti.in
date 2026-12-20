import { t } from '../../i18n'

const starters = [
  {
    label: 'Summarize',
    text: 'Summarize the following meeting notes. Separate decisions from next steps.',
    icon: (
      <>
        <path fill="#426481" d="M2 0h9v2h2v2h1v12H2z" />
        <path fill="#b3dafa" d="M3 1h7v4h3v10H3z" />
        <path fill="#eaf7ff" d="M3 1h6v5h3v8H3z" />
        <path fill="#5082ae" d="M5 4h3v1H5zM5 7h6v1H5zM5 10h6v1H5z" />
      </>
    ),
  },
  {
    label: 'Make a plan',
    text: 'Help me plan my work this week. Ask me about my priorities first.',
    icon: (
      <>
        <path fill="#395c50" d="M0 2h3V0h2v2h6V0h2v2h3v13H0z" />
        <path fill="#f0ffeb" d="M1 5h14v9H1z" />
        <path
          fill="#58b197"
          d="M1 3h14v3H1zM3 8h3v2H3zM7 8h2v2H7zM10 8h3v2h-3zM3 11h3v2H3zM7 11h2v2H7z"
        />
      </>
    ),
  },
  {
    label: 'Brainstorm',
    text: 'Give me five content ideas to introduce our team’s product to new users.',
    icon: (
      <>
        <path fill="#8f562e" d="M5 0h6v1h2v2h1v5h-2v2h-1v5H9v1H7v-1H5v-5H4V8H2V3h1V1h2z" />
        <path fill="#ffc14c" d="M5 1h6v1h1v1h1v5h-2v1h-1v2H6V9H5V8H3V3h1V2h1z" />
        <path fill="#fff7bd" d="M5 2h4v2H6v3H4V4h1zM6 12h4v2H6z" />
      </>
    ),
  },
]

export function TaskStarters({
  onPick,
  translate = t,
}: {
  onPick: (text: string) => void
  translate?: (key: string) => string
}) {
  return (
    <div
      className="flex flex-wrap items-center justify-center gap-1 @[400px]:gap-2.5"
      role="group"
      aria-label={translate('Task ideas')}
    >
      {starters.map(({ label, text, icon }) => (
        <button
          type="button"
          key={label}
          onClick={() => onPick(translate(text) + (label === 'Summarize' ? '\n' : ''))}
          className="flex items-center gap-1 rounded-full border border-line-control py-2 px-1.5 @[345px]:gap-1.5 @[345px]:px-2 text-xs font-medium text-secondary hover:bg-state-hover hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus @[400px]:px-3.5 @[400px]:text-[13px]"
        >
          <svg
            aria-hidden="true"
            className="hidden @[325px]:block"
            viewBox="0 0 16 16"
            width="16"
            height="16"
            shapeRendering="crispEdges"
          >
            {icon}
          </svg>
          {translate(label)}
        </button>
      ))}
    </div>
  )
}
