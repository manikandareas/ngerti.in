import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { checkLegacyVersion } from '../scripts/check-legacy-version.mjs'

const refs = 'abc\trefs/tags/v0.1.9\ndef\trefs/tags/v0.1.10\n'
test('legacy image versions cannot be reused or downgraded', () => {
  for (const version of ['0.1.9', '0.1.10', '0.0.99']) {
    assert.throws(() => checkLegacyVersion(version, refs), /must be newer/)
  }
  for (const version of ['0.1.11', '0.2.0', '1.0.0']) checkLegacyVersion(version, refs)
  assert.throws(() => checkLegacyVersion('0.1.11-rc.1', refs), /Invalid/)
})

test('only an explicit new beta tag can publish a versioned runtime image', () => {
  const workflow = readFileSync(new URL('../../../.github/workflows/release.yml', import.meta.url), 'utf8')
  assert.match(workflow, /workflow_dispatch:/)
  assert.doesNotMatch(workflow, /^ {2}(push|pull_request):/mu)
  assert.match(workflow, /git ls-remote --exit-code --refs origin "refs\/tags\/\$RELEASE_TAG"/)
  const action = readFileSync(new URL('../../../.github/actions/scan-image/action.yml', import.meta.url), 'utf8')
  assert.match(workflow, /uses: \.\/\.github\/actions\/scan-image[\s\S]*tag: \$\{\{ inputs\.tag \}\}[\s\S]*docker push "\$IMAGE"/)
  assert.ok(action.includes('image="ghcr.io/${GITHUB_REPOSITORY,,}/$COMPONENT:$RELEASE_TAG"'))
  assert.doesNotMatch(workflow + action, /image=.*:latest/)
  assert.doesNotMatch(action, /docker push|--ignore-unfixed/)
  assert.ok(action.includes('jq -e \'all(.Results[].Vulnerabilities[]?; .Severity != "CRITICAL")\''))
})
