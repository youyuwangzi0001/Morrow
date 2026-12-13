declare module 'diff' {
  export interface StructuredPatchHunk {
    oldStart: number
    oldLines: number
    newStart: number
    newLines: number
    lines: string[]
  }
  export interface DiffChange {
    value: string
    added?: boolean
    removed?: boolean
    count?: number
  }
  export function diffChars(
    oldStr: string,
    newStr: string,
    options?: { ignoreCase?: boolean; newlineIsToken?: boolean }
  ): DiffChange[]
  export interface ArrayDiffChange<T> {
    value: T[]
    added?: boolean
    removed?: boolean
    count?: number
  }
  export function diffArrays<T>(oldArr: T[], newArr: T[]): ArrayDiffChange<T>[]
  export interface ParsedDiff {
    oldFileName?: string
    newFileName?: string
    oldHeader?: string
    newHeader?: string
    hunks: StructuredPatchHunk[]
  }
  export function structuredPatch(
    oldFileName: string,
    newFileName: string,
    oldStr: string,
    newStr: string,
    oldHeader?: string,
    newHeader?: string,
    options?: { context?: number }
  ): ParsedDiff
  export function parsePatch(patch: string): ParsedDiff[]
  export function createTwoFilesPatch(
    oldFileName: string,
    newFileName: string,
    oldStr: string,
    newStr: string,
    oldHeader?: string,
    newHeader?: string,
    options?: { context?: number }
  ): string
}
