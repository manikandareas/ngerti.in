import assert from 'node:assert/strict'
import { test } from 'node:test'

import { composerLayout, composerSpacing } from './composerLayout.ts'

type Model = Parameters<typeof composerLayout>[0]

const model = (fields: object = {}) =>
  ({ code: null, hero: false, readOnly: false, sidebar: false, ...fields }) as Model
const ignored = () => {
  /* Only its presence matters here. */
}
const taskHome = { title: 'New task' }

test('a Bot chat and a new task keep everything in one toolbar, but Code never does', () => {
  assert.equal(composerLayout(model(), { variant: 'bot' }).inline, true)
  assert.equal(composerLayout(model(), { taskHome }).inline, true)
  assert.equal(composerLayout(model(), {}).setupRow, true)
  const code = composerLayout(model({ code: {} }), { variant: 'bot', taskHome })

  assert.deepEqual([code.inline, code.setupRow, code.taskHome], [false, false, undefined])
})

test('a new task without any account hides the picker, until there is something to pick', () => {
  const empty = { value: null, options: [], onConnectAgent: ignored }
  const shows = (control: object, props = {}) =>
    composerLayout(model({ runtimeControl: { ...empty, ...control } }), props).showPicker

  assert.equal(shows({}, { taskHome }), false)
  assert.equal(shows({}), true)
  assert.equal(shows({ loading: true }, { taskHome }), true)
  assert.equal(shows({ options: [{ id: 'a' }] }, { taskHome }), true)
  assert.equal(shows({ offlineAgent: 'Ada' }), false)
  assert.equal(composerLayout(model(), {}).showPicker, false)
})

test('a read-only composer keeps its account controls only where they still act', () => {
  const control = { value: null, onSelect: ignored }

  assert.equal(composerLayout(model({ readOnly: true }), {}).showSetup, false)
  assert.equal(
    composerLayout(model({ readOnly: true, runtimeControl: control }), {}).showSetup,
    true,
  )
})

test('spacing follows where the composer sits', () => {
  assert.equal(composerSpacing({ hero: true, code: false, sidebar: true }), 'pt-5')
  assert.equal(composerSpacing({ hero: true, code: true, sidebar: false }), '')
  assert.equal(composerSpacing({ hero: false, code: true, sidebar: false }), 'pb-2')
  assert.equal(composerSpacing({ hero: false, code: false, sidebar: false }), 'pb-3')
})
