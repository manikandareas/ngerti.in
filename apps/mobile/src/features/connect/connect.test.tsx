import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'

import { id } from '../../copy/id'

import { Connect } from './connect'

const SECRET = 'abcDEF_-123456789012'
const LINK = `https://ngertiin.contoh.id/pair#${SECRET}`
const words = id.connect

type Reply = [status: number, body: unknown]

let replies: Record<string, Reply | 'silent'>
let calls: string[]

jest.mock('expo/fetch', () => ({
  fetch: (...input: Parameters<typeof fetch>) => global.fetch(...input),
}))
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: 'id' }] }))
jest.mock('expo-haptics', () => ({
  impactAsync: () => Promise.resolve(),
  notificationAsync: () => Promise.resolve(),
  ImpactFeedbackStyle: {},
  NotificationFeedbackType: {},
}))
jest.mock('expo-sqlite/kv-store', () => ({
  __esModule: true,
  default: { getItemSync: () => null, setItemSync: () => undefined },
}))
jest.mock('expo-secure-store', () => ({}))
jest.mock('expo-local-authentication', () => ({ isEnrolledAsync: () => Promise.resolve(false) }))
jest.mock('expo-web-browser', () => ({}))
jest.mock('expo-crypto', () => ({}))
jest.mock('expo-clipboard', () => ({ getStringAsync: () => Promise.resolve('kode 482 913') }))
jest.mock('../../kit/face', () => ({ Face: () => null }))
jest.mock('react-native-keyboard-controller', () => ({
  KeyboardAvoidingView: jest.requireActual<typeof import('react-native')>('react-native').View,
}))
const mockPermission = { granted: false, canAskAgain: false }

jest.mock('expo-camera', () => ({
  CameraView: () => null,
  useCameraPermissions: () => [mockPermission, jest.fn()],
}))

beforeEach(() => {
  calls = []
  replies = {
    'GET /mobile/config': [200, { contract: 1, minimumApp: '0' }],
    'POST /auth/pairings/redeem': [200, { token: 't', user: { id: 'u', name: 'Vina' } }],
    'GET /auth/social/login': [204, null],
    'POST /auth/email/request-code': [200, {}],
    'DELETE /auth/sessions/current': [200, {}],
  }
  global.fetch = jest.fn((url: string, init?: RequestInit) => {
    const call = `${init?.method ?? 'GET'} ${new URL(url).pathname}`
    const reply = replies[call]

    calls.push(call)
    if (!reply || reply === 'silent') return Promise.reject(new TypeError('Network request failed'))
    const [status, body] = reply

    return Promise.resolve(new Response(status === 204 ? null : JSON.stringify(body), { status }))
  }) as unknown as typeof fetch
})

const show = (link?: string) => render(<Connect link={link} onDone={() => undefined} />)
const refuse = (status: number, code: string, details?: unknown): Reply => [
  status,
  { error: { code, message: code, details } },
]

async function toCode() {
  await show()
  await fireEvent.press(screen.getByText(words.scan.type))
  await fireEvent.changeText(screen.getByLabelText(words.address.label), 'ngertiin.contoh.id')
  await fireEvent.press(screen.getByText(words.address.go))
  await fireEvent.changeText(await screen.findByLabelText(words.email.label), 'vina@contoh.id')
  await fireEvent.press(screen.getByText(words.email.go))

  return screen.findByLabelText(words.code.label)
}

test('a scanned code asks who you are, and "not me" ends the session', async () => {
  await show(LINK)
  await screen.findByText(words.confirm.title('Vina'))
  await fireEvent.press(screen.getByText(words.confirm.no))
  await waitFor(() => expect(calls).toContain('DELETE /auth/sessions/current'))
  expect(screen.getByText(words.scan.title)).toBeTruthy()
})

test('an account without a workspace can see invitations and refuses without saving a session', async () => {
  replies['GET /teams'] = [200, { teams: [] }]
  replies['GET /invitations'] = [200, { invitations: [{ id: 'i', team: { name: 'Studio' } }] }]
  await show(LINK)
  await fireEvent.press(await screen.findByText(words.enter))
  expect(await screen.findByText(`${id.mobile.join} · Studio`)).toBeTruthy()
  expect(screen.getByLabelText(id.mobile.workspaceName)).toBeTruthy()
  expect(calls).not.toContain('DELETE /auth/sessions/current')
  await fireEvent.press(screen.getByLabelText(id.common.back))
  await waitFor(() => expect(calls).toContain('DELETE /auth/sessions/current'))
})

test('an old code says that a new one is coming', async () => {
  replies['POST /auth/pairings/redeem'] = refuse(410, 'pairing_expired')
  await show(LINK)
  expect(await screen.findByText(words.problems.expired)).toBeTruthy()
})

test('a silent server can be tried again', async () => {
  replies['GET /mobile/config'] = 'silent'
  await show(LINK)
  await screen.findByText(words.problems.unreachable)
  replies['GET /mobile/config'] = [200, { contract: 1, minimumApp: '0' }]
  await fireEvent.press(screen.getByText(id.common.retry))
  expect(await screen.findByText(words.confirm.title('Vina'))).toBeTruthy()
})

test('a refused camera still leaves the address', async () => {
  await show()
  expect(screen.getByText(words.problems.camera)).toBeTruthy()
  expect(screen.getByText(words.scan.settings)).toBeTruthy()
  expect(screen.getByText(words.scan.type)).toBeTruthy()
})

test('a wrong email code empties the boxes', async () => {
  replies['POST /auth/email/verify-code'] = refuse(401, 'otp_invalid')
  await fireEvent.changeText(await toCode(), '123456')
  expect(await screen.findByText(words.problems.wrongCode)).toBeTruthy()
  expect(screen.getByLabelText(words.code.label).props.value).toBe('')
})

test('a second step takes its own code', async () => {
  replies['POST /auth/email/verify-code'] = refuse(403, 'mfa_required', { mfaToken: 'm' })
  await fireEvent.changeText(await toCode(), '123456')
  expect(await screen.findByText(words.second.title)).toBeTruthy()
})
