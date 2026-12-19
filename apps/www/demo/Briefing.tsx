import { useState } from 'react'
import { ChannelMessage } from '../../web/src/components/channels/ChannelPost'
import { Button } from '../../web/src/components/ui/button'
import { DM, TEAM, USER } from '../../web/src/gallery-secondary-sidebar/fixtures'
import { milo, pip, post } from './launch'

const updates = {
  night: [
    post(2, 'Check the waitlist before our 9 AM launch. Keep the invite on hold.'),
    post(1, 'I’ll have Pip check for new signups at 8 AM and bring you the final list.', milo),
  ],
  dawn: [
    post(2, 'I found **32 new signups** overnight. Three addresses were already on the list.', pip),
    post(1, 'That brings us from 1,240 to **1,269 people**. Nori is updating the draft.', milo),
  ],
  morning: [
    post(
      1,
      'Good morning! We have **1,269 unique contacts** after removing 3 duplicates. Nori’s invite is ready for the 9 AM launch.',
      milo,
    ),
  ],
  review: [
    post(
      1,
      '**You’re in! Welcome to Studio North**\n\nYour workspace is ready. Pick a template to start your first project.\n\nThe Studio North team',
      milo,
    ),
  ],
  approved: [post(1, '**Approved for 9 AM.** The invite is ready for all 1,269 people.', milo)],
}

export type Period = 'night' | 'dawn' | 'morning'

export function Briefing({ period }: { period: Period }) {
  const [view, setView] = useState<keyof typeof updates>(period)
  const hour = period === 'night' ? 23 : 8
  const minute = period === 'morning' ? 45 : 0
  return (
    <div className="brief-chat bg-surface-sheet text-primary">
      <header>
        <strong>{view === 'review' ? 'Launch email' : 'Launch day'}</strong>
        {view === 'approved' && <span className="text-xs text-secondary">No email sent</span>}
      </header>
      <div className="brief-updates" aria-live="polite">
        {updates[view].map((message, i) => (
          <ChannelMessage
            key={view + message.id}
            message={message}
            first
            fresh={false}
            at={new Date().setHours(hour, minute + i, 0, 0)}
            agent={message.metadata.sender.id === pip.sessionId ? pip : milo}
            ownAgent={false}
            viewerId={USER.id}
            teamId={TEAM}
            links={{ channelId: DM, renderLink: (_, children) => children }}
            onOpenSession={() => {}}
          />
        ))}
      </div>
      {period === 'morning' && (
        <div className="brief-actions">
          {view === 'approved' ? (
            <Button size="sm" variant="secondary" onClick={() => setView('morning')}>
              Reset demo
            </Button>
          ) : (
            <>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setView(view === 'review' ? 'morning' : 'review')}
              >
                {view === 'review' ? 'Back' : 'Review email'}
              </Button>
              <Button size="sm" onClick={() => setView('approved')}>
                Approve &amp; send
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
