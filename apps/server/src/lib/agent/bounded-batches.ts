/** Scan a collection without retaining every input document or opening every request at once. */
export async function mapInBatches<T, R>(
  inputs: Iterable<T> | AsyncIterable<T>,
  size: number,
  map: (batch: T[]) => Promise<readonly R[]>,
): Promise<R[]> {
  if (!Number.isInteger(size) || size < 1) throw new Error('Invalid batch size.')
  const results: R[] = []
  let batch: T[] = []

  for await (const item of inputs) {
    batch.push(item)
    if (batch.length === size) {
      results.push(...await map(batch))
      batch = []
    }
  }
  if (batch.length) results.push(...await map(batch))

  return results
}
