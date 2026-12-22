import { useContext, useEffect, useState } from 'react'

import { api } from '../../api'
import { t } from '../../i18n'
import { ChatMediaContext, transferFailure } from '../agent/panel/chatMedia'
import { DownloadGroups } from '../agent/panel/DownloadGroups'
import { UploadedFilesCard } from '../agent/panel/uploadedFilesCard'
import { Button } from '../ui/button'

import type { channelFiles } from './postFiles'
import type { TransferFailure } from '../agent/panel/chatMedia'
import type { FileTransferGroup } from '../../types'

// Loading and failed share one box, so a row keeps its height and the chat its place.
const BOX =
  'relative flex h-20 w-52 max-w-full flex-col items-center justify-center gap-1 overflow-hidden rounded-xl bg-surface-sunken px-3 text-center text-[12px] text-tertiary ring-1 ring-inset ring-line-control'

type Pushed = { groups: FileTransferGroup[]; failure: TransferFailure | null }

/** An agent's pushed files, drawn as the files its own chat shows. */
function PushedFiles({
  teamId,
  channelId,
  groupIds,
}: {
  teamId: string
  channelId: string
  groupIds: readonly string[]
}) {
  const cache = useContext(ChatMediaContext)
  const [attempt, setAttempt] = useState(0)
  const [pushed, setPushed] = useState<Pushed | null>(() => {
    const known = groupIds.map((groupId) => {
      const scope = { teamId, groupId, channelId }

      return cache?.peek(scope) ?? cache?.peekFailure(scope)?.kind
    })

    return known.every((result) => result !== undefined) ? pushedOf(known) : null
  })
  // A stable key for the effect: the ids come from the post.
  const ids = groupIds.join(',')

  useEffect(() => {
    let live = true

    void Promise.all(
      ids
        .split(',')
        .map((groupId) =>
          (
            cache?.resolve({ teamId, groupId, channelId }, attempt > 0) ??
            api.fileTransferResolve({ teamId, groupId, channelId })
          ).catch(transferFailure),
        ),
    ).then((results) => {
      if (live) setPushed(pushedOf(results))
    })

    return () => {
      live = false
    }
  }, [cache, teamId, channelId, ids, attempt])

  if (pushed === null)
    return (
      <div aria-hidden="true" className={BOX}>
        <span className="chat-image-wave" />
      </div>
    )

  return (
    <>
      <DownloadGroups groups={pushed.groups} teamId={teamId} channelId={channelId} />
      {pushed.failure && (
        <div role="status" className={BOX}>
          {pushed.failure === 'gone' ? (
            t('File expired — no longer available.')
          ) : (
            <>
              {t('Files unavailable')}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setPushed(null)
                  setAttempt((n) => n + 1)
                }}
              >
                {t('Retry')}
              </Button>
            </>
          )}
        </div>
      )}
    </>
  )
}

function pushedOf(results: readonly (FileTransferGroup | TransferFailure)[]): Pushed {
  return {
    groups: results.filter((result) => typeof result !== 'string'),
    // Offer the retry when it can bring any of them back.
    failure: results.includes('error') ? 'error' : results.includes('gone') ? 'gone' : null,
  }
}

/** A post's files, drawn with the conversation's cards. */
export function ChannelFiles({
  files,
  teamId,
  channelId,
  mine,
}: {
  files: ReturnType<typeof channelFiles>
  teamId: string
  channelId: string
  mine: boolean
}) {
  return (
    <>
      {files.uploads.map((part, i) => (
        <UploadedFilesCard
          key={`u${String(i)}`}
          part={part}
          teamId={teamId}
          channelId={channelId}
          alignEnd={mine}
        />
      ))}
      {files.downloads.length > 0 && (
        <PushedFiles teamId={teamId} channelId={channelId} groupIds={files.downloads} />
      )}
    </>
  )
}
