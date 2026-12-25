import { isPicture } from './picture'

test.each([
  [{ fileName: 'IMG_1.HEIC' }, true],
  [{ fileName: 'shot.png', mediaType: 'image/png' }, true],
  // The kind the server names counts more than the name.
  [{ fileName: 'shot.png', mediaType: 'application/pdf' }, false],
  [{ fileName: 'report.pdf' }, false],
  [{ fileName: 'huge.jpg', size: 50_000_000 }, false],
  [{}, false],
])('%p', (file, picture) => expect(isPicture(file)).toBe(picture))
