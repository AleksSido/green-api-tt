export function containsMarker(
  value: unknown,
  markers: string[],
  seen = new Set<unknown>(),
): boolean {
  if (value == null) {
    return false
  }

  if (typeof value === 'string') {
    return markers.some((marker) => value.includes(marker))
  }

  if (typeof value !== 'object' && typeof value !== 'function') {
    return false
  }

  if (typeof value === 'function' || seen.has(value)) {
    return false
  }

  seen.add(value)

  if (value instanceof Error) {
    return (
      containsMarker(value.message, markers, seen) ||
      containsMarker(value.stack, markers, seen) ||
      containsMarker(value.cause, markers, seen)
    )
  }

  if (Array.isArray(value)) {
    return value.some((item) => containsMarker(item, markers, seen))
  }

  return Object.values(value).some((item) => containsMarker(item, markers, seen))
}
