export const maxZipBytes = 100 * 1024 * 1024

export async function downloadWorkspaceZip(
  response: Response,
  fileName: string,
  signal: AbortSignal,
) {
  if (!response.body || response.headers.get('Content-Type')?.split(';')[0] !== 'application/zip') {
    await response.body?.cancel()
    throw new Error('The server did not return a ZIP archive')
  }
  if (Number(response.headers.get('Content-Length')) > maxZipBytes) {
    await response.body.cancel()
    throw new Error('ZIP exceeds 100 MiB')
  }
  let bytes = 0
  const limited = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        signal.throwIfAborted()
        bytes += chunk.byteLength
        if (bytes > maxZipBytes) throw new Error('ZIP exceeds 100 MiB')
        controller.enqueue(chunk)
      },
    }),
  )
  const zip = await new Response(limited, {
    headers: { 'Content-Type': 'application/zip' },
  }).blob()

  signal.throwIfAborted()
  const url = URL.createObjectURL(zip)
  const link = document.createElement('a')

  link.href = url
  link.download = fileName
  document.body.append(link)
  try {
    link.click()
  } finally {
    link.remove()
    // Give WebKit time to start consuming the local download.
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
