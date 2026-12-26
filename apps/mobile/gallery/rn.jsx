import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import * as RN from 'react-native-web'
export * from 'react-native-web'

export const params = new URLSearchParams(location.search)
const os = params.get('os') === 'android' ? 'android' : 'ios'
export const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
document.documentElement.className = os + ' ' + theme
export const Platform = {
  ...RN.Platform,
  OS: os,
  select: (options) => options[os] ?? options.default,
}
export const send = (message) =>
  window.parent.postMessage({ gallery: true, ...message }, location.origin)
export const go = (screen) => send({ screen })
export const back = () => send({ back: true })

// RN Web accepts compiled class names through the same style marker as Uniwind.
const css = (name, style) => (name ? [{ $$css: true, gallery: name }, style] : style)
function styled(Native) {
  return function Part({
    className,
    style,
    contentContainerClassName,
    contentContainerStyle,
    ...props
  }) {
    if (contentContainerClassName || contentContainerStyle)
      props.contentContainerStyle = css(contentContainerClassName, contentContainerStyle)
    if (Native === RN.Image && props.onLoad) {
      const { onLoad } = props
      props.onLoad = () =>
        RN.Image.getSize(
          props.source.uri,
          (width, height) => {
            onLoad({ nativeEvent: { source: { width, height } } })
          },
          props.onError,
        )
    }
    if (Native === RN.TextInput && props.multiline) props.rows = props.numberOfLines ?? 1
    if (props.onLongPress)
      props.onContextMenu = (e) => {
        e.preventDefault()
        props.onLongPress(e)
      }
    return (
      <Native
        {...props}
        style={
          typeof style === 'function'
            ? (state) => css(className, style(state))
            : css(className, style)
        }
      />
    )
  }
}
export const View = styled(RN.View)
export const Text = styled(RN.Text)
export const TextInput = styled(RN.TextInput)
export const Image = styled(RN.Image)
export const ScrollView = styled(RN.ScrollView)
export const Pressable = styled(RN.Pressable)
export const FlatList = styled(RN.FlatList)
export const ActivityIndicator = styled(RN.ActivityIndicator)
export const KeyboardAvoidingView = View
export const Linking = { openSettings: async () => {}, openURL: async () => {} }
export const Share = { share: async () => ({ action: 'dismissedAction' }) }

export function Modal({ visible = true, onRequestClose, onDismiss, children }) {
  useEffect(() => {
    if (!visible) return
    const escape = (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault()
        onRequestClose?.()
      }
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [visible, onRequestClose])
  useEffect(() => (visible ? () => onDismiss?.() : undefined), [visible])
  return visible
    ? createPortal(
        <div role="dialog" aria-modal="true">
          {children}
        </div>,
        document.getElementById('root'),
      )
    : null
}

export const Alert = {
  alert(title, message, buttons = [{ text: 'OK' }]) {
    window.dispatchEvent(new CustomEvent('gallery-alert', { detail: { title, message, buttons } }))
  },
}
export function Dialog() {
  const [alert, show] = useState(null)
  useEffect(() => {
    const open = (event) => show(event.detail)
    window.addEventListener('gallery-alert', open)
    return () => window.removeEventListener('gallery-alert', open)
  }, [])
  if (!alert) return null
  return (
    <Modal onRequestClose={() => show(null)}>
      <View className="flex-1 items-center justify-center bg-black/45">
        <View className="w-[290px] overflow-hidden rounded-3xl bg-surface-sheet">
          <Text className="px-5 pt-5 text-center text-[17px] font-semibold text-primary">
            {alert.title}
          </Text>
          <Text className="px-5 py-4 text-center text-[15px] text-secondary">{alert.message}</Text>
          {alert.buttons.map((b) => (
            <Pressable
              accessibilityRole="button"
              key={b.text}
              className="border-t border-line-control p-4"
              onPress={() => {
                show(null)
                b.onPress?.()
              }}
            >
              <Text
                className={
                  'text-center text-[17px] ' +
                  (b.style === 'destructive' ? 'text-status-danger' : 'text-link')
                }
              >
                {b.text}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
    </Modal>
  )
}
