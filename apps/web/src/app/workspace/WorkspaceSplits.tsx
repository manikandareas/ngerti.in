import { clsx } from 'clsx'
import { SidebarSlotHost } from './SidebarSlotHost'
import { SplitDropOverlay } from './SplitDropOverlay'
import { dropPane } from './splitLayout'
import { GLIDE } from './usePaneDropPreview'
import { WorkspacePaneContext } from './WorkspacePaneContext'

import { useWorkspaceSplits } from './useWorkspaceSplits'

export function WorkspaceSplits(options: Parameters<typeof useWorkspaceSplits>[0]) {
  const splitState = useWorkspaceSplits(options)
  const {
    Pane,
    props,
    narrowWeb,
    sidebarCollapsed,
    toggleSidebarCollapsed,
    setLayout,
    placed,
    gliding,
    onPreview,
    activeId,
    sessionSearchOpen,
    setActiveId,
    setSessionSearchOpen,
    sidebar,
    focusSurfaces,
    stores,
    seeds,
    registrations,
    focusSession,
    split,
    openSessionBeside,
    registerLinkOpener,
    rects,
    multiple,
    close,
    keepOnly,
    win,
    handleLogout,
  } = splitState

  return (
    <div className={clsx('flex h-full min-h-0 overflow-hidden', narrowWeb && 'workspace-flush')}>
      <div className="flex shrink-0">
        <SidebarSlotHost slot={sidebar} />
      </div>
      <div className="workspace-desk relative min-w-0 flex-1">
        {/* Flat keyed leaves stay mounted even when the split tree changes shape. */}
        {rects.map((rect) => {
          let registerStore = registrations.get(rect.id)

          if (!registerStore) {
            registerStore = (store) => win.register(rect.id, store)
            registrations.set(rect.id, registerStore)
          }

          const at = placed.get(rect.id) ?? rect
          const cornerPane = sidebarCollapsed && rect.left === 0 && rect.top === 0

          return (
            <WorkspacePaneContext.Provider
              key={rect.id}
              value={{
                paneId: rect.id,
                sessionSearchOpen,
                setSessionSearchOpen,
                focusSession,
                openSessionBeside: (sessionId, teamId) =>
                  openSessionBeside(rect.id, sessionId, teamId),
                sidebarCollapsed,
                toggleSidebarCollapsed,
                cornerPane,
                isTabFocused: () => focusSurfaces.get(rect.id) === 'tab',
                closePane: () => close(rect.id),
                closeOtherPanes: () => keepOnly(rect.id),
                split: multiple,
                active: activeId === rect.id,
                sidebar,
                initialState: seeds.get(rect.id),
                registerStore,
                registerLinkOpener,
              }}
            >
              <section
                data-workspace-split-pane={rect.id}
                data-pane-active={activeId === rect.id ? 'true' : 'false'}
                data-split-multiple={multiple ? 'true' : undefined}
                className={clsx(
                  'group/pane absolute flex min-h-0 min-w-0 flex-col overflow-hidden',
                  multiple && 'border border-line-control/60',
                  activeId !== rect.id && 'opacity-50',
                  // Panes slide over the split area's own background, so crossing panes leave no gaps.
                  gliding && [
                    'bg-main transition-[left,top,width,height] will-change-[left,top,width,height]',
                    GLIDE,
                  ],
                )}
                style={{
                  left: `${String(at.left)}%`,
                  top: `${String(at.top)}%`,
                  width: `${String(at.width)}%`,
                  height: `${String(at.height)}%`,
                }}
                onPointerDownCapture={() => setActiveId(rect.id)}
                onFocusCapture={() => setActiveId(rect.id)}
              >
                <div
                  className="relative min-h-0 flex-1 overflow-hidden"
                  style={{ containerType: 'inline-size' }}
                >
                  <Pane {...props} onLogout={handleLogout} />
                </div>
              </section>
            </WorkspacePaneContext.Provider>
          )
        })}
        <SplitDropOverlay
          rects={rects}
          placed={placed}
          onPreview={onPreview}
          stores={stores}
          split={split}
          place={(target, id, zone) => {
            setLayout((value) => dropPane(value, target, id, zone))
            focusSurfaces.set(id, 'session')
            setActiveId(id)
          }}
        />
      </div>
    </div>
  )
}
