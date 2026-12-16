import { fileIcon, palette } from './fileTypeIcons'

export function FileTypeIcon({ path, size = 16 }: { path: string; size?: number }) {
  const { icon, color } = fileIcon(path)

  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox={icon.viewBox ?? '0 0 16 16'}
      className={color ? 'shrink-0' : 'shrink-0 text-tertiary'}
      style={color ? { color: palette[color] } : undefined}
    >
      <use href={`#${  icon.name}`} />
    </svg>
  )
}
