import { avatarGradient, nameHash } from '../../lib/avatarPalette'

// A mirrored 3×6 pattern on an 8×8 grid, so each pixel is exactly 2px at 16px.
function pixelCells(name: string) {
  const bits = (nameHash(name) >>> 8) & 0x3ffff || 0x2d2d
  const cells: [number, number][] = []

  for (let i = 0; i < 18; i++) {
    if (!(bits & (1 << i))) continue
    const x = i % 3
    const y = Math.floor(i / 3)

    cells.push([1 + x, 1 + y], [6 - x, 1 + y])
  }

  return cells
}

export function ProjectMark({ project }: { project: { name: string; icon?: string | null } }) {
  if (project.icon)
    return (
      <span className="size-4 shrink-0 truncate text-center text-xs" aria-hidden="true">
        {project.icon}
      </span>
    )

  return (
    <svg
      viewBox="0 0 8 8"
      width={16}
      height={16}
      shapeRendering="crispEdges"
      aria-hidden="true"
      className="shrink-0 rounded-[2px]"
      style={{ background: avatarGradient(project.name).from }}
    >
      {pixelCells(project.name).map(([x, y]) => (
        <rect key={y * 8 + x} x={x} y={y} width={1} height={1} fill="white" fillOpacity={0.9} />
      ))}
    </svg>
  )
}
