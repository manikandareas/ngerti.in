import { hasAsciiControl } from './path-characters'

// A wire root is either a POSIX path or a slash-separated, local drive
// path. Repository entries are always relative and use / on both hosts.
export const windowsRoot = (value: string) => /^[A-Za-z]:[\\/]/.test(value)
export const projectRootPath = (value: string) =>
  windowsRoot(value) ? value[0]!.toUpperCase() + value.slice(1).replaceAll('\\', '/') : value

export function windowsComponent(value: string) {
  const stem = value.split('.')[0]!.trimEnd()

  return (
    !!value &&
    !hasAsciiControl(value) &&
    !/[\\/:*?"<>|]/.test(value) &&
    !/[. ]$/.test(value) &&
    !/^(?:CON|CONIN\$|CONOUT\$|AUX|PRN|NUL|CLOCK\$|(?:COM|LPT)[0-9¹²³])$/i.test(stem)
  )
}

export function validProjectRoot(value: string | undefined): value is string {
  if (!value || hasAsciiControl(value)) return false
  if (value.startsWith('/')) return !value.startsWith('//')

  return (
    windowsRoot(value) &&
    (value.length === 3 || value.slice(3).split(/[\\/]/).every(windowsComponent))
  )
}

export const checkoutIdentity = (path: string) =>
  windowsRoot(path) ? projectRootPath(path).toLowerCase() : path

export function projectParent(value: string) {
  const parent = value.slice(0, value.lastIndexOf('/'))
  return windowsRoot(value) && parent.length === 2 ? parent + '/' : parent || '/'
}
