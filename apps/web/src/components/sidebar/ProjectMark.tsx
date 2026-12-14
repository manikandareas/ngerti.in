import { Avatar } from '../Avatar'

export function ProjectMark({ project }: { project: { name: string; icon?: string | null } }) {
  return project.icon ? (
    <span className="size-4 shrink-0 truncate text-center text-xs" aria-hidden="true">
      {project.icon}
    </span>
  ) : (
    <Avatar name={project.name} size={16} className="shrink-0 rounded-[4px] shadow-none" />
  )
}
