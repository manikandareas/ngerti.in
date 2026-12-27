import { expect, test } from 'bun:test'
import { localRuntimeStatusSchema } from './protocol'
import { deviceStreamRefusal } from './stream-refusal'

test('a browser file save needs a current personal host with both capabilities and enabled transfers', () => {
  const target = {
    userId: 'owner',
    actorId: 'owner',
    deviceId: 'laptop',
    teamId: 'team',
    purpose: 'browser' as const,
    browserDownload: true as const,
  }
  const enabled = localRuntimeStatusSchema.parse({
    mode: 'bridge',
    agents: {},
    capabilities: ['browser', 'files'],
    localDownload: true,
    localBrowser: true,
    browserDownload: true,
  })
  expect(deviceStreamRefusal(enabled, target)).toBeFalsy()
  for (const status of [
    undefined,
    { ...enabled, browserDownload: undefined },
    { ...enabled, localDownload: false },
    { ...enabled, localBrowser: false },
    { ...enabled, capabilities: ['browser' as const] },
    { ...enabled, capabilities: ['files' as const] },
  ])
    expect(deviceStreamRefusal(status, target)).toBeTruthy()
  expect(
    deviceStreamRefusal({ ...enabled, mode: 'full_runtime' }, { ...target, actorId: 'other' }),
  ).toBeTruthy()
  expect(
    deviceStreamRefusal(
      { ...enabled, localDownload: false },
      { ...target, browserDownload: undefined },
    ),
  ).toBeFalsy()
})
