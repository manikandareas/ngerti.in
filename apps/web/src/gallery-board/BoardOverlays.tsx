import { Button } from '../components/ui/button'

export function ModalShell({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: React.ReactNode
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl border border-line-control bg-surface-raised p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="mb-3 text-[15px] font-semibold text-primary">{title}</h2>
        {children}
      </div>
    </div>
  )
}

export function ToastBanner({ message }: { message: string }) {
  return (
    <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-line-control bg-surface-raised px-4 py-2 text-[12.5px] text-primary shadow-xl">
      {message}
    </div>
  )
}

export function TaskPreviewModal({
  preview,
  onClose,
}: {
  preview: { sessionId: string; title: string; kind: 'work' | 'review'; projectName: string | null }
  onClose: () => void
}) {
  return (
    <ModalShell
      title={preview.kind === 'review' ? 'Linked Review Task' : 'Linked Work Task'}
      onClose={onClose}
    >
      <div className="space-y-2 text-[12.5px]">
        <div className="flex items-center gap-2 font-mono text-[12px] text-link">
          <span>{preview.sessionId}</span>
          {preview.projectName && (
            <span className="rounded bg-surface-sunken px-1.5 py-0.5 font-sans text-[11px] text-secondary">
              Project: {preview.projectName}
            </span>
          )}
        </div>
        <div className="font-medium text-primary">{preview.title}</div>
        <p className="leading-relaxed text-secondary">
          In the real app, this opens the bound Ngertiin Task conversation (with owner-scoped
          transcript privacy respected on Team boards).
        </p>
      </div>
      <div className="mt-4 flex justify-end">
        <Button size="sm" variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </ModalShell>
  )
}
