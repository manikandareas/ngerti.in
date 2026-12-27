import { useState } from 'react'
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated'

import { Bubble } from './bubble'
import { useReply } from './live'

import type { BubbleProps } from './bubble'
import type { Place } from './read'
import type { Post } from './types'

/** Animate once, only for an arrival at the visible end of an already loaded chat. */
export function useArrival(post: Post | undefined, ready: boolean, visible: boolean) {
  const reduced = useReducedMotion()
  const [opened] = useState(Date.now)
  const [tail, setTail] = useState<{ id?: string; animate: boolean }>()

  if (ready && (!tail || tail.id !== post?.id)) {
    const animate = !!tail && !!post && post.at >= opened && visible && !reduced

    setTail({ id: post?.id, animate })
  } else if (tail?.animate && (!visible || reduced)) setTail({ ...tail, animate: false })

  return tail?.animate ? tail.id : undefined
}

const arrival = FadeIn.duration(140).withInitialValues({ opacity: 0.45 })

export function Message({
  place,
  fresh,
  ...props
}: BubbleProps & { place?: Place; fresh: boolean }) {
  const bubble =
    place && props.post.state === 'streaming' ? (
      <Reply place={place} {...props} />
    ) : (
      <Bubble {...props} />
    )

  return fresh ? <Animated.View entering={arrival}>{bubble}</Animated.View> : bubble
}

function Reply({ place, ...props }: BubbleProps & { place: Place }) {
  const parts = useReply(place, props.post.id)

  return <Bubble {...props} post={parts ? { ...props.post, parts } : props.post} />
}
