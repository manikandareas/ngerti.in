import { useEffect, useRef } from 'react'

import { botAvatarName } from '../../lib/botAvatars'
import { createAvatar } from '../../lib/ngertiin-avatar/config'
import { mountAvatar } from '../../lib/ngertiin-avatar/controller'

import type { BotAvatarFile } from '../../lib/botAvatars'
import type { AvatarController } from '../../lib/ngertiin-avatar/controller'
import type { CSSProperties } from 'react'

import '../../lib/ngertiin-avatar/avatar.css'

export function BotAvatarImage({
  file,
  looping = false,
  className = '',
  style,
}: {
  file: BotAvatarFile
  looping?: boolean
  className?: string
  style?: CSSProperties
}) {
  const host = useRef<HTMLSpanElement>(null)
  const controller = useRef<AvatarController | null>(null)

  useEffect(() => {
    if (!host.current) return

    const avatar = mountAvatar(host.current, createAvatar(botAvatarName(file)))
    controller.current = avatar
    return () => {
      avatar.dispose()
      controller.current = null
    }
  }, [file])

  useEffect(() => {
    controller.current?.setLoading(looping)
  }, [file, looping])

  return (
    <span
      aria-hidden="true"
      ref={host}
      className={`ngertiin-avatar ${className}`}
      style={style}
      onPointerEnter={() => {
        if (!looping) controller.current?.play('boop')
      }}
    />
  )
}
