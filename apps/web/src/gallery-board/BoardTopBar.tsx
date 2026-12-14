import {
  ChevronDown,
  Filter,
  Layers,
  Lock,
  Moon,
  Plus,
  Search,
  Settings2,
  Star,
  Sun,
  Users,
} from 'lucide-react'
import { Button } from '../components/ui/button'
import { BOTS, PROJECTS } from './types'

import type { GalleryBoardModel } from './useGalleryBoard.ts'

export function BoardTopBar({ model }: { model: GalleryBoardModel }) {
  const {
    theme,
    setTheme,
    boards,
    setBoards,
    setActiveBoardId,
    search,
    setSearch,
    compact,
    setCompact,
    filterOpen,
    setFilterOpen,
    filterProject,
    setFilterProject,
    filterBot,
    setFilterBot,
    filterExec,
    setFilterExec,
    boardMenuOpen,
    setBoardMenuOpen,
    setNewBoardOpen,
    setBoardSettingsOpen,
    setEditBoardName,
    setEditBoardPrefix,
    setEditBoardProject,
    activeBoard,
    boardCards,
    activeFilterCount,
  } = model

  return (
    <>
      {/* Top Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-4 border-b border-line-control/70 bg-surface-sheet px-4">
        {/* Left: Workspace / Multi-Board Switcher */}
        <div className="relative flex items-center gap-2 text-[13px]">
          <span className="text-tertiary">Northwind</span>
          <span className="text-tertiary">/</span>
          <span className="text-secondary">
            {activeBoard.visibility === 'team' ? 'Team Boards' : 'Private'}
          </span>
          <span className="text-tertiary">/</span>

          <button
            type="button"
            onClick={() => setBoardMenuOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-semibold text-primary transition-colors hover:bg-state-hover"
          >
            {activeBoard.visibility === 'private' ? (
              <Lock className="h-3.5 w-3.5 text-status-warning" />
            ) : (
              <Users className="h-3.5 w-3.5 text-link" />
            )}
            <span>{activeBoard.name}</span>
            <ChevronDown className="h-3.5 w-3.5 text-tertiary" />
          </button>

          <Button
            size="icon-sm"
            variant="ghost"
            onClick={() =>
              setBoards((prev) =>
                prev.map((b) => (b.id === activeBoard.id ? { ...b, starred: !b.starred } : b)),
              )
            }
            className={activeBoard.starred ? 'text-status-warning' : 'text-tertiary'}
            title="Star board"
          >
            <Star className="h-3.5 w-3.5" fill={activeBoard.starred ? 'currentColor' : 'none'} />
          </Button>

          <Button
            size="icon-sm"
            variant="ghost"
            onClick={() => {
              setEditBoardName(activeBoard.name)
              setEditBoardPrefix(activeBoard.keyPrefix)
              setEditBoardProject(activeBoard.defaultProjectId ?? '')
              setBoardSettingsOpen(true)
            }}
            title="Board settings"
          >
            <Settings2 className="h-3.5 w-3.5" />
          </Button>

          {boardMenuOpen && (
            <div className="absolute left-28 top-full z-40 mt-1.5 w-64 rounded-xl border border-line-control bg-surface-raised p-1.5 shadow-xl">
              <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-tertiary">
                Team Boards
              </div>
              {boards
                .filter((b) => b.visibility === 'team')
                .map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => {
                      setActiveBoardId(b.id)
                      setBoardMenuOpen(false)
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
                      b.id === activeBoard.id
                        ? 'bg-state-selected font-medium text-primary'
                        : 'text-secondary hover:bg-state-hover hover:text-primary'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Users className="h-3.5 w-3.5 text-link" />
                      {b.name}
                    </span>
                    <span className="font-mono text-[10.5px] text-tertiary">{b.keyPrefix}</span>
                  </button>
                ))}

              <div className="mt-1.5 border-t border-line-control/70 px-2 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-wider text-tertiary">
                Private Boards
              </div>
              {boards
                .filter((b) => b.visibility === 'private')
                .map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => {
                      setActiveBoardId(b.id)
                      setBoardMenuOpen(false)
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
                      b.id === activeBoard.id
                        ? 'bg-state-selected font-medium text-primary'
                        : 'text-secondary hover:bg-state-hover hover:text-primary'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Lock className="h-3.5 w-3.5 text-status-warning" />
                      {b.name}
                    </span>
                    <span className="font-mono text-[10.5px] text-tertiary">{b.keyPrefix}</span>
                  </button>
                ))}

              <button
                type="button"
                onClick={() => {
                  setBoardMenuOpen(false)
                  setNewBoardOpen(true)
                }}
                className="mt-1.5 flex w-full items-center gap-2 border-t border-line-control/70 px-2.5 pb-1.5 pt-2 text-[12.5px] font-medium text-link hover:opacity-85"
              >
                <Plus className="h-3.5 w-3.5" />
                New board
              </button>
            </div>
          )}
        </div>

        {/* Right: Count, Search, Filter, Compact, Theme */}
        <div className="flex items-center gap-2">
          <span className="mr-1 text-[12px] text-tertiary tabular-nums">
            {boardCards.length} {boardCards.length === 1 ? 'ticket' : 'tickets'}
          </span>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-tertiary" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search"
              className="h-8 w-44 rounded-lg border border-line-control bg-surface-sunken pl-8 pr-2.5 text-[12.5px] text-primary outline-none transition-colors placeholder:text-tertiary focus:border-line-active"
            />
          </div>

          <div className="relative">
            <Button
              size="sm"
              variant={activeFilterCount > 0 ? 'secondary' : 'ghost'}
              onClick={() => setFilterOpen((o) => !o)}
            >
              <Filter className="h-3.5 w-3.5" />
              Filter
              {activeFilterCount > 0 && (
                <span className="rounded-full bg-action-primary px-1.5 py-0.5 text-[10px] text-inverse">
                  {activeFilterCount}
                </span>
              )}
            </Button>

            {filterOpen && (
              <div className="absolute right-0 top-full z-40 mt-1.5 w-64 space-y-3 rounded-xl border border-line-control bg-surface-raised p-3 text-[12px] shadow-xl">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-primary">Filter tickets</span>
                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setFilterProject('all')
                        setFilterBot('all')
                        setFilterExec('all')
                      }}
                      className="text-[11px] text-link hover:underline"
                    >
                      Reset
                    </button>
                  )}
                </div>

                <label className="block space-y-1">
                  <span className="text-secondary">Project</span>
                  <select
                    value={filterProject}
                    onChange={(e) => setFilterProject(e.target.value)}
                    className="w-full rounded-lg border border-line-control bg-surface-sheet px-2 py-1.5 text-primary outline-none"
                  >
                    <option value="all">All projects</option>
                    <option value="none">No project</option>
                    {PROJECTS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-secondary">Assignee Bot</span>
                  <select
                    value={filterBot}
                    onChange={(e) => setFilterBot(e.target.value)}
                    className="w-full rounded-lg border border-line-control bg-surface-sheet px-2 py-1.5 text-primary outline-none"
                  >
                    <option value="all">All bots</option>
                    <option value="none">Unassigned</option>
                    {BOTS.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-secondary">Execution state</span>
                  <select
                    value={filterExec}
                    onChange={(e) => setFilterExec(e.target.value)}
                    className="w-full rounded-lg border border-line-control bg-surface-sheet px-2 py-1.5 text-primary outline-none"
                  >
                    <option value="all">Any state</option>
                    <option value="idle">Idle</option>
                    <option value="waiting_deps">Waiting deps</option>
                    <option value="running">Running</option>
                    <option value="blocked">Blocked</option>
                    <option value="done">Done</option>
                  </select>
                </label>
              </div>
            )}
          </div>

          <Button
            size="sm"
            variant={compact ? 'secondary' : 'ghost'}
            onClick={() => setCompact((c) => !c)}
          >
            <Layers className="h-3.5 w-3.5" />
            Compact
          </Button>

          <Button
            size="icon-sm"
            variant="ghost"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </header>
    </>
  )
}
