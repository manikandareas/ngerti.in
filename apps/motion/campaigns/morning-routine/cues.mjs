// Start in seconds, source, gain in dB, playback speed and optional cut length.
// The air sample peaks ~0.4s after its start. Land that peak on each wipe.
const logo = (at) => [
  [at, 'ready', -10, 0.841, 0.32],
  [at + 0.31, 'ready', -8, 1.26],
]
export const full = [
  [0.31, 'pop', -14, 1.4],
  [1.49, 'swoop', -4],
  [2.29, 'type', 8],
  [4.26, 'tap', 6, 1, 0.1],
  [4.3, 'swoop', -6, 1.15],
  [4.81, 'pop', -12, 0.89],
  [5.04, 'pop', -12, 1.06],
  [5.27, 'pop', -12, 1.33],
  [6.48, 'swoop', -3, 0.91],
  [7.61, 'dawnRise', -5],
  [8.32, 'pop', -15, 1.4],
  [9.31, 'swoop', -4, 1.07],
  [10.5, 'count', -4],
  [11.51, 'count', -3, 1.33, 0.35],
  [11.89, 'pop', -14, 1.19],
  [12.48, 'swoop', -5, 1.18],
  [13.42, 'type', 6, 1.13, 0.79],
  [14.91, 'swoop', -5, 1.16],
  [16.48, 'pop', -14, 1.28],
  ...logo(17.706),
]
export const short = [
  [0.31, 'pop', -14, 1.4],
  [1.43, 'swoop', -4],
  [2.02, 'dawnRise', -2],
  [3.26, 'swoop', -5],
  [4.76, 'pop', -14, 1.28],
  ...logo(6.04),
]
