export function SkillIcon() {
  return (
    <span
      aria-hidden
      className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-avatar-peach text-onattention"
    >
      <svg className="size-6 fill-current" viewBox="0 0 16 16" shapeRendering="crispEdges">
        <path d="M3 1h11v11h-1v2h1v1H3v-1H2V2h1z" />
        <path className="text-accent-primary" d="M3 2h10v9H3z" />
        <path
          className="text-avatar-sand"
          d="M3 12h9v2H3zM9 3h1v2h1v1h1v1h-1v1h-1v2H9V8H8V7H7V6h1V5h1z"
        />
        <path d="M5 2h1v9H5zM4 12h2v1H4z" opacity=".34" />
        <path className="text-accent-primary" d="M8 12h2v4H9v-1H8z" />
      </svg>
    </span>
  )
}
