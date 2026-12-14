import { ok } from './sampleApi.ts'
import type { FixtureMethods } from './sampleApi.ts'

const RUNTIME_FILES: Record<string, string> = {
  'README.md': '# Studio North website\n\nThe marketing site. Run `pnpm dev` to start it.\n',
  'release-report.md':
    '# Release 4.2 readiness\n\n- Responsive navigation verified\n- Design tokens updated\n- Accessibility review in progress\n\n**Mobile review is pending.**\n',
  'readiness.csv':
    'check,status\nnavigation,done\ntokens,done\naccessibility,running\nmobile,pending\n',
  'index.ts': "export { Nav } from './nav'\nexport * as tokens from './tokens.json'\n",
  'nav.tsx': 'export function Nav() {\n  return <nav aria-label="Main">Studio North</nav>\n}\n',
  'tokens.json': '{\n  "radius": 12,\n  "space": [4, 8, 12, 16]\n}\n',
  'Header.tsx': 'export function Header() {\n  return <header>Release 4.2</header>\n}\n',
}

/** A sample workspace file by name, as the runtime reads it: base64 data. */
function runtimeFile(path: string) {
  const name = path.split('/').at(-1) ?? ''
  const text = RUNTIME_FILES[name] ?? ''

  return { name, data: btoa(text), size: text.length }
}
export const workspaceMethods: FixtureMethods = {
  takeWindowPage: async () => null,
  openSessionDesktop: async () => ({ display: 1 }),
  atlasListRuntimeFiles: async (_t, _r, _s, path) => ({
    entries: path.endsWith('/src')
      ? [
          { name: 'components', kind: 'directory' },
          { name: 'index.ts', kind: 'file' },
          { name: 'nav.tsx', kind: 'file' },
          { name: 'tokens.json', kind: 'file' },
        ]
      : path.endsWith('/components')
        ? [{ name: 'Header.tsx', kind: 'file' }]
        : [
            { name: 'src', kind: 'directory' },
            { name: 'README.md', kind: 'file' },
            { name: 'release-report.md', kind: 'file' },
            { name: 'readiness.csv', kind: 'file' },
          ],
    truncated: false,
  }),
  atlasReadRuntimeFile: async (_t, _r, _s, path) => runtimeFile(path),
  atlasTransferRuntimeFile: async (_t, _r, _s, path) => {
    const { name, size } = runtimeFile(path)

    return { groupId: 'demo-files', fileId: path, fileName: name, size, url: '' }
  },
  atlasReadLinkedFile: async (_t, _r, _s, path) => ({ ...runtimeFile(path), origin: 'runtime' }),
  agentFollowChanges: () => undefined,
  setSessionShortcutsActive: () => {},
  setComposerShortcutsActive: () => {},
  reportWindowSurface: () => {},
  suspendAppShortcuts: () => {},
  notifyZoom: () => {},
  appGetVersion: async () => 'Gallery',
  appOpenExternal: ok,
  appSetNativeTheme: ok,
  appSetLocale: ok,
  getZoomFactor: () => 1,
  onAgentChanges: () => () => {},
  onAppShortcut: () => () => {},
}
