export interface Limits {
  /** Template re-executions per render ({eval}, stored tags). */
  maxIterations: number
  maxOutputLength: number
  maxDepth: number
  regexPatternLength: number
  maxRegexInputLength: number
  maxFetchRequests: number
  /** Regex evaluations ({if} ?, {replaceregex}) per render. */
  maxRegexOperations: number
  /**
   * Work units per render: one per tag call, plus one per character of every
   * rendered argument. Bounds the time a render takes, which the size limits
   * alone do not.
   */
  maxWork: number
}

export interface RenderResult {
  output: string
  attachment?: { data: Uint8Array; type: string }
}

export type RenderMode = 'strict' | 'ignore'

export interface DiscordUser {
  id: string
  tag: string
  mention: string
  /** Full avatar URL returned verbatim by {avatar} when set. */
  avatarUrl?: string
  avatarBase?: string
  avatarFormat?: string
}

export interface DiscordContext {
  user?: DiscordUser
  channelId?: string
  serverId?: string
  server?: string
}

export interface TagStore {
  getTagContents: (tagName: string) => string | undefined
}

/**
 * Decides whether a user-supplied regular expression is safe to run. The
 * regex tags refuse to run without one, because a crafted pattern can pin a
 * CPU (ReDoS). `@thesharks/tagscript/recheck` provides an implementation.
 */
export interface RegexSafety {
  /** Resolve true only when the pattern is positively known to be safe. */
  isSafe(pattern: string, flags: string): Promise<boolean>
}

export interface RenderContext {
  mode: RenderMode
  options: RenderOptions
  registry?: TagRegistry
  variables?: Map<string, string>
  args?: string[]
  discord?: DiscordContext
  tagStore?: TagStore
  sandbox?: import('./sandbox/types.js').Sandbox
  regexSafety?: RegexSafety
  fetchRequests: number
  /** Expansions so far (bounded by maxIterations). */
  expansions: number
  /** Regex evals so far (bounded by maxRegexOperations). */
  regexOperations: number
  /** Work units spent so far (bounded by maxWork). */
  work: number
  /** Handler-produced attachment returned on RenderResult. */
  attachment?: { data: Uint8Array; type: string }
}

export type TagHandler = (
  ctx: RenderContext,
  args: string[],
  limits: Limits,
) => Promise<string> | string

export type LazyTagHandler = (
  ctx: RenderContext,
  args: Segment[],
  limits: Limits,
  depth?: number,
) => Promise<string> | string

export interface TagRegistry {
  get: (name: string) => TagHandler | undefined
  isLazy?: (name: string) => boolean
  getLazy?: (name: string) => LazyTagHandler | undefined
}

export interface RenderOptions extends Partial<Limits> {
  mode?: RenderMode
  registry?: TagRegistry
  variables?: Record<string, string> | Map<string, string>
  args?: string[]
  discord?: DiscordContext
  tagStore?: TagStore
  enableJs?: boolean
  enableFetch?: boolean
  fetchOptions?: RequestInit
  /**
   * Allowed fetch hostnames (exact, case-insensitive). When omitted, all public hosts are allowed except private IP literals and localhost, with every redirect revalidated.
   */
  fetchAllowedHosts?: string[]
  sandbox?: import('./sandbox/types.js').Sandbox
  /** Safety checker required by regex tags. See `@thesharks/tagscript/recheck`. */
  regexSafety?: RegexSafety
}

export interface Span {
  start: number
  end: number
}

export type TextNode = { type: 'text'; value: string; span: Span }
export type TagNode = { type: 'tag'; name: string; args: Segment[]; span: Span }
export type Node = TextNode | TagNode

export type Segment = { nodes: Node[] }
export type Ast = Segment
