import { PanelLeft } from 'lucide-react'
import { useState } from 'react'

import { ink, quiet, section } from '../options'
import { Home } from '../redesign/Home'
import { group } from '../sample'

import { orbitBots, projects } from './data'
import { OrbitDialog } from './OrbitDialog'
import { OrbitSidebar } from './OrbitSidebar'
import { Chat, Project } from './Panels'

const sidebarOnly = section === 'sidebar'

export function Orbit() {
  const [collapsed, collapse] = useState(false)
  const [mode, switchMode] = useState<'flow' | 'code'>('flow')
  const [page, switchPage] = useState<'home' | 'chats'>('home')
  const [thread, selectThread] = useState('')
  const [repositories, setRepositories] = useState(projects)
  const [project, selectProject] = useState(projects[0])
  const [dialog, show] = useState('')
  const [answer, respond] = useState(quiet ? 'Selesai' : '')
  const [sent, save] = useState<{ thread: string; text: string }[]>([])
  const [drafts, write] = useState<Record<string, string>>({})
  const conversations = [...orbitBots, group]
  const selected = conversations.find((item) => item.id === thread)
  const previews = conversations.map((item) => {
    const index = sent.findIndex((message) => message.thread === item.id)
    const original = item.id === 'mochi' && answer ? 'Sampul buletin sudah dipilih.' : item.message

    return {
      ...item,
      message: index < 0 ? original : sent[index].text,
      minutes: index < 0 ? item.minutes : index - sent.length,
    }
  })

  function open(key: string) {
    show('')
    if (key === 'collapse') return collapse(true)
    if (mode === 'flow' && (key === 'flow' || (key === 'chats' && page === 'chats'))) {
      switchPage('home')
      selectThread('')

      return
    }
    if (key === 'code' || key === 'flow') return switchMode(key)
    if (key === 'chats') {
      switchMode('flow')
      switchPage('chats')

      return
    }
    const repository = repositories.find((item) => item.id === key)

    if (repository) {
      selectProject(repository)
      if (sidebarOnly) show('project')

      return
    }
    if (conversations.some((item) => item.id === key)) {
      switchMode('flow')
      selectThread(key)
      if (key === group.id) switchPage('chats')
      if (sidebarOnly) show('conversation')

      return
    }
    show(key)
  }

  function addProject(name: string) {
    const item = {
      id: `project-${String(repositories.length)}`,
      name,
      branch: 'main',
      message: 'Proyek baru di Studio Sore.',
    }

    setRepositories([...repositories, item])
    selectProject(item)
    show('')
  }

  const actions = { open, answer, respond }

  function pane() {
    if (mode === 'code') return <Project project={project} />
    if (selected)
      return (
        <Chat
          key={thread}
          conversation={selected}
          replies={sent
            .filter((message) => message.thread === thread)
            .map((message) => message.text)
            .reverse()}
          draft={drafts[thread] ?? ''}
          write={(value) => write({ ...drafts, [thread]: value })}
          send={(text) => save([{ thread, text }, ...sent])}
          answer={answer}
          open={open}
        />
      )

    return <Home design="a" {...actions} />
  }

  return (
    <div
      className={`relative flex h-full min-h-0 overflow-hidden text-primary ${ink ? 'bg-surface-sunken' : 'bg-surface-canvas'}`}
    >
      {collapsed ? (
        <button
          aria-label="Buka sidebar"
          className="absolute left-3 top-3 z-50 rounded-lg bg-surface-sheet p-2 hover:bg-state-hover"
          onClick={() => collapse(false)}
        >
          <PanelLeft size={17} />
        </button>
      ) : (
        <OrbitSidebar
          mode={mode}
          page={page}
          selected={mode === 'code' ? project.id : thread}
          previews={previews}
          repositories={repositories}
          open={open}
          answer={answer}
        />
      )}
      {!sidebarOnly && (
        <main className="workspace-content-surface flex min-w-0 flex-1 flex-col overflow-hidden">
          {pane()}
        </main>
      )}
      {dialog && (
        <OrbitDialog
          key={dialog}
          id={dialog}
          code={mode === 'code'}
          close={() => show('')}
          searchItems={mode === 'code' ? repositories : conversations}
          addProject={addProject}
          detail={mode === 'code' ? project : selected}
          {...actions}
        />
      )}
    </div>
  )
}
