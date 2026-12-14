import { useEffect, useLayoutEffect } from 'react'

import { resourceIcons } from '../../../components/code/codeResourceLabels'
import { Info, PanelRight } from '../../../components/code/icons'
import { nextRegion } from '../../../lib/regionShortcut'

import { codeCombo, codeCommands, publishCodeCommands } from './codeBindings'

import type { CodePanelController } from './usePanelNavigation'

export function usePanelShortcuts(controller: CodePanelController) {
  const { ws, toolbar, drawer } = controller.input
  const {
    bindings,
    active,
    panel,
    root,
    launcher,
    popover,
    setPopover,
    closed,
    ready,
    update,
    composer,
    focusComposer,
    focusChat,
    hide,
    showLauncher,
    dismissLauncher,
    tools,
  } = controller.view
  const { close, reopen, toggleTerminal, launch, toggleDetails } = controller.navigation
  const command = (id: string) => {
    if (id === 'launcher') {
      showLauncher()

      return true
    }
    if (id === 'details') {
      toggleDetails()

      return true
    }
    const resource = tools.find(([, r]) => r.kind === id)?.[1]

    if (!resource) return false
    if (resource.kind === 'terminal') toggleTerminal()
    else launch(resource)

    return true
  }
  const capabilities = tools.map(([, resource]) => resource.kind).join(',')

  useLayoutEffect(() => {
    if (!active || !ready) return
    const kinds = new Set(capabilities.split(','))

    return publishCodeCommands(
      codeCommands.flatMap(([id, label]) => {
        if (id !== 'launcher' && id !== 'details' && !kinds.has(id)) return []

        return [
          {
            id: `code.${id}`,
            label,
            group: 'Actions' as const,
            combo: bindings[id] || undefined,
            icon: id === 'launcher' ? PanelRight : id === 'details' ? Info : resourceIcons[id],
          },
        ]
      }),
    )
  }, [active, ready, capabilities, bindings])
  const cycle = (step: 1 | -1) => {
    const parent = root.current?.parentElement
    const box = composer()
    const sidebar = document.querySelector<HTMLElement>('[data-focus-region=sidebar]')
    const details = parent?.querySelector<HTMLElement>('[data-code-details]')
    const area = panel.visible ? root.current : details
    const controls = [
      [
        sidebar,
        sidebar?.querySelector<HTMLElement>('[aria-current=page]') ??
          sidebar?.querySelector<HTMLElement>('button[aria-pressed=true]'),
      ],
      [box, box],
      [toolbar, toolbar?.querySelector<HTMLElement>('button')],
      [
        area,
        area?.querySelector<HTMLElement>(
          launcher ? '[data-code-launcher] button' : '[role=tab][aria-selected=true]',
        ) ?? area?.querySelector<HTMLElement>('button:not([disabled])'),
      ],
      [drawer, drawer?.querySelector<HTMLElement>('.xterm-helper-textarea')],
    ].filter(
      (pair): pair is [HTMLElement, HTMLElement] =>
        Boolean(pair[0]) &&
        Boolean(pair[1]?.checkVisibility()) &&
        !pair[1]?.closest('[inert],[hidden]'),
    )
    const index = controls.findIndex(([el]) => el.contains(document.activeElement))
    const next = controls[nextRegion(index, controls.length, step)]?.[1]

    if (next && next === box) focusComposer()
    else next?.focus()

    return Boolean(next)
  }

  useEffect(() => {
    if (!active || !ready) return
    const keydown = (event: KeyboardEvent) => {
      if (
        event.isComposing ||
        event.keyCode === 229 ||
        event.defaultPrevented ||
        event.repeat ||
        ws.settingsOpen ||
        ws.sessionSearchOpen ||
        document.querySelector(
          '[role="dialog"][aria-modal="true"],[role="menu"],[role="alertdialog"]',
        )
      )
        return
      const target = event.target instanceof Element ? event.target : null
      const cmd = event.metaKey || event.ctrlKey
      const key = event.key.toLowerCase()
      const own = target && root.current?.contains(target)
      const shortcuts = cmd && !document.documentElement.classList.contains('web-shell')
      const stop = () => {
        event.preventDefault()
        event.stopImmediatePropagation()
      }

      if (key === 'f6' && !cmd && !event.altKey) {
        if (cycle(event.shiftKey ? -1 : 1)) stop()

        return
      }
      if (target?.closest('.xterm,[data-code-terminal],[data-code-side],[data-code-device]')) return
      if (target?.closest('[data-code-browser]') && !(cmd && (key === 'w' || key === 't'))) return
      if (
        launcher &&
        !target?.closest(
          'input,textarea,select,[contenteditable="true"],[role="textbox"],[role="combobox"],[role="dialog"],[role="listbox"]',
        )
      ) {
        if (event.key === 'Escape') {
          stop()
          dismissLauncher()

          return
        }
        const matched = tools.find(
          ([code]) => code === (event.shiftKey ? '⇧' : '') + key.toUpperCase(),
        )

        if (!cmd && !event.altKey && matched) {
          stop()
          launch(matched[1])

          return
        }
      }
      if (key === 'escape' && popover) {
        stop()
        setPopover(false)
        focusChat()

        return
      }
      if (key === 'escape' && panel.visible && own && target?.closest('[role=tablist]')) {
        stop()
        hide()

        return
      }
      if (!cmd) return
      const combo = codeCombo(event)
      const id = combo && codeCommands.find(([name]) => bindings[name] === combo)?.[0]

      if (id && command(id)) {
        stop()

        return
      }
      if (event.altKey) return
      if (
        key === 'f' &&
        own &&
        !event.shiftKey &&
        root.current?.querySelector<HTMLElement>('[data-code-active] [data-code-search]')
      ) {
        stop()
        const search = root.current.querySelector<HTMLElement>(
          '[data-code-active] [data-code-search]',
        )

        if (search instanceof HTMLButtonElement) search.click()
        else search?.focus()

        return
      }
      if (key === 'w' && shortcuts && panel.visible && panel.active) {
        stop()
        close([panel.active])

        return
      }
      if (key === 't' && event.shiftKey && shortcuts && closed.length) {
        stop()
        reopen()
      }
    }
    const handle = (event: Event) => {
      const action = (
        event as CustomEvent<
          | string
          | {
              id: string
              teamId: string
              sessionId: string
              paneId: string
              searchText?: string
            }
        >
      ).detail

      if (typeof action !== 'string') {
        if (
          action?.teamId !== controller.input.teamId ||
          action.sessionId !== controller.input.sessionId ||
          action.paneId !== controller.view.paneId ||
          !action.id?.startsWith('code.')
        )
          return
        if (action.id === 'code.searchText') {
          const searchText = action.searchText?.trim()

          if (!searchText || searchText.length > 200 || !tools.some(([, r]) => r.kind === 'search'))
            return
          controller.navigation.choose({ kind: 'search' }, false, { searchText })
          event.preventDefault()
        } else if (command(action.id.slice(5))) event.preventDefault()

        return
      }
      if (
        ws.settingsOpen ||
        ws.sessionSearchOpen ||
        document.querySelector('[aria-modal="true"],[role="menu"],[role="alertdialog"]')
      )
        return
      if (action === 'focus-next-region' || action === 'focus-previous-region') {
        if (cycle(action === 'focus-next-region' ? 1 : -1)) event.preventDefault()

        return
      }
      if (action === 'close-tab' && panel.visible && panel.active) {
        event.preventDefault()
        close([panel.active])
      }
      if (action === 'reopen-closed-tab' && closed.length) {
        event.preventDefault()
        reopen()
      }
      if (
        (action === 'next-tab' || action === 'previous-tab') &&
        panel.visible &&
        panel.tabs.length
      ) {
        event.preventDefault()
        const index = panel.tabs.findIndex((t) => t.id === panel.active)

        update({
          active:
            panel.tabs[
              (index + (action === 'next-tab' ? 1 : -1) + panel.tabs.length) % panel.tabs.length
            ].id,
        })
      }
    }

    window.addEventListener('ngertiin:code-shortcut', handle)
    window.addEventListener('keydown', keydown, true)

    return () => {
      window.removeEventListener('keydown', keydown, true)
      window.removeEventListener('ngertiin:code-shortcut', handle)
    }
  })
}
