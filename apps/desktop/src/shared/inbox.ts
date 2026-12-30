import type { ActivityKind, Person, RepoRef } from '@mjolnir/core/browser'

export const REPO_MODES = ['mine', 'all', 'none'] as const

/** `mine`: what involves the user. `all`: also every new pull request. `none`: nothing. */
export type RepoMode = (typeof REPO_MODES)[number]

export type DefaultMode = Exclude<RepoMode, 'all'>

export interface RepoRule {
  repo: RepoRef
  mode: RepoMode
}

export interface InboxRules {
  fallback: DefaultMode
  repos: RepoRule[]
}

export interface InboxItem {
  id: string
  account: string
  kind: ActivityKind
  repo: RepoRef
  number: number
  title: string
  url: string
  actor: Person
  team?: string
  excerpt?: string
  count: number
  receivedAt: number
  read: boolean
  pending: boolean
}

export interface InboxState {
  items: InboxItem[]
  rules: InboxRules
  checkedAt: number | null
  checking: boolean
  sources: string[]
  failures: string[]
  outdated: string[]
}

export const repoKey = ({ host, owner, name }: RepoRef) => `${host}/${owner}/${name}`.toLowerCase()

export function modeFor(rules: InboxRules, repo: RepoRef): RepoMode {
  return rules.repos.find((rule) => repoKey(rule.repo) === repoKey(repo))?.mode ?? rules.fallback
}
