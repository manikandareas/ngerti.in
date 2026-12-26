import assert from 'node:assert/strict'
import { test } from 'node:test'

import { strToU8, zipSync } from 'fflate'

import { downloadWorkspaceZip } from './workspace-download.ts'

const archive = new Uint8Array(zipSync({ 'export.json': strToU8('{"version":1}') }))
const headers = { 'Content-Type': 'application/zip' }

test('a complete Cloud archive reaches the browser once with its requested file name', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const downloads: string[] = []
  const link = {
    download: '',
    click() {
      downloads.push(this.download)
    },
    remove() {},
  }

  Object.defineProperty(globalThis, 'document', {
    value: { createElement: () => link, body: { append() {} } },
    configurable: true,
  })
  try {
    const response = new Response(archive, { headers })

    await downloadWorkspaceZip(response, 'export.zip', new AbortController().signal, {
      verifyExport: true,
    })
    assert.deepEqual(downloads, ['export.zip'])
  } finally {
    if (original) Object.defineProperty(globalThis, 'document', original)
    else Reflect.deleteProperty(globalThis, 'document')
  }
})

test('an interrupted Cloud export never reaches the browser download link', async () => {
  const end = new Uint8Array(22)

  end.set([0x50, 0x4b, 0x05, 0x06])
  const signal = new AbortController().signal

  for (const response of [
    new Response(end.slice(0, 4), { headers }),
    new Response(new Uint8Array(22), { headers }),
    new Response(new Uint8Array([1, ...end]), { headers }),
    new Response(archive.slice(0, -1), { headers }),
    new Response(archive, { headers, status: 206 }),
    new Response(archive, { headers: { ...headers, 'Content-Length': String(archive.length + 1) } }),
  ]) {
    await assert.rejects(
      downloadWorkspaceZip(response, 'export.zip', signal, { verifyExport: true }),
      /export was interrupted/,
    )
  }
})
