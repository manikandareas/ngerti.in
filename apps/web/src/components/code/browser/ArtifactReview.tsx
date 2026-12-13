import { useBlobSource } from '../useBlobSource'
import { useCodeHost } from '../../../app/workspace/code/CodeContext'
import { t } from '../../../i18n'
import { Modal } from '../../Modal'
import { Button } from '../../ui/button'
import { toast } from '../../ui/toast'
import { saveArtifact } from './previewArtifacts'
import type { PreviewArtifact } from './previewArtifacts'

export function ArtifactReview({
  scope,
  sessionId,
  item,
  computer,
  dismiss,
  attached,
}: {
  scope: string
  sessionId: string
  item: PreviewArtifact
  computer: string
  dismiss: () => void
  attached: () => void
}) {
  const editor = useCodeHost()?.editor
  const media = useBlobSource(item.file)
  const video = item.file.type.startsWith('video/')
  const text = [
    item.note.trim(),
    (video ? t('Recording') : t('Screenshot')) + ' · ' + item.source + ' · ' + computer,
    item.position,
  ]
    .filter(Boolean)
    .join('\n')
  const discard = () => {
    saveArtifact(scope)
    dismiss()
  }

  return (
    <Modal
      open
      width={720}
      title={t('Review before attaching')}
      onClose={dismiss}
      description={t(
        'Check for private information. Only the attachment and note below go into this Task’s draft.',
      )}
      footer={
        <div className="flex flex-wrap justify-end gap-2 px-5 py-3">
          <Button variant="ghost" onClick={discard}>
            {t('Discard')}
          </Button>
          <Button variant="secondary" onClick={dismiss}>
            {t('Keep for later')}
          </Button>
          <Button
            onClick={() => {
              if (
                editor?.current?.sessionId !== sessionId ||
                !editor.current.attach(item.file, text)
              ) {
                toast.error(
                  t(
                    'Open the original Task and make sure its composer can accept another attachment.',
                  ),
                )

                return
              }
              discard()
              attached()
            }}
          >
            {t('Attach to draft')}
          </Button>
        </div>
      }
    >
      <div className="grid min-w-0 grid-cols-1 gap-3 px-5 py-4 text-xs text-secondary">
        {video ? (
          <video
            className="max-h-[40vh] w-full rounded-lg bg-surface"
            ref={media}
            playsInline
            controls
          />
        ) : (
          <img
            className="max-h-[40vh] w-full rounded-lg object-contain"
            ref={media}
            alt={t('Screenshot preview')}
          />
        )}
        <p className="break-words [overflow-wrap:anywhere]">
          {item.source} · {computer} {item.position && ' · ' + item.position}
        </p>
        <textarea
          className="min-h-16 w-full resize-y rounded-lg border border-line-control bg-surface px-3 py-2 text-sm text-main"
          aria-label={t('Preview comment')}
          maxLength={4000}
          placeholder={t('Describe the change…')}
          value={item.note}
          onChange={(event) => saveArtifact(scope, { ...item, note: event.target.value })}
        />
      </div>
    </Modal>
  )
}
