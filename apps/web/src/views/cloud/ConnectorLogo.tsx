export const button =
  'rounded-lg border border-line-control px-2.5 py-1.5 text-xs text-main hover:bg-state-hover disabled:opacity-50'

export function Logo({ src, name }: { src: string; name: string }) {
  return (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line-control bg-surface">
      {src ? (
        <img src={src} alt="" loading="lazy" className="size-6 object-contain" />
      ) : (
        name.slice(0, 1)
      )}
    </span>
  )
}
