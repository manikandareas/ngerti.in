import { useState } from 'react'

import { initials, initialsFontSize } from '../lib/avatarInitials'
import { avatarGradient } from '../lib/avatarPalette'
import { defaultAvatar } from '../lib/defaultAvatar'
import { reportFrontendError } from '../lib/frontendErrorReporter'

type Props = {
  src?: string | null
  userId?: string
  teamId?: string
  name: string
  size?: number
  className?: string
}

export function Avatar({ src, userId, teamId, name, size = 28, className = '' }: Props) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const [failedDefault, setFailedDefault] = useState<string | null>(null)
  const custom = src && src !== failedSrc ? src : undefined
  const fallback = custom
    ? undefined
    : userId
      ? defaultAvatar('user', userId)
      : teamId
        ? defaultAvatar('team', teamId)
        : undefined
  const image = custom || (fallback && fallback !== failedDefault ? fallback : undefined)
  // Use circles for users and rounded squares otherwise. Yield to any `rounded-*` the consumer
  // passes — otherwise both utilities land on the element and the winner is
  // decided by stylesheet order, which e.g. leaves a rounded-square image
  // inside a circular (`rounded-full`) ring.
  const rounding = /(^|\s)rounded(-|\b)/.test(className)
    ? ''
    : userId
      ? 'rounded-full'
      : 'rounded-md'
  const text = initials(name)
  const gradient = avatarGradient(name)

  return (
    <div
      className={[
        rounding,
        'overflow-hidden flex shrink-0 items-center justify-center',
        image ? 'bg-transparent' : 'shadow-sm shadow-black/25',
        className,
      ].join(' ')}
      style={{
        width: size,
        height: size,
        ...(image
          ? null
          : {
              backgroundImage: `linear-gradient(to bottom right, ${gradient.from}, ${gradient.to})`,
            }),
      }}
    >
      {image ? (
        <img
          src={image}
          alt={name}
          referrerPolicy="no-referrer"
          width={size}
          height={size}
          className="w-full h-full object-cover"
          onError={() => {
            reportFrontendError({
              source: 'resource_load',
              phase: 'avatar_image_error',
              message: 'Avatar image failed to load.',
            })
            if (custom) setFailedSrc(custom)
            else setFailedDefault(image)
          }}
        />
      ) : (
        <span
          className="text-white font-semibold leading-none"
          style={{ fontSize: initialsFontSize(text, size) }}
        >
          {text}
        </span>
      )}
    </div>
  )
}
