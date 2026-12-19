export const catalog = [
  { id: 'claude-code', models: ['Claude Sonnet', 'Claude Opus'], status: 'Ready' },
  { id: 'codex', models: ['GPT-5.4', 'GPT-5.3 Codex'], status: 'Sign in' },
  { id: 'opencode', models: ['Gemini Pro', 'Claude Sonnet'], status: 'Install' },
  { id: 'pi', models: ['Gemini Flash'], status: 'Update' },
] as const

export type Status = (typeof catalog)[number]['status'] | 'Installing' | 'Signing in' | 'Updating'
export const actions = {
  Install: 'Installing',
  'Sign in': 'Signing in',
  Update: 'Updating',
} as const
