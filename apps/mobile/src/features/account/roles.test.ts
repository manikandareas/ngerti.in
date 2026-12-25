import { may } from './roles'

import type { Action, Role } from './roles'

jest.mock('../../api/hooks', () => ({}))
jest.mock('./query', () => ({}))

test.each<[Action, boolean, boolean, boolean]>([
  ['inviteMember', true, false, false],
  ['removeMember', true, false, false],
  ['cancelInvitation', true, false, false],
  ['connectApp', true, true, false],
  ['removeTeamSkill', true, false, false],
  ['forgetTeamMemory', true, true, false],
])('%s: Administrator %s, Editor %s, Viewer %s', (action, admin, editor, viewer) => {
  const roles: Role[] = ['ADMINISTRATOR', 'EDITOR', 'VIEWER']

  expect(roles.map((role) => may(role, action))).toEqual([admin, editor, viewer])
  expect(may(undefined, action)).toBe(false)
})
