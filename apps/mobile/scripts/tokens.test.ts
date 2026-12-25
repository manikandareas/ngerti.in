import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { themes } from '../../../packages/design-tokens/src/tokens.mjs'

import { themeCss } from './tokens'

test('every theme defines the same variables', () => {
  const css = themeCss()
  const names = (theme: string) => {
    const block = css.split(`@variant ${theme} {`)[1]!.split('}')[0]!

    return [...block.matchAll(/(--color-[a-z0-9-]+):/g)]
      .map((m) => m[1])
      .sort((a = '', b = '') => a.localeCompare(b))
  }

  expect(names('light')).toHaveLength(Object.keys(themes.light).length)
  expect(names('dark')).toEqual(names('light'))
  expect(names('stage')).toEqual(names('light'))
})

test('text tokens read as text-primary, and translucent ones keep their alpha', () => {
  expect(themeCss()).toContain('--color-primary: #191919;')
  expect(themeCss()).toContain('--color-state-hover: rgba(25, 25, 25, 0.045);')
})

test('the committed stylesheet matches the tokens', () => {
  expect(readFileSync(join(__dirname, '../src/theme/tokens.css'), 'utf8')).toBe(themeCss())
})
