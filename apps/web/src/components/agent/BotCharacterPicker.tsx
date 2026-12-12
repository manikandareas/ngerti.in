import { clsx } from 'clsx'
import { useRef } from 'react'
import { avatarColors } from '../../../../../packages/pixel-avatar/palette'
import { encodePixelAvatar, resolvePixelAvatar } from '../../../../../packages/pixel-avatar/recipe'
import {
  BOT_AVATAR_BACKGROUNDS,
  botAvatarBackgroundColor,
  botAvatarBackgroundLabel,
} from '../../lib/botAvatarBackgrounds'
import { BOT_AVATARS, botAvatarName, newPixelAvatarId } from '../../lib/botAvatars'
import {
  pixelAccessories,
  pixelAnimations,
  pixelFaces,
  pixelShapes,
} from '../../lib/pixel-avatar/engine'
import { BotAvatarImage } from './BotAvatarImage'
import type { BotAvatarBackground } from '../../lib/botAvatarBackgrounds'
import type { PixelAvatar } from '../../lib/pixel-avatar/engine'
import type { KeyboardEvent, ReactNode } from 'react'

const PRESETS = BOT_AVATARS.map((file) => newPixelAvatarId(botAvatarName(file)))
const COLUMNS = 7
const TRAITS = [
  ['Face', 'face', pixelFaces],
  ['Extra', 'accessory', pixelAccessories],
  ['Motion', 'animation', pixelAnimations],
  ['Shape', 'shape', pixelShapes],
] as const

export type Peek = { avatar?: string; background?: string }

const swatch =
  'size-6 rounded-full transition-transform duration-150 hover:scale-110 motion-reduce:transform-none aria-pressed:ring-2 aria-pressed:ring-line-focus aria-pressed:ring-offset-2 aria-pressed:ring-offset-surface-sheet'

function chip(on: boolean) {
  return clsx(
    'h-7 rounded-full px-2.5 text-[12px] transition-colors',
    on
      ? 'bg-state-selected font-medium text-main'
      : 'text-secondary shadow-[inset_0_0_0_1px_rgb(var(--color-line-control))] hover:bg-state-hover',
  )
}

/** "Mint Slime": what a character is, as the production grid titles its tiles. */
function caption(avatar: string) {
  const recipe = resolvePixelAvatar(avatar)

  return `${avatarColors[recipe.color].label} ${pixelShapes[recipe.shape].label}`
}

export function CharacterCaption({ avatar }: { avatar: string }) {
  return <>{caption(avatar)}</>
}

function Trait({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex items-start gap-3">
      <span className="w-[72px] shrink-0 pt-[5px] text-[12px] text-tertiary">{label}</span>
      <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">{children}</div>
    </div>
  )
}

/** Every ready-made character, as one radio group; arrow keys move through the grid. */
export function Characters({
  value,
  onPick,
  onPeek,
}: {
  value: string | undefined
  onPick: (avatar: string) => void
  onPeek: (peek: Peek) => void
}) {
  const tiles = useRef<(HTMLButtonElement | null)[]>([])
  const selected = value && encodePixelAvatar(resolvePixelAvatar(value))
  const current = PRESETS.indexOf(selected ?? '')

  function move(event: KeyboardEvent) {
    const steps: Partial<Record<string, number>> = {
      ArrowRight: 1,
      ArrowLeft: -1,
      ArrowDown: COLUMNS,
      ArrowUp: -COLUMNS,
    }
    const step = steps[event.key]

    if (step === undefined) return
    event.preventDefault()
    const index = Math.min(Math.max(Math.max(current, 0) + step, 0), PRESETS.length - 1)

    // Radio groups select as focus moves, so the stage follows the keys.
    onPick(PRESETS[index])
    tiles.current[index]?.focus()
  }

  return (
    <div
      role="radiogroup"
      aria-label="Character"
      onKeyDown={move}
      className="grid gap-1"
      style={{ gridTemplateColumns: `repeat(${String(COLUMNS)}, minmax(0, 1fr))` }}
    >
      {PRESETS.map((file, index) => (
        <button
          key={file}
          ref={(node) => {
            tiles.current[index] = node
          }}
          type="button"
          role="radio"
          aria-checked={file === selected}
          aria-label={caption(file)}
          title={caption(file)}
          tabIndex={file === selected || (current < 0 && index === 0) ? 0 : -1}
          onPointerEnter={() => onPeek({ avatar: file })}
          onClick={() => onPick(file)}
          className={clsx(
            'group/tile flex h-11 items-center justify-center rounded-xl outline-none transition-colors focus-visible:ring-2 focus-visible:ring-line-focus',
            file === selected ? 'bg-state-selected ring-1 ring-line-focus' : 'hover:bg-state-hover',
          )}
        >
          <BotAvatarImage
            file={file}
            className="size-8 transition-transform duration-150 ease-out group-hover/tile:-translate-y-0.5 group-hover/tile:scale-110 motion-reduce:transform-none"
          />
        </button>
      ))}
    </div>
  )
}

/** The parts of the picked character, and the tint it stands on. */
export function Customize({
  recipe,
  background,
  onAvatar,
  onBackground,
  onPeek,
}: {
  recipe: PixelAvatar
  background: string
  onAvatar: (avatar: string) => void
  onBackground: (background: BotAvatarBackground) => void
  onPeek: (peek: Peek) => void
}) {
  const changed = (patch: Partial<PixelAvatar>) => encodePixelAvatar({ ...recipe, ...patch })
  const option = (next: string) => ({
    onPointerEnter: () => onPeek({ avatar: next }),
    onClick: () => onAvatar(next),
  })

  return (
    <div className="flex flex-col gap-3 pb-1">
      <Trait label="Color">
        {Object.entries(avatarColors).map(([key, color]) => (
          <button
            key={key}
            type="button"
            aria-label={color.label}
            title={color.label}
            aria-pressed={recipe.color === key}
            {...option(changed({ color: key as PixelAvatar['color'] }))}
            className={swatch}
            style={{ background: color.base, boxShadow: `inset 0 -3px 0 ${color.shade}` }}
          />
        ))}
      </Trait>
      <Trait label="Background">
        {BOT_AVATAR_BACKGROUNDS.map((name) => {
          const color = botAvatarBackgroundColor(name)

          return (
            <button
              key={name}
              type="button"
              aria-label={botAvatarBackgroundLabel(name)}
              title={botAvatarBackgroundLabel(name)}
              aria-pressed={background === name}
              onPointerEnter={() => onPeek({ background: name })}
              onClick={() => onBackground(name)}
              className={clsx(swatch, !color && 'border border-dashed border-line-control')}
              style={color ? { background: color } : undefined}
            />
          )
        })}
      </Trait>
      {TRAITS.map(([label, key, options]) => (
        <Trait key={key} label={label}>
          {Object.entries(options as Record<string, string | { label: string }>).map(
            ([id, each]) => (
              <button
                key={id}
                type="button"
                aria-pressed={recipe[key] === id}
                {...option(changed({ [key]: id }))}
                className={chip(recipe[key] === id)}
              >
                {typeof each === 'string' ? each : each.label}
              </button>
            ),
          )}
        </Trait>
      ))}
      <Trait label="Details">
        {(
          [
            ['blush', 'Blush'],
            ['outline', 'Outline'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={recipe[key]}
            {...option(changed({ [key]: !recipe[key] }))}
            className={chip(recipe[key])}
          >
            {label}
          </button>
        ))}
      </Trait>
    </div>
  )
}
