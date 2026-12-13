interface MotionDocument {
  documentElement: { dataset: Record<string, string | undefined> }
}
interface MotionWindow {
  matchMedia?: (query: string) => { matches: boolean }
}
export function preferredScrollBehavior(): 'auto' | 'smooth' {
  const scope = globalThis as { document?: MotionDocument; window?: MotionWindow }
  const doc = scope.document
  if (!doc) return 'auto'
  if (doc.documentElement.dataset.reduceMotion === 'true') return 'auto'
  const win = scope.window
  if (win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return 'auto'
  return 'smooth'
}
