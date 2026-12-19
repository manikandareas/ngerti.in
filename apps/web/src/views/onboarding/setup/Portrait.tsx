import { ChevronLeft, ChevronRight, Dices } from 'lucide-react'

import { SproutSprite } from '../../../components/secondary-sidebar/OfficeCharacters'

import { BotAvatarImage } from '../../../components/agent/BotAvatarImage'
import { firstAvatar } from './firstAvatar'

const colors = ['#ff9c73', '#57d69f', '#64bdef', '#af77e4', '#ee78b0']

export type Look = { ears: number; color: number }

export function Buddy({ look }: { look: Look }) {
  return <BotAvatarImage idle file={firstAvatar(look)} className="size-full" />
}

export function Portrait({
  look,
  setLook,
  name,
}: {
  look: Look
  setLook: (value: Look) => void
  name: string
}) {
  const cycle = (by: number) => setLook({ ...look, ears: (look.ears + by + 3) % 3 })

  return (
    <div className="min-w-0">
      <div className="gb-scene relative isolate overflow-hidden rounded-2xl">
        <svg
          viewBox="0 0 120 102"
          className="absolute inset-0 size-full"
          shapeRendering="crispEdges"
          aria-hidden
        >
          <path fill="#ffdeb0" d="M0 0h120v102H0z" />
          <path fill="#cf8963" d="M0 0h120v3H0zM0 3h3v74H0zm117 0h3v74h-3zM0 70h120v4H0z" />
          <path fill="#965453" d="M20 8h80v53H20z" />
          <path fill="#fff2cf" d="M22 10h76v49H22z" />
          <path fill="#8cd1ea" d="M24 12h72v45H24z" />
          <path fill="#bde8ed" d="M24 28h72v29H24z" />
          <path
            fill="#fff5cf"
            d="M28 23h5v-3h4v-3h7v3h4v3h5v3H28zm42 8h5v-4h4v-2h6v2h3v4h5v3H70z"
          />
          <path fill="#70af9d" d="M24 44h5v-5h5v-4h7v4h6v5h24v-4h7v-3h5v-4h9v3h4v21H24z" />
          <path fill="#fff1db" d="M59 11h2v47h-2zM24 31h72v2H24zM17 58h86v3H17z" />
          <path fill="#b36950" d="M17 61h86v2H17zM0 74h120v28H0z" />
          <path fill="#edab74" d="M0 75h120v7H0zm0 8h120v8H0zm0 9h120v10H0z" />
          <path stroke="#bc7656" d="M15 74v8m85-8v8M32 82v9m57-9v9M6 91v11m101-11v11" />
          <path fill="#975358" d="M8 65h15v4H8zm2 4h11v9H10z" />
          <path fill="#ff9760" d="M9 66h13v2H9zm2 4h9v6h-9z" />
          <g transform="translate(7 46) scale(.7)">
            <SproutSprite />
          </g>
          <path fill="#68404a" d="M90 67h24v11H90z" />
          <path fill="#7babbb" d="M91 68h22v3H91z" />
          <path fill="#fff2cf" d="M93 72h20v2H93z" />
          <path fill="#ff906b" d="M91 75h21v2H91z" />
          <path fill="#fff2cf" d="M96 58h10v8H96zm10 1h3v5h-3z" />
          <path fill="#85483a" d="M97 58h8v2h-8z" />
        </svg>
        <div className="gb-buddy" key={look.ears}>
          <Buddy look={look} />
        </div>
        <button aria-label="Previous avatar" className="left-3" onClick={() => cycle(-1)}>
          <ChevronLeft size={17} />
        </button>
        <button aria-label="Next avatar" className="right-3" onClick={() => cycle(1)}>
          <ChevronRight size={17} />
        </button>
        <span className="absolute bottom-[5%] left-1/2 max-w-[85%] -translate-x-1/2 truncate rounded-md bg-[#422e37] px-4 py-1 text-sm font-semibold text-white">
          {name}
        </span>
      </div>
      <div className="mt-4 flex items-center justify-center gap-3">
        {colors.map((color, i) => (
          <button
            key={color}
            aria-label={['Peach', 'Mint', 'Sky', 'Lilac', 'Rose'][i]}
            aria-pressed={look.color === i}
            className="size-5 cursor-pointer rounded-full aria-pressed:outline-2 aria-pressed:outline-offset-2"
            style={{ background: color }}
            onClick={() => setLook({ ...look, color: i })}
          />
        ))}
        <button
          aria-label="Shuffle avatar"
          className="cursor-pointer border-l border-line-control pl-3 text-secondary"
          onClick={() =>
            setLook({
              ears: (look.ears + 1 + (crypto.getRandomValues(new Uint8Array(1))[0] % 2)) % 3,
              color: (look.color + 1 + (crypto.getRandomValues(new Uint8Array(1))[0] % 4)) % 5,
            })
          }
        >
          <Dices size={18} />
        </button>
      </div>
    </div>
  )
}
