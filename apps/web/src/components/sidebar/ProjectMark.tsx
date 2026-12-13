import { Avatar } from '../Avatar'

export function ProjectMark({ project }: { project: { name: string; icon?: string | null } }) {
  return project.icon ? (
    <span className="truncate text-xs" aria-hidden="true">
      {project.icon}
    </span>
  ) : (
    <Avatar name={project.name} size={14} className="rounded-[4px] shadow-none" />
  )
}
