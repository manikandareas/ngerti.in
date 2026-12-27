import { stillFace } from './pixels'
import { cloneElement, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  View,
  Text,
  Image,
  ScrollView,
  Pressable,
  Platform,
  back,
  go,
  theme,
  params,
  send,
} from './rn'

export const noop = () => {}
const done = async () => {}
const nothing = () => null
const identity = (value) => value
export const getLocales = () => [{ languageCode: 'id', languageTag: 'id-ID' }]
export const useSafeAreaInsets = () =>
  Platform.OS === 'ios' ? { top: 48, bottom: 28 } : { top: 26, bottom: 16 }
export const useUniwind = () => ({ theme })
export function useCSSVariable(name) {
  const scope = document.documentElement
  const read = (key) => getComputedStyle(scope).getPropertyValue(key).trim()
  return Array.isArray(name) ? name.map(read) : read(name)
}
export function useResolveClassNames(name) {
  const color = name
    .split(' ')
    .find((s) => s.startsWith('text-'))
    ?.slice(5)
  return { color: color ? `var(--color-${color}, ${color})` : 'currentColor' }
}
export const ScopedTheme = ({ children }) => (
  <div className="stage" style={{ display: 'contents' }}>
    {children}
  </div>
)
export const useIsFocused = () => true
function navigate(target) {
  const path = typeof target === 'string' ? target : target.pathname
  const [route, id] = path
    .replace(/^\/(\(tabs\)\/)?/, '')
    .split('?')[0]
    .split('/')
  if (route === 'deck' && target.params?.key?.startsWith('permission:')) return go('permission')
  if (route === 'project') return go('code-files')
  if (route === 'work') return go(target.params?.view || 'work')
  if (route === 'account') return go(id || 'account')
  if (route === 'bot') return go(id === 'new' ? 'new-bot' : 'bot')
  if (route === 'chat' && (id?.startsWith('snoozed-') || ['speed', 'chart', 'export'].includes(id)))
    return go('task')
  if (route === 'chat')
    return go(
      ['team', 'task', 'mochi', 'aria', 'kiko', 'analysis', 'chart', 'export'].includes(id)
        ? id
        : 'chat',
    )
  go({ connect: 'scan', deck: 'decision', talk: 'compose' }[route] ?? (route || 'home'))
}
export const router = {
  back,
  dismiss: back,
  canGoBack: () => true,
  push: navigate,
  navigate,
  dismissTo: navigate,
  replace: navigate,
}
export const useRouter = () => router

// Reduced-motion previews still apply the final values of native animations.
let revision = 0
const listeners = new Set()
const subscribe = (fn) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
const snapshot = () => revision
export const useReducedMotion = () => true
export function useSharedValue(initial) {
  const [value] = useState(() => ({
    get: () => initial,
    set(next) {
      if (Object.is(next, initial)) return
      initial = next
      revision++
      queueMicrotask(() => listeners.forEach((fn) => fn()))
    },
  }))
  return value
}
export function useAnimatedStyle(compute) {
  useSyncExternalStore(subscribe, snapshot)
  return compute()
}
export const useDerivedValue = (compute) => ({ get: compute })
export function withTiming(value, options, after) {
  if (after) setTimeout(() => after(true), options?.duration ?? 0)
  return value
}
export const withSpring = withTiming
export const withDelay = (_, value) => value
export const withRepeat = identity
export const withSequence = (...values) => values.at(-1)
export const Easing = {
  steps: noop,
  bezier: noop,
  linear: identity,
  out: identity,
  inOut: identity,
}
export const Extrapolation = { CLAMP: 'clamp' }
export const FadeIn = {
  duration: () => FadeIn,
  delay: () => FadeIn,
  withInitialValues: () => FadeIn,
}
export { FadeIn as FadeOut, FadeIn as SlideInDown, FadeIn as ZoomIn, FadeIn as FadeOutDown }
export const scheduleOnRN = (fn, ...args) => fn(...args)
export function interpolate(value, input, output) {
  const i = Math.max(1, input.findLastIndex((n) => n <= value) + 1)
  if (i >= input.length) return output.at(-1)
  return (
    output[i - 1] +
    ((output[i] - output[i - 1]) * (value - input[i - 1])) / (input[i] - input[i - 1])
  )
}

export const usePanGesture = identity
export const useManualGesture = identity
export const useTapGesture = identity
export const useCompetingGestures = (pan, tap) => ({ ...pan, tap })
export function GestureDetector({ gesture, children }) {
  const start = useRef(null)
  const slide = useRef(null)
  const row = children.props.className === 'bg-surface-canvas' && !!gesture?.activeOffsetX
  useEffect(() => {
    const node = slide.current
    if (!row || !node) return
    function reveal() {
      gesture.onActivate()
      gesture.onUpdate({ translationX: -90 })
      gesture.onDeactivate()
    }
    node.addEventListener('preview-swipe', reveal)
    return () => node.removeEventListener('preview-swipe', reveal)
  }, [gesture, row])
  if (!gesture || gesture.enabled === false) return children
  const delta = (e) => ({
    translationX: e.clientX - start.current.x,
    translationY: e.clientY - start.current.y,
    absoluteX: e.clientX,
    absoluteY: e.clientY,
    velocityX: 0,
    velocityY: 0,
  })
  function activate() {
    start.current.active = true
    gesture.onActivate?.()
  }
  function end(e) {
    if (!start.current) return
    clearTimeout(start.current.timer)
    if (start.current.active)
      gesture.onDeactivate?.({ ...delta(e), canceled: e.type === 'pointercancel' })
    else if (e.type !== 'pointercancel') gesture.tap?.onActivate()
    start.current = null
  }
  return cloneElement(children, {
    ...(row && { ref: slide, dataSet: { swipe: 'row' } }),
    onPointerDown(e) {
      start.current = { x: e.clientX, y: e.clientY }
      if (gesture.activateAfterLongPress)
        start.current.timer = setTimeout(activate, gesture.activateAfterLongPress)
    },
    onPointerMove(e) {
      if (!start.current || !e.buttons) return
      const move = delta(e)
      if (
        !start.current.active &&
        !start.current.timer &&
        Math.max(Math.abs(move.translationX), Math.abs(move.translationY)) > 10
      ) {
        e.currentTarget.setPointerCapture(e.pointerId)
        activate()
      }
      if (start.current.active) gesture.onUpdate?.(move)
    },
    onPointerUp: end,
    onPointerCancel: end,
  })
}
export const GestureHandlerRootView = View
export const KeyboardStickyView = View
export const KeyboardAvoidingView = View
export const KeyboardChatScrollView = ScrollView
export const KeyboardController = { dismiss: done }
export const useKeyboardState = () => false
export const useReanimatedKeyboardAnimation = () => ({
  height: useSharedValue(0),
  progress: useSharedValue(0),
})
export const FullWindowOverlay = ({ children }) => (
  <View className="absolute inset-0">{children}</View>
)
export function FlashList({
  data,
  renderItem,
  keyExtractor,
  ListHeaderComponent,
  ListEmptyComponent,
  ListFooterComponent,
  contentContainerStyle,
  maintainVisibleContentPosition,
  ref,
}) {
  const list = useRef(null)
  useEffect(() => {
    if (ref) ref.current = list.current
  }, [ref])
  return (
    <ScrollView
      ref={list}
      style={{ flex: 1 }}
      contentContainerStyle={contentContainerStyle}
      onContentSizeChange={() => {
        if (maintainVisibleContentPosition?.startRenderingFromBottom)
          list.current?.scrollToEnd({ animated: false })
      }}
    >
      {ListHeaderComponent}
      {data.length
        ? data.map((item, index) => (
            <View key={keyExtractor?.(item, index) ?? index}>{renderItem({ item, index })}</View>
          ))
        : ListEmptyComponent}
      {ListFooterComponent}
    </ScrollView>
  )
}

export const Canvas = ({ style, children }) => (
  <svg {...style} style={{ flexShrink: 0 }} shapeRendering="crispEdges">
    {children}
  </svg>
)
export const Group = ({ transform, children }) => (
  <g
    transform={(transform.get?.() ?? transform)
      .map((t) =>
        'scale' in t
          ? 'scale(' + t.scale + ')'
          : 'translate(' + (t.translateX ?? 0) + ' ' + (t.translateY ?? 0) + ')',
      )
      .join(' ')}
  >
    {children}
  </g>
)
export const Path = ({ path, color, opacity, ...other }) => (
  <path d={path} fill={color} opacity={opacity?.get?.() ?? opacity} {...other} />
)
export const Svg = 'svg',
  Circle = 'circle',
  Rect = 'rect',
  Defs = 'defs',
  Pattern = 'pattern'
export const SvgUri = ({ uri, width, height }) => (
  <img src={uri} width={width} height={height} alt="" />
)
export { Image }
export const EnrichedMarkdownText = ({ markdown, markdownStyle }) => (
  <View>
    {markdown.split(/\n{2,}/).map((line, i) => (
      <Text
        key={i}
        style={
          line.startsWith('# ')
            ? markdownStyle.h1
            : line.startsWith('## ')
              ? markdownStyle.h2
              : markdownStyle.paragraph
        }
      >
        {line.replace(/^#{1,2} /, '')}
      </Text>
    ))}
  </View>
)

export function StatusBar({ style }) {
  useEffect(() => {
    if (style !== 'light') return
    document.documentElement.classList.add('light-status')
    return () => document.documentElement.classList.remove('light-status')
  }, [style])
  return null
}
export const saveSnapshot = noop,
  usePreventScreenCapture = noop
export const ImpactFeedbackStyle = {},
  NotificationFeedbackType = {}
export const impactAsync = done,
  notificationAsync = done,
  randomUUID = () => crypto.randomUUID()
export const setStringAsync = done,
  getStringAsync = async () => '123456'
export const shareAsync = done,
  WebBrowserResultType = { OPENED: 'opened' },
  openBrowserAsync = async () => ({ type: 'dismiss' }),
  openAuthSessionAsync = done
export const requestCameraPermissionsAsync = async () => ({ granted: true })
export const useCameraPermissions = () => [{ granted: true }, requestCameraPermissionsAsync]
export const CameraView = () => (
  <Pressable
    className="absolute inset-0 items-center justify-center bg-black"
    onPress={() => go('confirm')}
  >
    <Text className="text-white">Simulasikan pindai QR</Text>
  </Pressable>
)
export const getDocumentAsync = async () => ({
  assets: [{ name: 'Laporan.pdf', uri: 'demo:report', size: 48507, mimeType: 'application/pdf' }],
})
export const launchImageLibraryAsync = async () => ({
  assets: [
    { fileName: 'Foto.jpg', uri: stillFace('aria', 320), fileSize: 45084, mimeType: 'image/jpeg' },
  ],
})
export const launchCameraAsync = launchImageLibraryAsync
let covered = ['locked', 'protected'].includes(params.get('screen'))
export const prove = async () => {
    const allowed = !covered
    covered = false
    return allowed
  },
  lockOn = () => true,
  setLock = async (on) => on
export const biometric = async () => 'face',
  biometricName = () => (Platform.OS === 'ios' ? 'Face ID' : 'Sidik jari')
export const AWAY_MS = 60000
const storage = new Map()
export default {
  getItemSync: (key) => storage.get(key),
  setItemSync: (key, value) => storage.set(key, value),
  removeItemSync: (key) => storage.delete(key),
  View,
  Text,
  ScrollView,
  createAnimatedComponent: identity,
  expoConfig: { version: '1.0' },
}
export const Redirect = nothing,
  Uniwind = {
    setTheme: (value) => {
      const system = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
      send({ theme: value === 'system' ? system : value })
    },
  }
export const fetch = (...args) => window.fetch(...args)
export const current = () => true,
  supported = () => true,
  otherAccount = () => false
let preferences = { enabled: true, answers: true }
const changes = new Set()
export const onPreference = (fn) => {
  changes.add(fn)
  return () => changes.delete(fn)
}
export const preferenceVersion = () => preferences,
  preference = preferenceVersion
export async function registerPush(_, { answers }) {
  preferences = { enabled: true, answers }
  changes.forEach((fn) => fn())
  return 'registered'
}
export async function disablePush() {
  preferences = { enabled: false, answers: false }
  changes.forEach((fn) => fn())
}
export const useLocalSearchParams = () => ({ at: 'demo' })
export const getSharedPayloads = () => [
  { value: 'Ringkas laporan mingguan untuk tim.', shareType: 'text' },
]
export const clearSharedPayloads = noop,
  getResolvedSharedPayloadsAsync = async () => []
export const File = window.File

export const getCalendars = () => [{ uses24hourClock: true }]
