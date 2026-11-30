type WorkspaceBuild = { mode: 'development' | 'production'; builtAt: string }

declare const __NGERTIIN_WORKSPACE_BUILD__: WorkspaceBuild | undefined

/** Actual renderer build metadata, injected only by the workspace Vite config. */
export const workspaceRendererBuild = typeof __NGERTIIN_WORKSPACE_BUILD__ === 'undefined'
  ? null
  : __NGERTIIN_WORKSPACE_BUILD__ ?? null
