// The landing page owns playback. The workspace receives only the current scene.
export const tour = [
  {
    label: 'Brief',
    scenes: [{ id: 'brief', ms: 4800, caption: 'One launch brief for Milo, your Chief of Staff.' }],
  },
  {
    label: 'Delegation',
    scenes: [
      {
        id: 'delegate',
        ms: 2400,
        caption: 'Pip checks the waitlist. Nori prepares the launch email.',
      },
      {
        id: 'assign',
        ms: 2700,
        caption: 'Milo opens a Code Task in launch-web for the mobile signup bug.',
      },
    ],
  },
  {
    label: 'Browser',
    scenes: [
      { id: 'open', ms: 2100, caption: 'Pip opens the launch dashboard in Agent Browser.' },
      {
        id: 'filter',
        ms: 2300,
        caption: 'Pip filters out 18 duplicate signups without changing the original list.',
      },
      { id: 'export', ms: 2600, caption: 'Pip exports 1,240 unique addresses for Nori.' },
    ],
  },
  {
    label: 'Code',
    scenes: [
      {
        id: 'edit',
        ms: 2800,
        caption: 'Codex reproduces the bug and makes room for the cookie banner.',
      },
      {
        id: 'notice',
        ms: 2500,
        caption: 'The form adapts when the banner wraps onto a second line.',
      },
      { id: 'test', ms: 4100, caption: 'Codex runs the signup test at 320, 375 and 430 pixels.' },
      { id: 'done', ms: 3400, caption: 'All three checks pass. The changes are ready for review.' },
    ],
  },
  {
    label: 'Results',
    scenes: [
      {
        id: 'results',
        ms: 5500,
        caption: 'Milo brings everything back to chat. You decide what ships.',
      },
    ],
  },
] as const

export type Scene = (typeof tour)[number]['scenes'][number]['id']
