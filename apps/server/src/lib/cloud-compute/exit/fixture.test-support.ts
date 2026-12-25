import { ObjectId } from 'mongodb'

/** The few MongoDB operations these tests use. Anything else fails loudly. */
export type Row = Record<string, unknown>
export const rows: Record<string, Row[]> = {}

function values(row: unknown, path: string) {
  let found = [row]

  for (const key of path.split('.'))
    found = found.flatMap((value): unknown[] =>
      Array.isArray(value) && !/^\d+$/.test(key)
        ? value.map((entry: Row | null): unknown => entry?.[key])
        : [(value as Row | undefined)?.[key]],
    )

  return found
}
const plain = (value: unknown) => (value instanceof ObjectId ? value.toHexString() : value)
const scalar = (value: unknown) => (value instanceof Date ? value.getTime() : plain(value))
const has = (list: unknown[], value: unknown) => list.some((item) => plain(item) === plain(value))
const time = (value: unknown) => (value instanceof Date ? value.getTime() : Number.NaN)
const operators: Record<string, (actual: unknown, expected: unknown) => boolean> = {
  $in: (actual, expected) => has(expected as unknown[], actual),
  $nin: (actual, expected) => !has(expected as unknown[], actual),
  $ne: (actual, expected) => plain(actual) !== plain(expected),
  $gt: (actual, expected) => time(actual) > time(expected),
  $gte: (actual, expected) => time(actual) >= time(expected),
  $lte: (actual, expected) => time(actual) <= time(expected),
  $exists: (actual, expected) => (actual !== undefined) === expected,
  $elemMatch: (actual, expected) =>
    ((actual ?? []) as Row[]).some((item) => matches(item, expected as Row)),
}

function matches(row: Row, filter: Row): boolean {
  return Object.entries(filter).every(([key, expected]) => {
    if (key === '$or') return (expected as Row[]).some((entry) => matches(row, entry))
    const actual = values(row, key)

    if (expected && Object.getPrototypeOf(expected) === Object.prototype)
      return Object.entries(expected).every(([op, value]) => {
        const check = operators[op]

        if (!check) throw new Error(`Unsupported query ${op}`)

        return actual.some((item) => check(item, value))
      })

    return actual.some((item) => scalar(item) === scalar(expected))
  })
}

function update(row: Row | undefined, change: Row) {
  if (!row) return { matchedCount: 0, modifiedCount: 0 }
  Object.assign(row, change.$set)
  for (const [key, value] of Object.entries((change.$min ?? {}) as Row))
    if (row[key] === undefined || time(row[key]) > time(value)) row[key] = value

  return { matchedCount: 1, modifiedCount: 1 }
}

export function add(name: string, row: Row) {
  rows[name] ??= []
  rows[name].push(row)
}

export function clear(name: string, filter: Row = {}) {
  rows[name] = (rows[name] ?? []).filter((row) => !matches(row, filter))

  return Promise.resolve()
}

export function collection(name: string) {
  const find = (filter: Row) => (rows[name] ?? []).filter((row) => matches(row, filter))

  return {
    find: (filter: Row) => {
      const cursor = {
        sort: () => cursor,
        toArray: () => Promise.resolve(find(filter)),
        [Symbol.asyncIterator]: () => find(filter)[Symbol.iterator](),
      }

      return cursor
    },
    findOne: (filter: Row) => Promise.resolve(find(filter)[0] ?? null),
    findOneAndUpdate: (filter: Row, change: Row) => {
      const row = find(filter)[0]

      update(row, change)

      return Promise.resolve(row ?? null)
    },
    updateOne: (filter: Row, change: Row) => Promise.resolve(update(find(filter)[0], change)),
    updateMany: (filter: Row, change: Row) =>
      Promise.resolve(find(filter).map((row) => update(row, change))),
    deleteMany: (filter: Row) => clear(name, filter),
    insertOne: (row: Row) => {
      add(name, row)

      return Promise.resolve()
    },
  }
}
