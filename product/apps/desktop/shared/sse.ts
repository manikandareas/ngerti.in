export function parseSseEvent(raw: string): unknown {
  const dataLines: string[] = []

  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
  }
  if (dataLines.length === 0) return null
  const data = dataLines.join('\n')

  if (data === '[DONE]') return null

  return JSON.parse(data)
}
