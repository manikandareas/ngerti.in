import { useState } from 'react'

export function Logo({ src, name }: { src: string; name: string }) {
  const [failed, setFailed] = useState('')

  return (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] border border-line-control/70 bg-surface-sheet font-medium">
      {src && src !== failed ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          className="size-6 object-contain"
          onError={() => setFailed(src)}
        />
      ) : (
        name.slice(0, 1)
      )}
    </span>
  )
}
