import { randomPixelAvatar } from '../../../packages/pixel-avatar/engine'

export const team = [
  {
    name: 'Pip',
    color: 'lilac',
    role: 'Data analyst',
    work: 'I check the source data, flag duplicates, and hand the cleaned list to Nori.',
  },
  {
    name: 'Milo',
    color: 'tangerine',
    role: 'Chief of Staff',
    work: 'I turn your brief into tasks, assign them to the team, and bring decisions back to you.',
  },
  {
    name: 'Nori',
    color: 'mint',
    role: 'Writer',
    work: 'I turn release notes into a launch email and keep the draft ready for your review.',
  },
] as const

export function avatar(color: (typeof team)[number]['color']) {
  return { ...randomPixelAvatar(color), color }
}
