'use dom'
// Decodes a Computer's screen and draws it. noVNC stays view-only: the socket, its token, the
// pointer and the keyboard are all React Native's.
import RFB, { h264Checked } from '@novnc/novnc'
import { useDOMImperativeHandle } from 'expo/dom'
import { useEffect, useRef } from 'react'

import type { JSONValue } from 'expo/build/dom/dom.types'
import type { DOMImperativeFactory, DOMProps } from 'expo/dom'
import type { Ref } from 'react'

export type ScreenView = {
  /** One frame of the socket, as base64. */
  frame: (base64: JSONValue) => void
} & DOMImperativeFactory

type Props = {
  ref: Ref<ScreenView>
  /** It can take frames. */
  onReady: () => Promise<void>
  /** What the decoder says to the Computer: the handshake and requests for the picture. */
  onSend: (base64: string) => Promise<void>
  onSize: (width: number, height: number) => Promise<void>
  /** Someone else, such as a Bot, moved the Computer's pointer here. */
  onPointer: (x: number, y: number) => Promise<void>
  /** The Computer leaves the pointer of whoever holds the screen to the viewer. */
  onOwnPointer: () => Promise<void>
  /** The decoder gave up. */
  onBroken: () => Promise<void>
  dom?: DOMProps
}
type Channel = {
  readyState: number
  binaryType: string
  protocol: string
  onopen: (() => void) | null
  onmessage: ((event: { data: ArrayBuffer }) => void) | null
  onclose: (() => void) | null
  onerror: (() => void) | null
  send: (data: Uint8Array) => void
  close: () => void
}

/** "VMware Cursor Position": the server then says where its pointer is each time someone moves it. */
const POINTER_AT = 0x574d5666
/** View-only, noVNC leaves a clipboard sent this way half read and loses its place in the stream. */
const EXTENDED_CLIPBOARD = 0xc0a1e5ce
const { clientEncodings } = RFB.messages

RFB.messages.clientEncodings = (sock, encodings) =>
  clientEncodings(sock, [...encodings.filter((one) => one !== EXTENDED_CLIPBOARD), POINTER_AT])

export default function RemotePicture({ ref, ...props }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const channel = useRef<Channel>(null)
  const calls = useRef(props)

  useEffect(() => {
    calls.current = props
  })
  useEffect(() => {
    const wire: Channel = {
      readyState: WebSocket.CONNECTING,
      binaryType: 'arraybuffer',
      protocol: '',
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
      send: (data) => void calls.current.onSend(btoa(String.fromCharCode(...data))),
      close: () => {
        wire.readyState = WebSocket.CLOSED
        if (channel.current === wire) void calls.current.onBroken()
      },
    }
    const rfb = new RFB(box.current!, wire, { shared: true })
    const resize = rfb._resize.bind(rfb)
    const handleRect = rfb._handleRect.bind(rfb)
    const updateCursor = rfb._updateCursor.bind(rfb)

    rfb.viewOnly = true
    rfb.scaleViewport = true
    rfb.background = '#000'
    rfb._resize = (width, height) => {
      resize(width, height)
      void calls.current.onSize(width, height)
    }
    rfb._updateCursor = (pixels, hotX, hotY, width, height) => {
      updateCursor(pixels, hotX, hotY, width, height)
      void calls.current.onOwnPointer()
    }
    rfb._handleRect = () => {
      const { x, y, encoding } = rfb._FBU

      if (encoding !== POINTER_AT) return handleRect()
      void calls.current.onPointer(x, y)

      return true
    }
    channel.current = wire
    // A Mac sends H.264 only, and noVNC asks for that only once it knows it can decode it.
    void h264Checked
      .catch(() => undefined)
      .then(() => {
        if (channel.current !== wire) return
        wire.readyState = WebSocket.OPEN
        wire.onopen?.()
        void calls.current.onReady()
      })

    return () => {
      channel.current = null
      rfb.disconnect()
    }
  }, [])
  useDOMImperativeHandle(
    ref,
    () => ({
      frame: (base64) => {
        const bytes = Uint8Array.from(atob(base64 as string), (char) => char.charCodeAt(0))

        channel.current?.onmessage?.({ data: bytes.buffer })
      },
    }),
    [],
  )

  return <div ref={box} style={{ position: 'fixed', inset: 0, background: '#000' }} />
}
