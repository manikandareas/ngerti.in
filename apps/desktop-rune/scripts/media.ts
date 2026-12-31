import { join } from 'node:path'

// ASCII keeps the PDF byte offsets and stream lengths exact.
function pages() {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 2 /Kids [4 0 R 6 0 R] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  for (const [index, title] of ['Project brief', 'Review notes'].entries()) {
    const text =
      'BT /F 34 Tf 48 330 Td (' +
      title +
      ') Tj /F 16 Tf 0 -52 Td (Orbit Lab     /     ' +
      (index + 1) +
      ' of 2) Tj ET\n'
    objects.push(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 432] /Resources << /Font << /F 3 0 R >> >> /Contents ' +
        (objects.length + 2) +
        ' 0 R >>',
      '<< /Length ' + text.length + ' >>\nstream\n' + text + 'endstream',
    )
  }
  let pdf = '%PDF-1.4\n'
  const offsets = ['0000000000 65535 f ']
  for (const [i, obj] of objects.entries()) {
    offsets.push(String(pdf.length).padStart(10, '0') + ' 00000 n ')
    pdf += i + 1 + ' 0 obj\n' + obj + '\nendobj\n'
  }
  const at = pdf.length
  return (
    pdf +
    'xref\n0 ' +
    offsets.length +
    '\n' +
    offsets.join('\n') +
    '\ntrailer\n<< /Size ' +
    offsets.length +
    ' /Root 1 0 R >>\nstartxref\n' +
    at +
    '\n%%EOF\n'
  )
}

export async function media(root: string) {
  await Bun.write(join(root, 'review.pdf'), pages())
  const ffmpeg = Bun.which('ffmpeg')
  if (!ffmpeg) {
    console.warn('Install FFmpeg to exercise the audio and video samples.')
    return
  }
  const job = Bun.spawn(
    [
      ffmpeg,
      '-nostdin',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=640x360:rate=24:duration=8',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=523:duration=4',
      '-map',
      '0:v',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      'motion.mp4',
      '-map',
      '1:a',
      '-af',
      'volume=0.12,afade=t=in:d=0.1,afade=t=out:st=3.8:d=0.2',
      'tone.wav',
    ],
    { cwd: root, stdin: 'ignore', stdout: 'ignore', stderr: 'inherit' },
  )
  if (await job.exited) throw Error('Could not prepare the playback samples.')
}
