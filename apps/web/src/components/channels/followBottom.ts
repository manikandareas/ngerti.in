/**
 * Release follow on even a small upward gesture. Use the wider threshold only
 * when returning to the bottom. Growth below a stationary reader changes the
 * distance but should not change whether they were following.
 */
export function stillStuck(
  stuck: boolean,
  distance: number,
  top: number,
  lastTop: number,
  threshold: number,
  layoutChanged = false,
): boolean {
  return (
    distance <= 1 ||
    (stuck && (top >= lastTop || layoutChanged)) ||
    (top > lastTop && distance <= threshold)
  )
}
