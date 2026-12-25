require('react-native-reanimated').setUpTests()

// Styles come from Metro, which Jest does not run. Tests check behaviour, not looks.
jest.mock('uniwind', () => ({
  ScopedTheme: ({ children }) => children,
  useCSSVariable: () => undefined,
  useResolveClassNames: () => ({}),
  useUniwind: () => ({ theme: 'light' }),
}))
jest.mock('react-native-worklets', () => require('react-native-worklets/src/mock'))
jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
)
jest.mock('react-native-keyboard-controller', () =>
  require('react-native-keyboard-controller/jest'),
)
// The GPU draws faces and rooms, which Jest does not have.
jest.mock('@shopify/react-native-skia', () => ({
  Canvas: () => null,
  Group: () => null,
  Image: () => null,
  Path: () => null,
}))
jest.mock('./src/kit/face-frames', () => ({
  everyFrame: () => () => {},
  frame: () => null,
  stillFace: () => '',
}))
