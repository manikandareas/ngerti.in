export const formats = {
  send: [1920, 1080, 38],
  proof: [1920, 1080, 5],
  wide: [1920, 1080, 20],
  vertical: [1080, 1920, 20],
  feed: [1080, 1350, 20],
  teaser: [1080, 1920, 8],
}
export const format = process.argv[2] || 'wide'
if (!Object.hasOwn(formats, format)) throw Error('Choose ' + Object.keys(formats).join(', '))
export const [width, height, seconds] = formats[format]
export const dir = 'build/' + format
