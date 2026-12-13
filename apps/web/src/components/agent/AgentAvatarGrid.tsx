import clsx from 'clsx'
import { useRef, useState } from 'react'

import { t } from '../../i18n'
import { BOT_AVATARS, newPixelAvatarId, botAvatarName } from '../../lib/botAvatars'
import { encodePixelAvatar, resolvePixelAvatar } from '../../../../../packages/pixel-avatar/recipe'
import { avatarColors } from '../../../../../packages/pixel-avatar/palette'
import {
  pixelShapes,
  pixelFaces,
  pixelAnimations,
  pixelAccessories,
} from '../../lib/pixel-avatar/engine'
import type { PixelAvatar } from '../../lib/pixel-avatar/engine'

import { BotAvatarImage } from './BotAvatarImage'

import type { BotAvatarFile } from '../../lib/botAvatars'
import type React from 'react'

const COLUMNS = 7
const PRESETS = BOT_AVATARS.map((file) => newPixelAvatarId(botAvatarName(file)))

/** Every bot avatar as one radio group; arrow keys move through the grid. */
export function AgentAvatarGrid({
  value,
  onChange,
  onPreview,
}: {
  /** Absent when no character is picked, as for a Bot wearing a photo. */
  value?: BotAvatarFile
  onChange: (file: BotAvatarFile) => void
  /** The avatar under the pointer, or null once it leaves the grid. */
  onPreview: (file: BotAvatarFile | null) => void
}) {
  const tiles = useRef<(HTMLButtonElement | null)[]>([])
  const avatar = value ? resolvePixelAvatar(value) : undefined
  const selectedValue = avatar ? encodePixelAvatar(avatar) : undefined
  const [customizing, setCustomizing] = useState(false)
  const [focused, setFocused] = useState(Math.max(0, PRESETS.indexOf(selectedValue ?? '')))

  function update(patch: Partial<PixelAvatar>) {
    if (!avatar) return
    onPreview(null)
    onChange(encodePixelAvatar({ ...avatar, ...patch }))
  }

  function move(event: React.KeyboardEvent) {
    const last = PRESETS.length - 1
    const steps: Partial<Record<string, number>> = {
      ArrowRight: focused + 1,
      ArrowLeft: focused - 1,
      ArrowDown: focused + COLUMNS,
      ArrowUp: focused - COLUMNS,
      Home: 0,
      End: last,
    }
    const next = steps[event.key]

    if (next === undefined) return
    event.preventDefault()
    const index = Math.min(Math.max(next, 0), last)

    // Radio groups select as focus moves, so the preview follows the keys.
    setFocused(index)
    onChange(PRESETS[index])
    tiles.current[index]?.focus()
  }

  return (
    <div className="flex flex-col gap-2">
      {!customizing && (
        <div
          role="radiogroup"
          aria-label={t('Avatar')}
          onKeyDown={move}
          onPointerLeave={() => onPreview(null)}
          className="grid justify-center gap-1"
          style={{ gridTemplateColumns: `repeat(${String(COLUMNS)}, minmax(0, 2.5rem))` }}
        >
          {PRESETS.map((file, index) => {
            const selected = file === selectedValue
            const recipe = resolvePixelAvatar(file)
            const label = `${avatarColors[recipe.color].label} ${pixelShapes[recipe.shape].label}`

            return (
              <button
                key={file}
                ref={(node) => {
                  tiles.current[index] = node
                }}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={label}
                title={label}
                tabIndex={
                  selected || (!PRESETS.includes(selectedValue ?? '') && index === 0) ? 0 : -1
                }
                onFocus={() => setFocused(index)}
                onPointerEnter={() => onPreview(file)}
                onClick={() => onChange(file)}
                className={clsx(
                  'group/tile flex aspect-square w-full max-w-10 items-center justify-center rounded-lg outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-line-focus',
                  selected ? 'bg-state-selected ring-1 ring-line-focus' : 'hover:bg-state-hover',
                )}
              >
                <BotAvatarImage
                  file={file}
                  className="aspect-square h-auto w-full max-w-8 object-contain transition-transform duration-150 ease-out group-hover/tile:scale-110 motion-reduce:transition-none motion-reduce:group-hover/tile:scale-100"
                />
              </button>
            )
          })}
        </div>
      )}
      <div className="flex items-center justify-between">
        <button
          type="button"
          className="rounded-md px-2 py-1 text-xs text-secondary hover:bg-state-hover"
          onClick={() => {
            onPreview(null)
            onChange(newPixelAvatarId(crypto.randomUUID()))
          }}
        >
          {t('Randomize')}
        </button>
      </div>
      {avatar && (
        <details
          className="rounded-md border border-line-control p-2"
          onToggle={(event) => {
            setCustomizing(event.currentTarget.open)
            onPreview(null)
          }}
        >
          <summary className="cursor-pointer text-xs font-medium text-secondary">
            {t('Customize avatar')}
          </summary>
          <div className="mt-3 flex flex-col gap-3">
            {customizing && (
              <div className="flex justify-center rounded-lg bg-state-hover">
                <BotAvatarImage file={selectedValue!} idle className="size-20" />
              </div>
            )}
            <AvatarOptions
              label="Shape"
              options={pixelShapes}
              value={avatar.shape}
              onChange={(shape) => update({ shape })}
            />
            <fieldset className="m-0 min-w-0 border-0 p-0">
              <legend className="mb-1 text-xs text-tertiary">{t('Color')}</legend>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('Color')}>
                {Object.entries(avatarColors).map(([key, color]) => (
                  <button
                    key={key}
                    type="button"
                    title={color.label}
                    aria-label={color.label}
                    aria-pressed={avatar.color === key}
                    className={clsx(
                      'size-5 rounded-md border',
                      avatar.color === key
                        ? 'ring-2 ring-line-focus'
                        : 'hover:ring-1 hover:ring-line-control',
                    )}
                    style={{ background: color.base, borderColor: color.shade }}
                    onClick={() => update({ color: key as PixelAvatar['color'] })}
                  />
                ))}
              </div>
            </fieldset>
            <AvatarOptions
              label="Face"
              options={pixelFaces}
              value={avatar.face}
              onChange={(face) => update({ face })}
            />
            <AvatarOptions
              label="Animation"
              options={pixelAnimations}
              value={avatar.animation}
              onChange={(animation) => update({ animation })}
            />
            <AvatarOptions
              label="Accessory"
              options={pixelAccessories}
              value={avatar.accessory}
              onChange={(accessory) => update({ accessory })}
            />
            <div className="flex gap-3 text-xs text-secondary">
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={avatar.blush}
                  onChange={(e) => update({ blush: e.target.checked })}
                />
                {t('Blush')}
              </label>
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={avatar.outline}
                  onChange={(e) => update({ outline: e.target.checked })}
                />
                {t('Outline')}
              </label>
            </div>
          </div>
        </details>
      )}
    </div>
  )
}

function AvatarOptions<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: Record<T, string | { label: string }>
  value: T
  onChange: (value: T) => void
}) {
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="mb-1 text-xs text-tertiary">{label}</legend>
      <div className="flex flex-wrap gap-1">
        {(Object.keys(options) as T[]).map((key) => {
          const option = options[key]

          return (
            <button
              key={key}
              type="button"
              aria-pressed={key === value}
              className={clsx(
                'rounded-md border border-line-control px-2 py-1 text-xs',
                key === value
                  ? 'bg-state-selected text-main ring-1 ring-line-focus'
                  : 'text-secondary hover:bg-state-hover',
              )}
              onClick={() => onChange(key)}
            >
              {typeof option === 'string' ? option : option.label}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}
