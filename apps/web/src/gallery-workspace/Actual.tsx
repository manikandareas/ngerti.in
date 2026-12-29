import { QueryClientProvider } from '@tanstack/react-query'
import { PanelLeft } from 'lucide-react'
import { useState, useEffect } from 'react'

import { draftSurface } from '../app/workspace/code/workMode'
import { usePaneId } from '../app/workspace/WorkspacePaneContext'
import { Sidebar } from '../components/Sidebar'
import { ToastProvider } from '../components/ui/ToastProvider'
import { ThemeProvider } from '../hooks/ThemeProvider'
import { CurrentUserContext } from '../hooks/useCurrentUser'
import { WorkspaceTabContext } from '../hooks/useWorkspaceTab'
import { queryClient } from '../lib/query/client'
import { queryKeys } from '../lib/query/keys'
import { HomeView } from '../views/home/HomeView'

import { Destination } from './Destination'
import { resolveQuestion } from './fixtures'
import { section, quiet } from './options'
import { Chat } from './orbit/Panels'
import { bots, group, user, team, studio } from './sample'

queryClient.setDefaultOptions({ queries: { retry: false, refetchOnWindowFocus: false } })

export function Actual() {
  return (
    <QueryClientProvider client={queryClient}>
      <CurrentUserContext.Provider value={user}>
        <ThemeProvider>
          <WorkspaceTabContext.Provider
            value={{ isActive: true, tabId: 'preview', refreshKey: 0, pollTick: 0 }}
          >
            <ToastProvider>
              <Workspace />
            </ToastProvider>
          </WorkspaceTabContext.Provider>
        </ThemeProvider>
      </CurrentUserContext.Provider>
    </QueryClientProvider>
  )
}

function Workspace() {
  const pane = usePaneId()
  const [collapsed, collapse] = useState(false)
  const [thread, select] = useState(bots[0].id)
  const selected = [...bots, group].find((item) => item.id === thread) ?? bots[0]
  const sessionId = thread === group.id ? thread : `dm-${thread}`
  const [replies, send] = useState<Record<string, string[]>>({})
  const [drafts, write] = useState<Record<string, string>>({})
  const [destination, navigate] = useState('')
  const [answer, setAnswer] = useState(quiet ? 'Selesai' : '')

  useEffect(() => {
    const answered = () => {
      setAnswer('Selesai')
      void queryClient.invalidateQueries({ queryKey: queryKeys.agentSessions(team) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.inbox(team) })
    }

    window.addEventListener('preview-answer', answered)

    return () => window.removeEventListener('preview-answer', answered)
  }, [])
  function open(value: string) {
    if (value === 'team.agent' && draftSurface(team, pane).startsWith('code:')) {
      navigate('code')

      return true
    }
    if (value === 'team.board') {
      navigate('boards')

      return true
    }
    const key = value.replace(/^agent-session:|^team\.|^\/teams\/[^/]+\//, '').replace(/^dm-/, '')

    if (section === 'workspace' && (key === group.id || bots.some((bot) => bot.id === key))) {
      select(key)
      navigate('')
    } else navigate(key === 'home' || key === 'chats' ? '' : key)

    return true
  }
  const actions = { open, answer, respond: resolveQuestion }

  return (
    <div className="workspace-desk relative flex h-full min-h-0 overflow-hidden text-primary">
      {section !== 'home' && (
        <Sidebar
          scope={{ kind: 'team', teamId: team }}
          active=""
          agentSessionId={destination === 'code' ? null : sessionId}
          chatShown
          user={user}
          teamSegment={{ label: studio }}
          onLogout={() => open('account')}
          onSelect={open}
          onSearch={() => open('search')}
          onOpenSettings={() => open('account')}
          onOpenUserSettings={() => open('account')}
          collapsed={collapsed}
          onToggleCollapse={() => collapse(!collapsed)}
        />
      )}
      {collapsed && (
        <button
          aria-label="Buka sidebar"
          className="absolute left-3 top-3 z-50 rounded-lg bg-surface-sheet p-2 hover:bg-state-hover"
          onClick={() => collapse(false)}
        >
          <PanelLeft size={17} />
        </button>
      )}
      {section !== 'sidebar' && (
        <main className="workspace-content-surface flex min-w-0 flex-1 flex-col overflow-hidden">
          {section === 'home' ? (
            <HomeView teamId={team} onOpenLink={open} onOpenConversation={open} />
          ) : (
            <Chat
              key={thread}
              conversation={selected}
              answer={answer}
              open={open}
              replies={replies[thread] ?? []}
              send={(text) => send({ ...replies, [thread]: [...(replies[thread] ?? []), text] })}
              draft={drafts[thread] ?? ''}
              write={(text) => write({ ...drafts, [thread]: text })}
            />
          )}
        </main>
      )}
      {destination && (
        <Destination key={destination} id={destination} {...actions} close={() => navigate('')} />
      )}
    </div>
  )
}
