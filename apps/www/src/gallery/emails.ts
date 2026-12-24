// The server sends Joined. Invited and Reminder are still drafts, and move to
// apps/server/src/lib/waitlist-email.ts once something sends them.
import { joinedLetter } from '../../../server/src/lib/waitlist-email'
import { workspace } from '../links'

import type { Letter } from '../../../server/src/lib/waitlist-email'

const action = { label: 'Open Ngertiin', url: workspace }

export const emails = (site: string): { label: string; when: string; letter: Letter }[] => [
  {
    label: 'Joined',
    when: 'Right after someone joins the waitlist',
    letter: joinedLetter(site),
  },
  {
    label: 'Invited',
    when: 'Draft: when you give someone a spot',
    letter: {
      subject: 'Your spot in Ngertiin is ready',
      preview: 'Sign in and give your team its first brief.',
      paragraphs: [
        'Your team is ready.',
        "There's a spot for you in hosted Ngertiin. Sign in, tell your Chief of Staff what you need, and follow the work from there.",
        'Your invite is tied to {email}, so sign in with that address.',
      ],
      action,
    },
  },
  {
    label: 'Reminder',
    when: "Draft: once, if an invited person hasn't signed in",
    letter: {
      subject: 'Your Ngertiin invite is still open',
      preview: 'Your team is resting until you get there.',
      paragraphs: [
        'Your spot is still here.',
        "We saved you a spot in hosted Ngertiin and you haven't signed in yet. Use {email} whenever you're ready.",
        "Not a good time? Ignore this email. We won't send another reminder.",
      ],
      action,
    },
  },
]
