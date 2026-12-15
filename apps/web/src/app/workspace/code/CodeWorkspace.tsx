import { useLayoutEffect, useState, useRef, useCallback } from 'react'

import { ProjectForkDialog } from '../../../components/agent/summary/ProjectForkDialog'
import { SelectedMessage } from '../../../components/code/SelectedMessage'
import { addToSideDraft } from '../../../components/code/sideDraft'
import { useCodeStatus } from '../../../components/code/useCodeStatus'
import { toast } from '../../../components/ui/toast'
import { useTeamComputer } from '../../../hooks/useTeamComputers'
import { t } from '../../../i18n'
import { useProjectRegistry } from '../../../lib/projectRegistry'
import { workspaceBindingKey } from '../../../lib/projectWorkspace'
import { runtimeFilePathFromHref } from '../../../lib/runtimeFileLink'
import { WorkspaceAgentPane } from '../WorkspaceAgentPane'
import { usePaneId, useWorkspacePane } from '../WorkspacePaneContext'

import { CodeContext, useCodeEditor, useProjectBots, useWorkspaceBinding } from './CodeContext'
import { CodePanels } from './CodePanels'
import { useCodePreferences } from './codePreferences'
import { checkoutPath } from './codeTabs'
import { taskDropKey } from './taskDrop'
import {
  finishOpening,
  checkOpening,
  openingCodeTask,
  newCodeDraft,
  setWorkMode,
  updateCodeDraft,
  useWorkMode,
  draftSurface,
  workMode,
} from './workMode'

import type { CodePanelActions } from './CodePanels'
import type { AgentConversation } from '../../../api'
import type { UserInfo } from '../../../types'
import type { WorkspaceController } from '../useWorkspaceController'

export function CodeWorkspace({
  ws,
  user,
  teamId,
  task,
}: {
  ws: WorkspaceController
  user: UserInfo
  teamId: string
  task?: AgentConversation
}) {
  const { activity } = useCodePreferences()
  const paneId = usePaneId()
  const state = useWorkMode(teamId, paneId)
  const projects = useProjectRegistry(teamId)
  const sessionId = ws.selectedSessionId
  const workspace = task?.workspace
  const draft = sessionId ? undefined : state.drafts.find((row) => row.id === state.draftId)
  const project = projects.data?.find(
    (row) =>
      row.id === (sessionId ? workspace?.projectId : draft?.projectId) &&
      !row.unregisteredAt &&
      (!row.archivedAt || Boolean(sessionId)),
  )
  const bots = useProjectBots(teamId, draft && project?.id, draft?.bot)
  const device = useTeamComputer(teamId, draft && project?.computer)
  const { editor, registerEditor } = useCodeEditor()
  const chat = useRef<HTMLDivElement>(null)
  const [fork, setFork] = useState<string>()
  const [sideQuote, setSideQuote] = useState<{ sessionId: string; text: string }>()
  const actions = useRef<CodePanelActions | null>(null)
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null)
  const [contextBar, setContextBar] = useState<HTMLDivElement | null>(null)
  const [drawer, setDrawer] = useState<HTMLDivElement | null>(null)
  const [covered, setCovered] = useState(false)
  const binding = useWorkspaceBinding(workspace)
  const openLink = useCallback(
    (href: string) => {
      if (
        /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:[/?#]|$)/i.test(href) &&
        actions.current
      ) {
        actions.current.browser(href)

        return true
      }
      const resolved = runtimeFilePathFromHref(href)

      if (!resolved || !binding || !actions.current) return false
      const path = resolved.startsWith(`${binding.path}/`)
        ? resolved.slice(binding.path.length + 1)
        : !href.startsWith('/') && resolved.startsWith('/workspace/')
          ? resolved.slice('/workspace/'.length)
          : undefined

      if (!path || !checkoutPath(path)) {
        toast.error(t('This file is outside the current checkout.'))

        return true
      }
      const match = /(?::|#L)(\d+)(?::(\d+))?$/.exec(href)

      actions.current.file(
        path,
        match ? Number(match[1]) : undefined,
        match?.[2] ? Number(match[2]) : undefined,
      )

      return true
    },
    [binding],
  )

  useLayoutEffect(() => {
    if (!sessionId && !draft && !state.code) newCodeDraft(teamId, paneId, state.filter)
    if (sessionId && workspace?.projectId) {
      finishOpening(teamId, paneId, sessionId, true)
    }
  }, [sessionId, workspace?.projectId, draft, teamId, paneId, state.filter, state.code])
  // Resolve the Project default once. Later settings updates must not replace a draft choice.
  useLayoutEffect(() => {
    if (!draft?.inheritCheckout || !project || draft.launching) return
    updateCodeDraft(teamId, paneId, {
      ...draft,
      inheritCheckout: undefined,
      selection: { mode: project.settings.workspaceMode ?? 'root' },
    })
  }, [draft, project, teamId, paneId])
  const advance = () => {
    if (
      sessionId &&
      !window.dispatchEvent(
        new CustomEvent('ngertiin:advance-task', {
          detail: { teamId, paneId, sessionId },
          cancelable: true,
        }),
      )
    )
      return
    newCodeDraft(teamId, paneId, project?.id ?? state.filter)
    ws.workspaceActions.selectSession(null, {
      teamId,
      draftSurface: draftSurface(teamId, paneId),
    })
  }
  const launch = (id: string) => {
    const onFailure = async () => {
      if (!draft || (await checkOpening(teamId, paneId, id)) !== 'rejected') return
      const current = workMode(teamId, paneId)

      toast.error(
        t('Task could not start'),
        t('Your project, message and attachments were kept in Drafts.'),
      )
      if (current.mode === 'code' && current.code === id) {
        setWorkMode(teamId, paneId, { draftId: draft.id, code: null })
        ws.workspaceActions.selectSession(null, { teamId, draftSurface: `code:${draft.id}` })
      }
    }

    if (draft) openingCodeTask(teamId, paneId, id, draft)

    return onFailure
  }
  const latestSession = useRef(sessionId)

  useLayoutEffect(() => {
    latestSession.current = sessionId
  }, [sessionId])
  const allowed =
    sessionId !== null &&
    sessionId !== '' &&
    task !== undefined &&
    binding !== undefined &&
    workspace?.projectId !== undefined &&
    workspace.projectId !== '' &&
    (!workspace.state || workspace.state === 'ready')
  const status = useCodeStatus(
    allowed && task.sessionId === sessionId ? { teamId, sessionId, task, binding } : undefined,
    useWorkspacePane()?.active ?? true,
  )
  const supported =
    status.isSuccess && status.data.revision === 1 ? status.data.host.attachments : undefined

  return (
    <CodeContext.Provider
      value={{
        ...bots,
        activity,
        editor,
        registerEditor,
        registerContextBar: setContextBar,
        workspace:
          allowed && task.isOwner && !ws.selectedSessionReadOnly
            ? { sessionId, binding }
            : undefined,
        fileDrop:
          allowed && sessionId && task?.sessionId === sessionId
            ? { sessionId, supported, key: taskDropKey(teamId, paneId, sessionId) }
            : undefined,
        launch,
        advance,
        draft,
        project,
        projectOnline: device?.online,
        selectTask: (id) => ws.workspaceActions.selectSession(id, { teamId }),
        attachToDraft: allowed
          ? (text) => {
              if (latestSession.current !== sessionId) return false
              ws.enqueueChatPrompt({ text: `${text}\n`, nonce: Date.now(), mode: 'text' })

              return true
            }
          : undefined,
        chooseDraft: (next) => updateCodeDraft(teamId, paneId, next),
        toolbar: allowed ? (
          <div
            data-code-toolbar
            className="titlebar-no-drag flex shrink-0 items-center gap-0.5"
            ref={setToolbar}
          />
        ) : undefined,
        openHistory: allowed ? () => actions.current?.history() : undefined,
        forkTask: allowed && !ws.selectedSessionReadOnly ? () => setFork(sessionId) : undefined,
        openFile: (...args) => actions.current?.file(...args),
        openDiff: (runId) => actions.current?.diff(runId),
        openLink,
      }}
    >
      <div
        data-code-shell
        className="workspace-conversation-surface relative flex min-h-0 min-w-0 flex-1 overflow-hidden"
      >
        <div
          ref={chat}
          data-code-chat
          className="relative flex min-h-0 min-w-0 flex-1 flex-col"
          inert={allowed && covered}
        >
          <WorkspaceAgentPane ws={ws} teamId={teamId} user={user} />
          {allowed && task.isOwner && !ws.selectedSessionReadOnly && (
            <>
              <SelectedMessage
                key={sessionId}
                root={chat}
                quote={(text) =>
                  ws.enqueueChatPrompt({ text: `${text}\n`, nonce: Date.now(), mode: 'text' })
                }
                start={(text) => setSideQuote({ sessionId, text })}
              />
              {fork && fork === sessionId && (
                <ProjectForkDialog
                  sessionId={sessionId}
                  teamId={teamId}
                  projectId={workspace.projectId!}
                  path={binding.path}
                  kind="fork"
                  onClose={() => setFork(undefined)}
                  onOpen={(id) => ws.workspaceActions.selectSession(id, { teamId })}
                />
              )}
              {sideQuote && sideQuote.sessionId === sessionId && (
                <ProjectForkDialog
                  sessionId={sessionId}
                  teamId={teamId}
                  projectId={workspace.projectId!}
                  path={binding.path}
                  quote={sideQuote.text}
                  kind="side-chat"
                  onClose={() => setSideQuote(undefined)}
                  onOpen={(id) => {
                    addToSideDraft(teamId, id, sideQuote.text)
                    actions.current?.side(id)
                  }}
                />
              )}
            </>
          )}
          <div ref={setDrawer} className="contents" />
        </div>
        {allowed && (
          <CodePanels
            status={status}
            key={JSON.stringify([teamId, sessionId, workspaceBindingKey(binding), paneId])}
            userName={user.name}
            ws={ws}
            task={task}
            sessionId={sessionId}
            teamId={teamId}
            binding={binding}
            projectId={workspace.projectId!}
            toolbar={toolbar}
            contextBar={contextBar}
            drawer={drawer}
            actions={actions}
            onCover={setCovered}
          />
        )}
      </div>
    </CodeContext.Provider>
  )
}
