import { PixelIcon } from './DecisionIcon'

export function DecisionTitle({
  as: Tag = 'h3',
  children,
}: {
  as?: 'h1' | 'h3'
  children: string
}) {
  return (
    <Tag className="chat-ask-title selectable flex items-start gap-2 font-semibold text-main">
      <PixelIcon name="question" className="mt-1 shrink-0 text-secondary" />
      <span>{children}</span>
    </Tag>
  )
}
