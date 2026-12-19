import { useEffect, useState } from 'react'

import { Buddy } from '../views/onboarding/setup/Portrait'

import type { Look } from '../views/onboarding/setup/Portrait'

export type Bot = { name: string; look: Look; model: string; message: string }
export function FirstChat({ bot }: { bot: Bot }) {
  const [phase, setPhase] = useState(0)

  useEffect(() => {
    const timers = [450, 2100].map((ms, i) => setTimeout(() => setPhase(i + 1), ms))

    return () => timers.forEach(clearTimeout)
  }, [])
  const avatar = (
    <div className="size-10 shrink-0 rounded-xl bg-surface-sunken p-1">
      <Buddy look={bot.look} />
    </div>
  )

  return (
    <div className="@container flex h-full text-sm text-main">
      <aside className="sidebar-surface hidden w-56 shrink-0 px-3 pt-12 @2xl:block">
        <strong className="px-3 text-base">Studio</strong>
        <p className="mb-2 mt-7 px-3 text-xs text-secondary">Direct messages</p>
        <div className="flex items-center gap-2 rounded-xl bg-state-selected p-2">
          {avatar}
          <span className="truncate">{bot.name}</span>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col bg-surface-canvas">
        <header className="flex items-center gap-3 border-b border-line-control px-6 pb-3 pt-7">
          {avatar}
          <div className="min-w-0">
            <strong className="block truncate">{bot.name}</strong>
            <p className="text-xs text-secondary">{bot.model || 'No model connected'}</p>
          </div>
        </header>
        <div
          className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-end gap-6 overflow-auto p-6"
          aria-live="polite"
        >
          {!bot.model ? (
            <p>Connect a model to start chatting with {bot.name}.</p>
          ) : (
            <>
              <div className="flex gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-sunken">
                  SR
                </span>
                <div>
                  <strong>Sam Rivera</strong>
                  <p className="mt-1">{bot.message}</p>
                </div>
              </div>
              <div className="flex min-h-24 gap-3">
                {phase > 0 && (
                  <>
                    {avatar}
                    <div className="min-w-0">
                      <strong className="block truncate">{bot.name}</strong>
                      {phase === 1 ? (
                        <p className="mt-1 text-secondary motion-safe:animate-pulse">Thinking…</p>
                      ) : (
                        <p className="mt-1">
                          Hi Sam! 🌱 Let’s set up your workspace around your day. What’s one task
                          you’d love to spend less time on?
                        </p>
                      )}
                    </div>
                  </>
                )}
              </div>
            </>
          )}
          <div className="rounded-2xl border border-line-control p-4 text-secondary">
            Message {bot.name}…
          </div>
        </div>
      </div>
    </div>
  )
}
