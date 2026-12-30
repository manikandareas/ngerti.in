import type { TunnelCapability } from './tunnel-protocol.ts'
import type { TunnelClientDeps } from './tunnel-streams.ts'

export function tunnelStatus(deps: TunnelClientDeps) {
  const base = deps.status()
  const mode = deps.mode ?? base.mode ?? 'full_runtime'
  const harnessHost = mode === 'bridge' ? false : (base.harnessHost ?? true)
  const canControl = Boolean(deps.connectCua) && (deps.nativeCua?.() ?? true)
  const capabilities: TunnelCapability[] = [
    ...(base.capabilities ?? []),
    ...(canControl ? (['cua'] as const) : []),
    ...(deps.connectBrowser || deps.connectBrowserView || deps.connectProjectBrowser
      ? (['browser'] as const)
      : []),
    ...(deps.connectUpload || deps.connectDownload || deps.connectFile || deps.connectAttachments
      ? (['files'] as const)
      : []),
    ...(deps.connectExec || deps.connectTerminal ? (['exec'] as const) : []),
    ...(harnessHost ? (['harness'] as const) : []),
  ]
  const uniqueCapabilities = [...new Set(capabilities)]

  return {
    ...base,
    mode,
    harnessHost,
    capabilities: uniqueCapabilities,
    agentInstances: mode === 'bridge' ? false : Boolean(deps.instances),
    localMetrics: Boolean(deps.sampleMetrics),
    localExec: Boolean(deps.connectExec),
    ...(mode === 'full_runtime' && deps.connectExec && deps.projectProtocol
      ? { projectProtocol: deps.projectProtocol }
      : {}),
    localUpload: Boolean(deps.connectUpload),
    localDownload: Boolean(deps.connectDownload),
    localTerminal: Boolean(deps.connectTerminal),
    localCua: canControl,
    ...(deps.nativeCua && canControl ? { cuaProtocol: 'native-v1' as const } : {}),
    localBrowser: Boolean(deps.connectBrowser),
    ...(deps.connectBrowser && deps.connectDownload && deps.browserDownload
      ? { browserDownload: true as const }
      : {}),
    localBrowserView: Boolean(deps.connectBrowserView),
    localProjectBrowser: Boolean(deps.connectProjectBrowser),
    localAttachments: Boolean(deps.connectAttachments),
    fileImport: Boolean(deps.connectFile),
  }
}
