import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { createRef } from 'react'

import { copy } from '../../copy'
import { snack } from '../../kit/snack'

import { Composer, mentionAt, namedIn } from './composer'
import { draftOf, forgetDrafts, hasDrafts } from './drafts'

import type { ComposerHandle } from './composer'

jest.mock('expo-router', () => ({ useIsFocused: () => true }))
jest.mock('../talk/listen', () => ({}))

test.each([
  ['@', ''],
  ['halo @mo', 'mo'],
  ['halo @mochi ', null],
  ['tulis ke a@b.id', null],
  ['halo', null],
])('%p names %p', (text, typed) => expect(mentionAt(text)).toBe(typed))

test('a longer name does not also name the Bot whose name it starts with', () => {
  const members = [
    { id: '1', name: 'Mo' },
    { id: '2', name: 'Mochi' },
  ]

  expect(namedIn('@Mochi tolong cek', members)).toEqual(['2'])
  expect(namedIn('@Mo, lalu @Mochi', members)).toEqual(['1', '2'])
})

test('one microphone and a recoverable draft while an attachment is being saved', async () => {
  const ref = createRef<ComposerHandle>()
  const words = copy()
  const failed = jest.spyOn(snack, 'show').mockImplementation(() => undefined)
  let refuse!: () => void
  const pending = new Promise<void>((_, reject) => {
    refuse = () => reject(new Error('copy failed'))
  })
  const send = jest.fn().mockReturnValueOnce(pending).mockResolvedValueOnce(undefined)

  await render(
    <Composer
      ref={ref}
      chatId="test"
      hint="Message"
      members={[]}
      busy={false}
      onAdd={jest.fn()}
      onClearReply={jest.fn()}
      onSend={send}
    />,
  )
  expect(screen.getAllByLabelText(words.mobile.dictate)).toHaveLength(1)
  await fireEvent.changeText(screen.getByLabelText('Message'), 'Hello')
  await act(() => ref.current?.attach([{ uri: 'file:///a', fileName: 'a.pdf', size: 42 }]))
  await fireEvent.press(screen.getByLabelText(words.chat.send))
  expect(screen.getByLabelText(words.chat.sending)).toBeTruthy()
  expect(screen.queryByLabelText(words.chat.send)).toBeNull()
  await act(async () => refuse())
  expect(failed).toHaveBeenCalledWith({ text: words.chat.pickFailed })
  expect(screen.getByLabelText('Message').props.value).toBe('Hello')
  await fireEvent.press(screen.getByLabelText(words.chat.send))
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0])
  expect(screen.getByLabelText('Message').props.value).toBe('')
  failed.mockRestore()
})

test('retargeting a draft keeps its text and discards the old task when reply is cleared', async () => {
  const key = 'studio/chat'
  const props = {
    ref: createRef<ComposerHandle>(),
    chatId: key,
    hint: 'Message',
    members: [],
    busy: false,
    onAdd: jest.fn(),
    onClearReply: jest.fn(),
    onSend: jest.fn(),
  }
  const work = { id: 'one', title: 'Recap' }

  await render(<Composer {...props} />)
  await fireEvent.changeText(screen.getByLabelText('Message'), 'Adjust')
  await screen.rerender(<Composer {...props} work={work} />)
  expect(draftOf(key)).toMatchObject({ text: 'Adjust', work })
  await screen.rerender(<Composer {...props} />)
  expect(draftOf(key)?.work).toBeUndefined()
  expect(draftOf(key)?.text).toBe('Adjust')
  expect(hasDrafts('studio')).toBe(true)
  forgetDrafts('studio')
  expect(draftOf(key)).toBeUndefined()
})
