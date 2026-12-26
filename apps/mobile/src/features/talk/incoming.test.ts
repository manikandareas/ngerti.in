import { clearSharedPayloads, getResolvedSharedPayloadsAsync, getSharedPayloads } from 'expo-sharing'

import { copy } from '../../copy'

import { discardShare, incoming } from './incoming'

const mockFile = { uri: 'file:///cache/report.pdf', size: 20, exists: true }

jest.mock('expo-sharing', () => ({
  clearSharedPayloads: jest.fn(),
  getSharedPayloads: jest.fn(),
  getResolvedSharedPayloadsAsync: jest.fn(),
}))
jest.mock('expo-file-system', () => ({ File: jest.fn(() => mockFile) }))
jest.mock('../../api/files', () => ({ MAX_FILE_BYTES: 100_000_000 }))

const raw = jest.mocked(getSharedPayloads)
const resolve = jest.mocked(getResolvedSharedPayloadsAsync)

test('dismissing clears native data regardless of field order and preserves a newer share', () => {
  const original = [{ shareType: 'text' as const, value: 'one' }]

  raw.mockReturnValue([{ value: 'two', shareType: 'text' }])
  discardShare(original)
  expect(clearSharedPayloads).not.toHaveBeenCalled()
  raw.mockReturnValue([{ value: 'one', shareType: 'text' }])
  discardShare(original)
  expect(clearSharedPayloads).toHaveBeenCalledTimes(1)
})

test('shared links and text remain editable without fetching their destination', async () => {
  raw.mockReturnValue([{ shareType: 'url', value: 'https://example.org' }])
  expect(await incoming()).toEqual({ text: 'https://example.org', files: [] })
  raw.mockReturnValue([{ shareType: 'text', value: 'check this' }])
  expect(await incoming()).toEqual({ text: 'check this', files: [] })
  raw.mockReturnValue([
    { shareType: 'url', value: 'https://example.org' },
    { shareType: 'file', value: 'content://report' },
  ])
  expect(await incoming()).toBe(copy().chat.pickFailed)
  expect(resolve).not.toHaveBeenCalled()
})

test('a caption accompanies a local file and size is checked on disk', async () => {
  const file = { shareType: 'file' as const, value: 'content://report' }

  raw.mockReturnValue([{ shareType: 'text', value: 'check this' }, file])
  resolve.mockResolvedValue([
    {
      ...file,
      contentType: 'file',
      contentUri: mockFile.uri,
      originalName: 'report.pdf',
      contentMimeType: 'application/pdf',
      contentSize: null,
    },
  ])
  expect(await incoming()).toEqual({
    text: 'check this',
    files: [{ uri: mockFile.uri, fileName: 'report.pdf', mediaType: 'application/pdf', size: 20 }],
  })
  mockFile.size = 100_000_001
  expect(await incoming()).toBe(copy().chat.tooBig('report.pdf'))
  resolve.mockResolvedValue([])
  expect(await incoming()).toBe(copy().chat.pickFailed)
})
