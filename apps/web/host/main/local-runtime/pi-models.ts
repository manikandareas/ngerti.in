import { readFile } from 'node:fs/promises'
import path from 'node:path'

// A key-bound Pi session has its own home. Only built-in chat models are
// available there, regardless of the credentials in the user's Pi home.
export async function piProxyModels(executable: string): Promise<string[] | undefined> {
  const dir = path.dirname(executable)

  // A global Windows npm install leaves pi.cmd next to node_modules.
  const roots =
    path.basename(executable).toLowerCase() === 'pi.cmd'
      ? ['node_modules/@earendil-works/pi-coding-agent', '.']
      : ['../..', '..']

  for (const root of roots) {
    const data = path.resolve(dir, root, 'node_modules/@earendil-works/pi-ai/dist/providers/data')

    try {
      const models = await Promise.all(
        ['openai', 'anthropic'].map(async (provider) => {
          const source = await readFile(path.join(data, provider + '.json'), 'utf8')
          const groups: Record<
            string,
            Record<string, { id: string; provider: string }>
          > = JSON.parse(source)

          return Object.values(groups).flatMap((entries) =>
            Object.entries(entries).flatMap(([key, model]) =>
              key.startsWith('chat:') && model.provider === provider && typeof model.id === 'string'
                ? [provider + '/' + model.id]
                : [],
            ),
          )
        }),
      )

      return [...new Set(models.flat())]
    } catch {
      // Other Pi distributions may not ship these files.
    }
  }
}
