import assert from 'node:assert/strict'
import test from 'node:test'

import { fuzzyPath, rankPaths } from './fuzzyPath.ts'

test('fuzzyPath rejects non-subsequences and reports matched positions', () => {
  assert.equal(fuzzyPath('xyz', 'src/app.ts'), null)
  assert.deepEqual(fuzzyPath('App', 'src/App.tsx')?.positions, [4, 5, 6])
  assert.deepEqual(fuzzyPath('cpp', 'code/CodeProjectPicker.tsx')?.positions, [5, 9, 16])
})

test('rankPaths prefers word starts, file names and short paths', () => {
  const paths = [
    'apps/web/src/components/code/PullPanel.tsx',
    'apps/server/src/routes/gcp-projects.ts',
    'src/components/agent/composerPopup.ts',
    'src/cap/p.ts',
    'src/components/code/CodeProjectPicker.tsx',
  ]

  const ranked = rankPaths('cpp', paths, 5).map((row) => row.path)

  assert.equal(ranked[0], 'src/components/code/CodeProjectPicker.tsx')
  // A match spread over folders ranks below matches inside a file name.
  assert.ok(
    ranked.indexOf('apps/web/src/components/code/PullPanel.tsx') >
      ranked.indexOf('apps/server/src/routes/gcp-projects.ts'),
  )
  assert.equal(
    rankPaths('index', ['src/indexer/util.ts', 'src/lib/index.ts'], 1)[0]?.path,
    'src/lib/index.ts',
  )
  assert.equal(rankPaths('', ['a/b/c.ts', 'readme.md'], 1)[0]?.path, 'readme.md')
})
