import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const release = readFileSync(new URL('../../../.github/workflows/release.yml', import.meta.url), 'utf8')

test('only a manually requested new beta release on main can reach image publication', () => {
  assert.match(release, /workflow_dispatch:/)
  assert.doesNotMatch(release, /^ {2}(push|pull_request):/mu)
  assert.match(release, /test "\$GITHUB_REF" = refs\/heads\/main/)
  assert.match(release, /version=\$\(jq -r .version apps\/desktop\/src-tauri\/tauri.conf.json\)/)
  assert.match(release, /gh release view "\$RELEASE_TAG"/)
  assert.match(release, /git ls-remote --exit-code --refs origin/)
  assert.match(release, /actions\/workflows\/checks\.yml\/runs/)
  assert.match(release, /-f head_sha="\$GITHUB_SHA" -f status=success/)
  assert.match(release, /\.head_sha == \$sha and \.conclusion == "success"/)
  assert.match(release, /desktop:\n {4}needs: validate/)
  assert.match(release, /images:\n {4}needs: \[validate, desktop\]/)
  assert.doesNotMatch(release.slice(0, release.indexOf('  images:')), /packages: write/)
})

test('the draft requires verified desktop and image builds for the same commit', () => {
  assert.match(release, /draft:\n {4}needs: \[desktop, images\]/)
  assert.match(release, /sha256sum -c Ngertiin-\*-developer-preview.zip.sha256/)
  assert.match(release, /\.commit == \$commit and \.dirty == false/)
  assert.match(release, /contains\("@sha256:"\)/)
  assert.match(release, /gh release create "\$RELEASE_TAG" --target "\$GITHUB_SHA" --draft --prerelease/)
})
