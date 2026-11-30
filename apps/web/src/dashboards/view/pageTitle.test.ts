import assert from 'node:assert/strict'
import { test } from 'node:test'

import { DASHBOARDS_TITLE, dashboardsPageTitle } from './pageTitle.ts'

const list = [
  { id: 'a', name: 'AWS spend' },
  { id: 'b', name: 'GCP spend' },
]

test('the list page keeps the section title', () => {
  assert.equal(
    dashboardsPageTitle({ ngertiinDashboard: null, ngertiinDashboards: list, restoredTitle: 'X' }),
    DASHBOARDS_TITLE,
  )
})

test('an open dashboard is titled by its name', () => {
  assert.equal(
    dashboardsPageTitle({
      ngertiinDashboard: { dashboardId: 'a', dashboardName: 'AWS spend' },
      ngertiinDashboards: list,
      restoredTitle: undefined,
    }),
    'AWS spend',
  )
})

test('switching dashboards in the same tab follows the new one', () => {
  assert.equal(
    dashboardsPageTitle({
      ngertiinDashboard: { dashboardId: 'b', dashboardName: 'GCP spend' },
      ngertiinDashboards: list,
      restoredTitle: 'AWS spend',
    }),
    'GCP spend',
  )
})

test('a rename reported by the dashboard list wins over the stale ref name', () => {
  assert.equal(
    dashboardsPageTitle({
      ngertiinDashboard: { dashboardId: 'a', dashboardName: 'AWS spend' },
      ngertiinDashboards: [{ id: 'a', name: 'AWS spend (prod)' }],
      restoredTitle: undefined,
    }),
    'AWS spend (prod)',
  )
})

test('a restored tab shows its persisted title until the list loads', () => {
  const ngertiinDashboard = { dashboardId: 'a', dashboardName: 'Dashboard' }

  assert.equal(
    dashboardsPageTitle({ ngertiinDashboard, ngertiinDashboards: undefined, restoredTitle: 'Old' }),
    'Old',
  )
  assert.equal(
    dashboardsPageTitle({ ngertiinDashboard, ngertiinDashboards: list, restoredTitle: 'Old' }),
    'AWS spend',
  )
})

test('falls back to the ref name when nothing better is known', () => {
  const ngertiinDashboard = { dashboardId: 'new', dashboardName: 'Untitled dashboard' }

  assert.equal(
    dashboardsPageTitle({ ngertiinDashboard, ngertiinDashboards: undefined, restoredTitle: undefined }),
    'Untitled dashboard',
  )
  assert.equal(
    dashboardsPageTitle({ ngertiinDashboard, ngertiinDashboards: list, restoredTitle: 'Old' }),
    'Untitled dashboard',
  )
})
