export function snapToMultiple(value: number, multiple = 32): number {
  if (!Number.isFinite(value) || value <= 0) return multiple
  return Math.max(multiple, Math.round(value / multiple) * multiple)
}
export function normalizeTargetSize(width: number, height: number): { width: number; height: number } {
  const floor = (value: number): number => {
    if (!Number.isFinite(value) || value <= 0) return 32
    return Math.max(32, Math.floor(value / 32) * 32)
  }
  return { width: floor(width), height: floor(height) }
}
export function needsNormalization(
  actual: { width: number; height: number } | null,
  target: { width: number; height: number }
): boolean {
  if (!actual) return true
  if (!Number.isFinite(actual.width) || !Number.isFinite(actual.height)) return true
  if (actual.width <= 0 || actual.height <= 0) return true
  return actual.width !== target.width || actual.height !== target.height
}
export function resolveBatchSize(input: {
  requestWidth: number
  requestHeight: number
}): { width: number; height: number } {
  return normalizeTargetSize(input.requestWidth, input.requestHeight)
}
export function coverFilter(target: { width: number; height: number }): string {
  return (
    `scale=${target.width}:${target.height}:force_original_aspect_ratio=increase:flags=lanczos,` +
    `crop=${target.width}:${target.height}`
  )
}
