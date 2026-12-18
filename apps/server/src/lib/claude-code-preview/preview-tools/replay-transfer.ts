import type { dispatch as send, DeviceToolDeps } from './device-tool'
import { createTransfer, finalizeTransfer, releaseTransfer } from '@/lib/file-transfer/service'
import { toolError } from '@/lib/mcp/protocol'
import { parseObjectId } from '@/lib/objectid'

import type { PreviewToolContext } from '../preview-tool-context'
import type { ToolResult } from '@/lib/mcp/protocol'

// Only the runtime receives the signed PUT. The model receives a transfer id,
// never a path, the video bytes or a bearer URL.
export async function deliverReplay(
  ctx: PreviewToolContext,
  descriptor: unknown,
  deviceId: string,
  deps: DeviceToolDeps,
  dispatch: typeof send,
): Promise<ToolResult> {
  const file = descriptor as { size?: number; mime?: string; truncated?: boolean }

  if (
    !ctx.streamId ||
    ctx.sharedChannel ||
    !file?.size ||
    !Number.isSafeInteger(file.size) ||
    file.size < 1 ||
    file.size > 64 * 1024 * 1024 ||
    !(file.mime === 'video/mp4' || file.mime === 'video/webm')
  )
    return toolError('Invalid browser recording.')
  const scope = {
    teamId: parseObjectId(ctx.teamId, 'teamId'),
    userId: ctx.userId,
    sessionId: ctx.sessionId,
    producerStreamId: ctx.streamId,
  }
  const fileName =
    'browser-replay-' + String(Date.now()) + (file.mime === 'video/mp4' ? '.mp4' : '.webm')
  let groupId: string | undefined

  try {
    const transfer = await createTransfer(scope, 'download', [
      { fileName, size: file.size, contentType: file.mime },
    ])

    groupId = transfer.groupId
    const uploadUrl = transfer.files[0]?.uploadUrl

    if (!uploadUrl) throw new Error('Missing upload destination')
    if (
      (await deps.owner(ctx, deviceId, 'browser')) !== ctx.userId ||
      !(await deps.devices(ctx, 'browser')).some((device) => device.deviceId === deviceId)
    )
      throw new Error('Access changed')
    const socket = deps.connect(ctx, deviceId, ctx.userId, 'browser')
    const uploaded = await dispatch(
      ctx,
      socket,
      {
        action: 'replay_upload',
        team: ctx.teamId,
        replayRun: ctx.streamId,
        url: uploadUrl,
      },
      { ...deps, approve: async () => false },
    )

    if (!uploaded.result || uploaded.result.isError) throw new Error('Upload failed')
    if ((await finalizeTransfer(scope, groupId)).status !== 'ready')
      throw new Error('Transfer unavailable')

    return {
      content: [
        { type: 'text', text: JSON.stringify({ groupId, fileName, truncated: !!file.truncated }) },
      ],
    }
  } catch {
    if (groupId) await releaseTransfer(scope, groupId).catch(() => {})

    return toolError('Could not deliver the recording. Do not claim the video is attached.')
  }
}
