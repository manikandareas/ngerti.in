import { expect, test } from 'bun:test'

import { S3StorageProvider } from './s3-provider'

import { config } from '@/config'

test('upload signature binds Content-Length to the declared size', async () => {
  const original = config.fileTransfer.s3

  config.fileTransfer.s3 = {
    bucket: 'test-transfers',
    region: 'us-east-1',
    accessKeyId: 'test',
    secretAccessKey: 'test-secret',
    endpoint: undefined,
    publicEndpoint: undefined,
  }
  try {
    const provider = S3StorageProvider.fromConfig()
    const first = new URL((await provider.presignUpload('object', null, 60, 100)).url)
    const second = new URL((await provider.presignUpload('object', null, 60, 101)).url)

    expect(first.searchParams.get('X-Amz-SignedHeaders')?.split(';')).toContain('content-length')
    expect(first.searchParams.get('X-Amz-Signature')).not.toBe(
      second.searchParams.get('X-Amz-Signature'),
    )
  } finally {
    config.fileTransfer.s3 = original
  }
})

test('presigned URLs use the public endpoint when one is set', async () => {
  const original = config.fileTransfer.s3

  config.fileTransfer.s3 = {
    bucket: 'test-transfers',
    region: 'us-east-1',
    accessKeyId: 'test',
    secretAccessKey: 'test-secret',
    endpoint: 'http://rustfs:9000',
    publicEndpoint: 'http://storage.example.test:9000',
  }
  try {
    const provider = S3StorageProvider.fromConfig()
    const upload = new URL((await provider.presignUpload('object', null, 60, 100)).url)
    const download = new URL(
      (
        await provider.presignDownload(
          { bucket: 'test-transfers', region: 'us-east-1', key: 'object' },
          'file.pdf',
          60,
        )
      ).url,
    )

    for (const url of [upload, download]) {
      expect(url.origin).toBe('http://storage.example.test:9000')
      expect(url.pathname).toBe('/test-transfers/object')
    }
  } finally {
    config.fileTransfer.s3 = original
  }
})

test('same-origin relay reads ranges over the internal object endpoint', async () => {
  let receivedPath: string | undefined
  let receivedRange: string | null = null
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch(request) {
      receivedPath = new URL(request.url).pathname
      receivedRange = request.headers.get('range')

      return new Response(Uint8Array.of(24, 25), {
        status: 206,
        headers: { 'content-range': 'bytes 3-4/20', 'content-length': '2' },
      })
    },
  })
  const original = config.fileTransfer.s3

  config.fileTransfer.s3 = {
    bucket: 'test-transfers',
    region: 'us-east-1',
    accessKeyId: 'test',
    secretAccessKey: 'test-secret',
    endpoint: server.url.origin,
    publicEndpoint: 'http://storage.example.test:9000',
  }
  try {
    const provider = S3StorageProvider.fromConfig()
    const object = await provider.openDownload(
      { bucket: 'test-transfers', region: 'us-east-1', key: 'team/group/file' },
      'bytes=3-4',
      AbortSignal.timeout(5_000),
    )

    expect(object.size).toBe(2)
    expect(object.contentRange).toBe('bytes 3-4/20')
    expect([...new Uint8Array(await new Response(object.body).arrayBuffer())]).toEqual([24, 25])
    expect(receivedPath).toBe('/test-transfers/team/group/file')
    expect(receivedRange as string | null).toBe('bytes=3-4')
  } finally {
    config.fileTransfer.s3 = original
    await server.stop(true)
  }
})
