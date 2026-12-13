export interface OpenFileDetail {
  path: string
  absolutePath: string
}
export function dispatchOpenFile(detail: OpenFileDetail): void {
  window.dispatchEvent(new CustomEvent<OpenFileDetail>('morrow:open-file', { detail }))
}
export interface FileRenamedDetail {
  from: string
  to: string
  isDir: boolean
}
export interface FileDeletedDetail {
  path: string
  isDir: boolean
}
export function dispatchFileRenamed(detail: FileRenamedDetail): void {
  window.dispatchEvent(new CustomEvent<FileRenamedDetail>('morrow:file-renamed', { detail }))
}
export function dispatchFileDeleted(detail: FileDeletedDetail): void {
  window.dispatchEvent(new CustomEvent<FileDeletedDetail>('morrow:file-deleted', { detail }))
}
export function normalizeRelativePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/{2,}/g, '/').replace(/\/+$/, '')
}
export function joinWorkspacePath(workspace: string, relative: string): string {
  const base = workspace.replace(/[\\/]+$/, '')
  const rel = normalizeRelativePath(relative)
  const sep = base.includes('\\') ? '\\' : '/'
  return `${base}${sep}${rel.replace(/\//g, sep)}`
}
export function relativeToWorkspace(workspace: string | null | undefined, absolutePath: string): string | null {
  if (!workspace) return null
  const norm = (value: string): string => value.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  const base = norm(workspace)
  const target = norm(absolutePath)
  if (target === base) return ''
  if (!target.startsWith(`${base}/`)) return null
  const relative = absolutePath.replace(/\\/g, '/').slice(workspace.replace(/\\/g, '/').replace(/\/+$/, '').length + 1)
  return normalizeRelativePath(relative)
}
