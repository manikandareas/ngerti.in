import {
  forgetWorkspaceSearch,
  rememberWorkspaceSearch,
} from '../../../components/agent/summary/workspaceSearchState'
import { restoreCodeReference } from '../../../components/agent/panel/codeReferences'
import { useImperativeHandle, useLayoutEffect } from 'react'
import { t } from '../../../i18n'
import {
  endPreview,
  previewNeedsConfirmation,
} from '../../../components/code/browser/previewArtifacts'
import { unsavedCodeFiles } from '../../../components/code/unsavedCodeFiles'
import { resourceLabel } from '../../../components/code/codeResourceLabels'
import { toast } from '../../../components/ui/toast'
import { focusAtEnd } from '../../../components/agent/panel/composerSerialize'
import { takeCodeDiff } from './workMode'
import { checkoutPath, openResource, closeResources, reopenResource, resourceId } from './codeTabs'
import type { CodeResource, PanelState } from './codeTabs'
import type { CodePanelProps, PanelView } from './usePanelView'

export function usePanelNavigation(input: CodePanelProps, view: PanelView) {
  const { ws, teamId, sessionId, actions } = input
  const {
    code,
    paneId,
    active,
    scope,
    terminal,
    setClosing,
    panel,
    setPanel,
    setLauncher,
    popover,
    setPopover,
    closed,
    setClosed,
    setDirty,
    wide,
    cover,
    layout,
    ready,
    repository,
    update,
    focusChat,
    remember,
    hide,
    requestToolFocus,
  } = view
  const browser = (url?: string) => {
    const tab = crypto.randomUUID()

    choose({ kind: 'browser', tab, profile: 'private' })
    if (url)
      setPanel((prev) => ({
        ...prev,
        tabs: prev.tabs.map((row) =>
          row.id === 'browser:' + tab ? { ...row, browserAddress: url } : row,
        ),
      }))
  }
  const showTab = (resource: CodeResource, next: (state: PanelState) => PanelState) => {
    remember()
    setLauncher(false)
    setPopover(false)
    setPanel(next)
    if (resource.kind !== 'side' && resource.kind !== 'terminal')
      requestToolFocus(resource.kind === 'file', resourceId(resource))
  }
  const choose = (
    resource: CodeResource,
    preview = false,
    location?: { line?: number; column?: number; searchText?: string },
  ) => {
    if (resource.kind === 'browser' && !resource.tab) {
      choose({ ...resource, tab: crypto.randomUUID() })

      return
    }
    showTab(resource, (prev) =>
      openResource(
        prev.preview && unsavedCodeFiles.has(scope + prev.preview)
          ? { ...prev, preview: undefined }
          : prev,
        resource,
        preview,
        location,
      ),
    )
  }
  const side = (id: string) => {
    if (id === sessionId) hide()
    else choose({ kind: 'side', sessionId: id })
  }
  const file = (path: string, line?: number, column?: number, keep = false) => {
    if (checkoutPath(path)) choose({ kind: 'file', path }, !keep, { line, column })
    else toast.error(t('Unsupported file path'))
  }
  const diff = (runId?: string) =>
    choose({
      kind: 'diff',
      selection: runId ? { mode: 'run', runId, repository } : { mode: 'working', repository },
    })

  useImperativeHandle(actions, () => ({
    file,
    diff,
    side,
    browser,
    history: () => choose({ kind: 'history' }),
  }))
  useLayoutEffect(() => {
    if (!active || !ready || !layout.isSuccess) return
    const intent = takeCodeDiff(teamId, paneId, sessionId)

    if (intent) actions.current?.diff(intent.runId)
  }, [active, ready, layout.isSuccess, teamId, paneId, sessionId, actions])
  const endedTerminal = (id: string) =>
    terminal.terms.some(
      (row) => row.id === id && (row.exit !== undefined || row.state === 'expired'),
    )
  const close = (ids: string[], preserveTerminal = false, confirmed = false) => {
    const targets = panel.tabs.filter((tab) => ids.includes(tab.id))
    const edits = targets.filter((tab) => unsavedCodeFiles.has(scope + tab.id))
    const terms = targets.flatMap((tab) =>
      tab.resource.kind === 'terminal' ? [tab.resource.terminalId] : [],
    )
    const browsers = targets.filter((tab) => tab.resource.kind === 'browser')
    const preview = browsers.some((tab) => previewNeedsConfirmation(scope + tab.id))

    if (edits.some((tab) => unsavedCodeFiles.get(scope + tab.id)?.pending)) {
      toast.error(t('Check the pending save before closing.'))

      return
    }
    if (
      !confirmed &&
      (edits.length || preview || (terms.some((id) => !endedTerminal(id)) && !preserveTerminal))
    ) {
      setClosing({
        ids,
        preview,
        terms: preserveTerminal ? [] : terms,
        edits: edits.map((tab) => resourceLabel(tab.resource)),
      })

      return
    }
    if (!confirmed && !preserveTerminal && terms.length) void terminal.close(terms)
    for (const tab of browsers) endPreview(scope + tab.id)
    for (const tab of edits) unsavedCodeFiles.delete(scope + tab.id)
    const history = targets
      .filter((tab) => tab.resource.kind !== 'terminal')
      .map((tab) => {
        if (tab.resource.kind === 'browser') return { tab: { id: tab.id, resource: tab.resource } }
        if (tab.resource.kind === 'search' || tab.resource.kind === 'files')
          return {
            tab: { ...tab, searchText: undefined },
            search: forgetWorkspaceSearch(scope + tab.id),
          }

        return { tab }
      })

    setDirty((prev) => new Set([...prev].filter((id) => !ids.includes(id))))
    setClosed((prev) => [...history, ...prev].slice(0, 20))
    const next = closeResources(panel, new Set(ids))

    setPanel(next)
    if (!next.tabs.length) {
      setLauncher(false)
      focusChat()
    } else if (panel.active && ids.includes(panel.active) && !preserveTerminal) requestToolFocus()
  }
  const reopen = () => {
    if (!closed.length) return
    setClosed(closed.slice(1))
    const [{ tab, search }] = closed

    // A hidden page may still be in its host's short reconnect window.
    // Reopening a closed tab starts a new page without replaying its URL.
    if (tab.resource.kind === 'browser') choose({ ...tab.resource, tab: crypto.randomUUID() })
    else {
      if (search && !panel.tabs.some((row) => row.id === tab.id))
        rememberWorkspaceSearch(scope + tab.id, search)
      showTab(tab.resource, (state) => reopenResource(state, tab))
    }
  }
  const attach = (text: string) => {
    if (!active || ws.selectedSessionId !== sessionId) return
    ws.enqueueChatPrompt({ text: text + '\n', nonce: Date.now(), mode: 'text' })
    if (cover) hide()
  }
  const attachReference = (text: string) => {
    const editor = code?.editor?.current

    if (
      !active ||
      ws.selectedSessionId !== sessionId ||
      editor?.sessionId !== sessionId ||
      !editor.element.isConnected
    ) {
      toast.error(t('Open this task and try again.'))

      return
    }
    const element = editor.element

    element.append(
      document.createTextNode(element.textContent ? ' ' : ''),
      restoreCodeReference(text),
      document.createTextNode(' '),
    )
    element.dispatchEvent(new Event('input', { bubbles: true }))
    if (popover) setPopover(false)
    focusAtEnd(element)
  }
  const mark = (id: string, value: boolean) => {
    setDirty((prev) => {
      if (prev.has(id) === value) return prev
      const next = new Set(prev)

      if (value) next.add(id)
      else next.delete(id)

      return next
    })
    if (value) setPanel((prev) => (prev.preview === id ? { ...prev, preview: undefined } : prev))
  }
  const openTerminal = (id: string) => {
    terminal.show(false)
    terminal.setSplit(undefined)
    choose({ kind: 'terminal', terminalId: id })
  }
  const moveToDrawer = (id: string) => {
    const row = panel.tabs.find(
      (t) => t.resource.kind === 'terminal' && t.resource.terminalId === id,
    )

    if (row) close([row.id], true)
    terminal.setSelected(id)
    terminal.show(true)
    if (cover) hide()
  }
  const closeTerminal = (id: string) => {
    const row = panel.tabs.find(
      (t) => t.resource.kind === 'terminal' && t.resource.terminalId === id,
    )

    if (row) close([row.id])
    else if (endedTerminal(id)) void terminal.close([id])
    else setClosing({ ids: [], terms: [id], edits: [] })
  }
  const toggleTerminal = () => {
    if (terminal.selected && !terminal.open) moveToDrawer(terminal.selected)
    else void terminal.toggle()
  }
  const launch = (resource: CodeResource) => {
    if (resource.kind === 'terminal') {
      const id = terminal.add(undefined, repository, false)

      if (id) openTerminal(id)
    } else choose(resource)
  }
  const toggleDetails = () => {
    remember()
    if (wide && !panel.visible) update({ details: !panel.details })
    else setPopover(!popover)
  }

  return {
    browser,
    choose,
    side,
    file,
    diff,
    close,
    reopen,
    attach,
    attachReference,
    mark,
    openTerminal,
    moveToDrawer,
    closeTerminal,
    toggleTerminal,
    launch,
    toggleDetails,
  }
}

export type CodePanelController = {
  input: CodePanelProps
  view: PanelView
  navigation: ReturnType<typeof usePanelNavigation>
}
