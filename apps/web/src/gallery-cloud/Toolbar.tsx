import Moon02Icon from '@hugeicons/core-free-icons/Moon02Icon'
import PanelLeftIcon from '@hugeicons/core-free-icons/PanelLeftIcon'
import SmartPhone01Icon from '@hugeicons/core-free-icons/SmartPhone01Icon'
import Sun03Icon from '@hugeicons/core-free-icons/Sun03Icon'
import { HugeiconsIcon } from '@hugeicons/react'

import { ArrowLeft, ArrowRight, Expand, Monitor, RotateCcw } from '../components/code/icons'
import { Button } from '../components/ui/button'

import { screens } from './scenarios'

import type { Demo, Options, Screen } from './scenarios'
import type { ReactNode } from 'react'

export function Tool({
  label,
  onClick,
  active,
  children,
}: {
  label: string
  onClick: () => void
  active?: boolean
  children: ReactNode
}) {
  return (
    <Button
      variant="plain"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onClick={onClick}
      className="grid size-8 shrink-0 place-items-center rounded-lg text-secondary hover:bg-state-hover hover:text-main aria-pressed:bg-surface-raised aria-pressed:text-main aria-pressed:shadow-sm"
    >
      {children}
    </Button>
  )
}

export function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <img src="/favicon.svg" alt="" className="size-7 rounded-lg" />
      <span className="text-[16px] font-semibold tracking-tight">Ngertiin</span>
      <span className="rounded-md border border-line-control px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-secondary">
        CLOUD-3
      </span>
    </div>
  )
}

export function Toolbar({
  demo,
  configure,
  select,
  collapse,
  expand,
}: {
  demo: Demo
  configure: (patch: Partial<Options>) => void
  select: (target: Screen) => void
  collapse: () => void
  expand: () => void
}) {
  const { screen, dark, english, t, width } = demo
  const index = screens.findIndex(([key]) => key === screen)
  const current = screens[index]
  const menu = t('Daftar layar', 'Screen list')

  const move = (by: number) => select(screens[(index + by + screens.length) % screens.length][0])
  const full = t('Layar penuh', 'Full screen')

  return (
    <header className="cloud-toolbar flex min-w-0 items-center gap-1 px-1.5 min-[500px]:gap-2 sm:px-3">
      <Tool label={menu} onClick={collapse}>
        <HugeiconsIcon icon={PanelLeftIcon} size={18} />
      </Tool>
      <div className="flex shrink-0 items-center">
        <Tool label={t('Layar sebelumnya', 'Previous screen')} onClick={() => move(-1)}>
          <ArrowLeft />
        </Tool>
        <span className="px-1 font-mono text-xs tabular-nums text-secondary">
          {String(index + 1).padStart(2, '0')}
          <span className="text-tertiary">/{screens.length}</span>
        </span>
        <Tool label={t('Layar berikutnya', 'Next screen')} onClick={() => move(1)}>
          <ArrowRight />
        </Tool>
      </div>
      <span className="text-[11px] font-medium text-tertiary min-[525px]:hidden">Demo</span>
      <span className="hidden min-w-0 items-center gap-3 truncate text-[13px] font-medium min-[525px]:flex">
        <span className="h-4 border-l border-line-control" />
        <span className="truncate">{t(current[2], current[3])}</span>
      </span>
      <div className="ml-auto flex items-center gap-0.5">
        <div className="mr-2 hidden items-center rounded-[10px] bg-surface-sunken p-0.5 sm:flex">
          <Tool
            label={t('Lebar penuh', 'Full width')}
            active={!width}
            onClick={() => configure({ width: 0 })}
          >
            <Monitor />
          </Tool>
          <Tool
            label={t('Ponsel 390 px', 'Phone 390 px')}
            active={width === 390}
            onClick={() => configure({ width: 390 })}
          >
            <HugeiconsIcon icon={SmartPhone01Icon} size={17} />
          </Tool>
          <Tool
            label={t('Ponsel 320 px', 'Phone 320 px')}
            active={width === 320}
            onClick={() => configure({ width: 320 })}
          >
            <span className="text-[11px] font-medium">320</span>
          </Tool>
        </div>
        <Tool
          label={english ? 'Bahasa Indonesia' : 'English'}
          onClick={() => configure({ english: !english })}
        >
          <span className="text-xs font-semibold">{english ? 'EN' : 'ID'}</span>
        </Tool>
        <Tool label={dark ? 'Paper' : 'Ink'} onClick={() => configure({ dark: !dark })}>
          <HugeiconsIcon icon={dark ? Sun03Icon : Moon02Icon} size={17} />
        </Tool>
        <Tool label={t('Ulangi layar', 'Reset screen')} onClick={() => select(screen)}>
          <RotateCcw />
        </Tool>
        <Tool label={full} onClick={expand}>
          <Expand />
        </Tool>
      </div>
    </header>
  )
}
