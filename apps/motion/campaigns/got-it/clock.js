// The cut is written on its own clock. This table says when each of those moments plays in the finished film,
// so a scene can breathe without moving its cues. One bar of the score is three seconds, and every scene lands on one. [seconds in the film, seconds on the cut's clock]
export const filmLength = 34.5
const pace = [
  [0, 0],
  // Bao and the name
  [2.5, 1.3],
  [3, 1.78],
  // Just ask
  [3.95, 2.3],
  [4.7, 2.8],
  [4.95, 3],
  [5.6, 3.11],
  [6, 3.45],
  // Got it
  [6.6, 3.79],
  [7.65, 4.22],
  [8.4, 4.26],
  [8.9, 4.6],
  [9, 4.66],
  // Hand it off
  [10.1, 5.36],
  [10.85, 5.92],
  [11.35, 6.24],
  [11.85, 6.29],
  [12, 6.36],
  // They browse
  [12.9, 6.84],
  [13.2, 7.02],
  [13.55, 7.13],
  [13.95, 7.4],
  [14.35, 7.46],
  [14.7, 7.7],
  [15, 7.88],
  // They code
  [16.1, 8.6],
  [16.65, 9.06],
  [17.65, 9.155],
  [18, 9.36],
  // Work goes on
  [19.15, 9.84],
  [19.4, 10.02],
  [20.65, 10.68],
  [21, 10.86],
  // You decide
  [21.75, 11.3],
  [22.3, 11.65],
  [22.75, 11.96],
  [23.15, 11.98],
  [23.5, 12.2],
  [24.1, 12.55],
  [24.75, 13],
  // Bao again. After this the two clocks run side by side
  [25.85, 14.1],
  [28.5, 15],
]
// Monotone cubic (Fritsch–Carlson): the pace changes smoothly and time never runs backwards.
const spans = pace.slice(1).map(([x, y], i) => [x - pace[i][0], (y - pace[i][1]) / (x - pace[i][0])]),
  slopes = pace.map((_, i) => {
    if (!i || i === spans.length) return spans[i ? i - 1 : 0][1]
    const [[h0, d0], [h1, d1]] = [spans[i - 1], spans[i]]
    return (3 * (h0 + h1)) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1)
  })
// Film seconds → the cut's clock
export function cutTime(x) {
  const i = Math.max(0, pace.findLastIndex(([at]) => at <= x)),
    [x0, y0] = pace[i]
  if (i === spans.length) return y0 + x - x0
  const [h, d] = spans[i],
    s = x - x0,
    [a, b] = [slopes[i], slopes[i + 1]]
  return y0 + s * (a + s * ((3 * d - 2 * a - b) / h + (s * (a + b - 2 * d)) / h ** 2))
}
// The cut's clock → film seconds
export function filmTime(y) {
  let [a, b] = [0, filmLength]
  for (let i = 0; i < 40; i++) cutTime((a + b) / 2) < y ? (a = (a + b) / 2) : (b = (a + b) / 2)
  return (a + b) / 2
}
