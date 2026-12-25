import { listen } from './listen'

const mockListeners = new Map<string, (event: unknown) => void>()
const mockSpeech = {
  addListener: (name: string, listener: (event: unknown) => void) => {
    mockListeners.set(name, listener)

    return { remove: () => mockListeners.delete(name) }
  },
  getSupportedLocales: () => Promise.resolve({ locales: ['id-ID'], installedLocales: [] }),
  supportsOnDeviceRecognition: () => true,
  setAudioSessionActiveIOS: jest.fn(),
  start: jest.fn(),
  stop: jest.fn(),
  abort: jest.fn(),
}

jest.mock('expo-localization', () => ({
  getLocales: () => [{ languageCode: 'id', languageTag: 'id-ID' }],
}))
jest.mock('expo-speech-recognition', () => ({
  get ExpoSpeechRecognitionModule() {
    return mockSpeech
  },
}))

const emit = (name: string, event?: unknown) => mockListeners.get(name)?.(event)
const hear = (transcript: string, isFinal = false) =>
  emit('result', { isFinal, results: [{ transcript }] })
const on = { start: jest.fn(), text: jest.fn(), level: jest.fn(), broken: jest.fn() }

async function started() {
  const listening = listen(['Aria'], on)

  await jest.advanceTimersByTimeAsync(0)

  return listening
}

beforeEach(() => {
  jest.useFakeTimers()
  jest.clearAllMocks()
  mockListeners.clear()
})

test('it listens in the language of the phone, for the names of the Bots', async () => {
  await started()
  expect(mockSpeech.start).toHaveBeenCalledWith(
    expect.objectContaining({
      lang: 'id-ID',
      contextualStrings: ['Aria'],
      requiresOnDeviceRecognition: true,
    }),
  )
})

test('letting go waits for the last words, and gives the sound back', async () => {
  const listening = await started()

  hear('Tolong cek')
  hear('Tolong cek build', true)
  hear('lalu')
  expect(on.text).toHaveBeenLastCalledWith('Tolong cek build lalu')
  const finished = listening.finish()

  hear('lalu kabari', true)
  emit('end')
  await expect(finished).resolves.toBe('Tolong cek build lalu kabari')
  expect(mockSpeech.setAudioSessionActiveIOS).toHaveBeenCalledTimes(1)
  expect(mockListeners.size).toBe(0)
})

test('it does not wait longer than 800 ms', async () => {
  const listening = await started()

  hear('Tolong cek')
  const finished = listening.finish()

  await jest.advanceTimersByTimeAsync(799)
  expect(mockSpeech.abort).not.toHaveBeenCalled()
  await jest.advanceTimersByTimeAsync(1)
  await expect(finished).resolves.toBe('Tolong cek')
  expect(mockSpeech.setAudioSessionActiveIOS).toHaveBeenCalledTimes(1)
})

test('silence gives nothing', async () => {
  const listening = await started()
  const finished = listening.finish()

  emit('error', { error: 'no-speech' })
  emit('end')
  await expect(finished).resolves.toBe('')
  expect(on.broken).not.toHaveBeenCalled()
})

test('a fault keeps what was heard and gives the sound back', async () => {
  await started()
  hear('Tolong cek')
  emit('error', { error: 'interrupted' })
  emit('end')
  expect(on.broken).toHaveBeenCalledWith('Tolong cek')
  expect(mockSpeech.setAudioSessionActiveIOS).toHaveBeenCalledTimes(1)
})

test('a long talk goes on when the system ends a piece of it by itself', async () => {
  const listening = await started()

  hear('Tolong cek')
  emit('end')
  expect(mockSpeech.start).toHaveBeenCalledTimes(2)
  await jest.advanceTimersByTimeAsync(5_000)
  emit('error', { error: 'no-speech' })
  emit('end')
  expect(mockSpeech.start).toHaveBeenCalledTimes(3)
  const finished = listening.finish()

  hear('build', true)
  emit('end')
  await expect(finished).resolves.toBe('Tolong cek build')
  expect(on.broken).not.toHaveBeenCalled()
})

test('one that ends at once without a word is a fault, not a loop', async () => {
  await started()
  emit('end')
  expect(mockSpeech.start).toHaveBeenCalledTimes(1)
  expect(on.broken).toHaveBeenCalledWith('')
})

test('a phone that lacks the language asks for help once', async () => {
  await started()
  emit('error', { error: 'service-not-allowed' })
  emit('end')
  expect(on.broken).not.toHaveBeenCalled()
  expect(mockSpeech.start).toHaveBeenLastCalledWith(
    expect.objectContaining({ lang: 'id-ID', requiresOnDeviceRecognition: false }),
  )
  emit('error', { error: 'network' })
  emit('end')
  expect(mockSpeech.start).toHaveBeenCalledTimes(2)
  expect(on.broken).toHaveBeenCalledWith('')
  expect(mockListeners.size).toBe(0)

  // The next hold starts with what worked.
  await started()
  expect(mockSpeech.start).toHaveBeenLastCalledWith(
    expect.objectContaining({ requiresOnDeviceRecognition: false }),
  )
})

test('cancelled before it began, it never listens', async () => {
  expect(listen([], on).cancel()).toBe('')
  await jest.advanceTimersByTimeAsync(0)
  expect(mockSpeech.start).not.toHaveBeenCalled()
  expect(mockListeners.size).toBe(0)
})
