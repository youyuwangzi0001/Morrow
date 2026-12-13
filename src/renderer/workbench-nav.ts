export type WorkbenchPanel =
  | 'skills'
  | 'memory'
  | 'projects'
  | 'schedules'
  | 'connectors'
  | 'search'
  | 'browser'
  | 'terminal'
  | 'git'
export const WORKBENCH_EVENT = 'morrow:workbench'
export const CLOSE_BROWSER_EVENT = 'morrow:close-browser'
export interface WorkbenchOpenOptions {
  workspace?: string
  view?: 'home' | 'settings'
}
export function openWorkbench(panel?: WorkbenchPanel, options: WorkbenchOpenOptions = {}): void {
  window.dispatchEvent(
    new CustomEvent(WORKBENCH_EVENT, {
      detail: {
        ...(panel ? { panel } : {}),
        ...(options.workspace ? { workspace: options.workspace } : {}),
        ...(options.view ? { view: options.view } : {})
      }
    })
  )
}
export function parseWorkbenchPanel(value: unknown): WorkbenchPanel | null {
  return value === 'skills' ||
    value === 'memory' ||
    value === 'projects' ||
    value === 'schedules' ||
    value === 'connectors' ||
    value === 'search' ||
    value === 'browser' ||
    value === 'terminal' ||
    value === 'git'
    ? value
    : null
}
