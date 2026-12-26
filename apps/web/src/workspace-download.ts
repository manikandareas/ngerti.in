export const maxZipBytes = 100 * 1024 * 1024

// Cloud exports have no ZIP comment. A revoked stream can end without a
// Content-Length, so check the directory boundary before handing it to the browser.
async function verifyExportEnd(zip: Blob, response: Response) {
  const end = new DataView(await zip.slice(-22).arrayBuffer())
  const length = response.headers.get('Content-Length')

  if (
    response.status !== 200 ||
    (length !== null && !response.headers.has('Content-Encoding') && Number(length) !== zip.size) ||
    end.byteLength !== 22 ||
    end.getUint32(0, true) !== 0x06054b50 ||
    end.getUint16(20, true) !== 0 ||
    end.getUint32(12, true) + end.getUint32(16, true) !== zip.size - 22
  )
    throw new Error('The export was interrupted')
}

export async function downloadWorkspaceZip(
  response: Response,
  fileName: string,
  signal: AbortSignal,
  options?: { verifyExport: boolean },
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

  if (options?.verifyExport) await verifyExportEnd(zip, response)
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
