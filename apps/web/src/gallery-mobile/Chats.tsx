// The chat list: Bots and group chats, newest first, with swipe to archive.
import { Archive, Plus, Search } from 'lucide-react'
import { useState } from 'react'

import { botOf, threads } from './data'
import { SwipeRow } from './gestures'
import { Face, Faces, IconButton, Row, TabHeader } from './kit'
import { useApp } from './store'

export function Chats() {
  const { chats, push, notify, typing, pending } = useApp()
  const [hidden, setHidden] = useState<string[]>([])

  return (
    <div className="flex h-full flex-col">
      <TabHeader title="Chat">
        <IconButton icon={Search} label="Cari" onClick={() => push('search')} />
        <IconButton icon={Plus} label="Bot baru" onClick={() => push('new-bot')} />
      </TabHeader>
      <div className="m-scroll grow overflow-y-auto pb-[var(--m-clear)]">
        {threads
          .filter((thread) => !hidden.includes(thread.id))
          .map((thread) => {
            const last = chats[thread.id].at(-1)
            const asks = pending.find((item) => thread.kind === 'bot' && item.bot === thread.id)
            const speaker =
              last?.from === 'me'
                ? 'Kamu: '
                : last && thread.kind === 'group'
                  ? `${botOf(last.from).name}: `
                  : ''

            return (
              <SwipeRow
                key={thread.id}
                action="Arsipkan"
                icon={Archive}
                onAction={() => {
                  setHidden((now) => [...now, thread.id])
                  notify(`${thread.title} diarsipkan`, () =>
                    setHidden((now) => now.filter((id) => id !== thread.id)),
                  )
                }}
              >
                <Row
                  lead={
                    thread.kind === 'group' ? (
                      <Faces ids={thread.members} size={56} />
                    ) : (
                      <Face id={thread.id} size={56} />
                    )
                  }
                  title={
                    <span className="flex items-baseline gap-2">
                      <span className="min-w-0 grow truncate font-semibold">{thread.title}</span>
                      <span className="text-[13px] text-tertiary">{last?.time}</span>
                    </span>
                  }
                  note={
                    <span className="line-clamp-2">
                      {typing === thread.id
                        ? 'sedang menulis…'
                        : asks
                          ? `Menunggu kamu: ${asks.title}`
                          : speaker + (last?.text ?? '')}
                    </span>
                  }
                  noteClass={asks || typing === thread.id ? 'text-status-attention' : undefined}
                  end={<span />}
                  onClick={() => push('chat', thread.id)}
                />
              </SwipeRow>
            )
          })}
      </div>
    </div>
  )
}
