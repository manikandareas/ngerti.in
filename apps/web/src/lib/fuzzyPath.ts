// fzf-style subsequence scoring: characters may be skipped, but matches at
// segment starts, word boundaries, inside the file name and in runs score higher.
export type PathMatch = { path: string; score: number; positions: number[] }

function boundary(path: string, j: number) {
  const prev = path[j - 1]
  const cur = path[j]

  if (j === 0 || prev === '/') return 10
  if (prev === '-' || prev === '_' || prev === '.' || prev === ' ') return 8
  if (prev >= 'a' && prev <= 'z' && cur >= 'A' && cur <= 'Z') return 7

  return 0
}

export function fuzzyPath(query: string, path: string): PathMatch | null {
  const q = query.replace(/\s+/g, '').toLowerCase()

  // Without a query, shallow files come first.
  if (!q) return { path, score: -path.split('/').length * 100 - path.length, positions: [] }
  const lower = path.toLowerCase()
  const n = path.length
  const m = q.length
  let k = 0

  for (let j = 0; j < n && k < m; j++) if (lower[j] === q[k]) k++
  if (k < m) return null
  const name = path.lastIndexOf('/') + 1
  const score = new Float64Array(m * n).fill(-Infinity)
  const from = new Int32Array(m * n).fill(-1)

  for (let i = 0; i < m; i++) {
    // Best earlier match with at least one skipped character, already charged for the gap.
    let carry = -Infinity
    let carryAt = -1

    for (let j = i; j < n; j++) {
      if (i > 0 && j >= 2) {
        const gapStart = score[(i - 1) * n + j - 2] - 3

        carry -= 1
        if (gapStart > carry) {
          carry = gapStart
          carryAt = j - 2
        }
      }
      if (lower[j] !== q[i]) continue
      const own = 16 + boundary(path, j) + (j >= name ? 4 : 0)

      // Like fzf, a word start counts double on the first character.
      if (i === 0) {
        score[j] = own + boundary(path, j)
        continue
      }
      const run = j > 0 ? score[(i - 1) * n + j - 1] + 6 : -Infinity

      if (run >= carry) {
        score[i * n + j] = own + run
        from[i * n + j] = j - 1
      } else {
        score[i * n + j] = own + carry
        from[i * n + j] = carryAt
      }
    }
  }
  let end = -1

  for (let j = 0; j < n; j++)
    if (end < 0 || score[(m - 1) * n + j] > score[(m - 1) * n + end]) end = j
  const positions = new Array<number>(m)

  for (let i = m - 1, j = end; i >= 0; j = from[i * n + j], i--) positions[i] = j

  const inName = positions[0] >= name ? 20 : 0

  return { path, score: score[(m - 1) * n + end] + inName - n / 50, positions }
}

export function rankPaths(query: string, paths: readonly string[], limit: number) {
  const matches: PathMatch[] = []

  for (const path of paths) {
    const match = fuzzyPath(query, path)

    if (match) matches.push(match)
  }

  matches.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))

  return matches.slice(0, limit)
}
