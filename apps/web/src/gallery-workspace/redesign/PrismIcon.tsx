import { useId } from 'react'

import type { shortcuts } from './shortcuts'

type Destination = (typeof shortcuts)[number]['id']

const colors = {
  boards: ['#74d5ff', '#2880ed', '#1750c1'],
  code: ['#bb95ff', '#8655ef', '#5633bc'],
  integrations: ['#ffbf65', '#ff8153', '#da452d'],
}

export function PrismIcon({ name }: { name: Destination }) {
  const id = useId()
  const [light, base, shade] = colors[name]
  const paint = `url(#${id})`

  return (
    <svg
      aria-hidden
      width="30"
      height="30"
      viewBox="0 0 32 32"
      className="drop-shadow-sm motion-safe:transition-transform motion-safe:duration-[var(--duration-quick)] motion-safe:group-hover:-translate-y-0.5 motion-safe:group-focus-visible:-translate-y-0.5"
    >
      <defs>
        <linearGradient id={id} x1="0" x2=".8" y1="0" y2="1">
          <stop stopColor={light} />
          <stop offset=".65" stopColor={base} />
          <stop offset="1" stopColor={shade} />
        </linearGradient>
      </defs>
      {name === 'boards' && (
        <>
          <rect
            x="2.5"
            y="7"
            width="22"
            height="20"
            rx="5"
            transform="rotate(-13 13 17)"
            fill={shade}
          />
          <rect
            x="6.5"
            y="5"
            width="23"
            height="22"
            rx="5"
            fill={paint}
            stroke="white"
            strokeOpacity=".24"
          />
          <path d="M12 11v7m6-7v10m6-10v4" stroke="white" strokeLinecap="round" strokeWidth="3" />
        </>
      )}
      {name === 'code' && (
        <>
          <rect x="2" y="5" width="28" height="23" rx="6" fill={shade} />
          <rect
            x="2"
            y="4"
            width="28"
            height="22"
            rx="6"
            fill={paint}
            stroke="white"
            strokeOpacity=".24"
          />
          <path
            d="m9 11 5 4.5L9 20m8 0h6"
            stroke="white"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </>
      )}
      {name === 'integrations' && (
        <>
          <path d="M10.5 12V9a5.5 5.5 0 0 1 11 0v3" stroke={shade} strokeWidth="2.6" fill="none" />
          <path
            d="M5 11a3 3 0 0 1 3-2.6h16a3 3 0 0 1 3 2.6l1.6 13a4.5 4.5 0 0 1-4.5 5h-16A4.5 4.5 0 0 1 3.5 24z"
            fill={paint}
            stroke="white"
            strokeOpacity=".24"
          />
          <path
            d="M11 15a5 5 0 0 0 10 0"
            stroke="white"
            strokeWidth="2.5"
            strokeLinecap="round"
            fill="none"
          />
        </>
      )}
    </svg>
  )
}
