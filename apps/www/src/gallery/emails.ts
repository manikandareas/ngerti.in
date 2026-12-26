import { invitedLetter, joinedLetter } from '../../../server/src/lib/waitlist-email'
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
    when: 'After a Cloud Owner approves an invitation',
    letter: invitedLetter(workspace, new Date(Date.now() + 7 * 86_400_000)),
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
