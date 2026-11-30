type Props = {
  className?: string
  variant?: 'dark-bg' | 'white-bg'
}

export function NgertiinLogo({ className }: Props) {
  return (
    <img
      className={className}
      src="/ngertiin.png"
      alt=""
      aria-hidden="true"
    />
  )
}
