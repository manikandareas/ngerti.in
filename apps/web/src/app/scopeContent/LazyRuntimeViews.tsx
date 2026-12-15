import { lazy } from 'react'

export const DesktopView = lazy(() =>
  import('../../views/DesktopView').then((module) => ({ default: module.DesktopView })),
)
export const RuntimeTerminalView = lazy(() =>
  import('../../views/RuntimeTerminalView').then((module) => ({
    default: module.RuntimeTerminalView,
  })),
)
