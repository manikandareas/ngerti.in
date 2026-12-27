// Copy and timing for the feature demos. Beats that need you end with your click or drop.
export const features = [
  {
    id: 'board',
    title: 'Drag a ticket to start work',
    text: 'Move it to In Progress. Pip does the work, then Nori checks it.',
    tint: '#9886e6',
    beats: [2000, 1500, 2500, 2500, 2500],
  },
  {
    id: 'computers',
    title: 'Close your laptop. Work goes on.',
    text: 'Every workspace comes with a private cloud computer. Prefer your own Mac or server? That works too.',
    tint: '#6eabfa',
    beats: [2600, 2000, 2600, 3800],
  },
  {
    id: 'inbox',
    title: 'Answer every bot in one place',
    text: 'Questions from your bots land in one Inbox. Pick an answer and they carry on.',
    tint: '#ffb154',
    beats: [2800, 2300, 2300, 2800],
  },
  {
    id: 'browser',
    title: 'Help when a bot gets stuck',
    text: 'Take over its browser, fix the problem, then hand it back.',
    tint: '#56c9a3',
    beats: [3200, 2000, 2000, 3200],
  },
  {
    id: 'signin',
    title: 'Keep your passwords on your Mac',
    text: 'A bot asks before it signs in. Allow it once, and your Mac signs in for it.',
    note: 'Works on Apple silicon Macs, with supported sites.',
    tint: '#ef8aa6',
    beats: [3400, 2400, 3400],
  },
] as const

export type Feature = (typeof features)[number]['id']
