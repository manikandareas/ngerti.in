import { compact } from './number'

jest.mock('expo-localization', () => ({
  getLocales: () => [{ languageCode: 'id', decimalSeparator: ',' }],
}))

test('large numbers get short', () => {
  expect([0, 950, 1200, 12_400, 3_400_000, 41_000_000].map(compact)).toEqual([
    '0',
    '950',
    '1,2 rb',
    '12 rb',
    '3,4 jt',
    '41 jt',
  ])
})
