import type { ActivityKind, Person, PullRequestComment, PullRequestDetail, PullRequestThread, RepoRef } from '@mjolnir/core/browser'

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
  dismissed?: boolean
}

export interface InboxPreview {
  detail: PullRequestDetail
  comments: PullRequestComment[]
  threads: PullRequestThread[]
}

export interface InboxState {
  items: InboxItem[]
  followed: RepoRef[]
  checkedAt: number | null
  checking: boolean
  sources: string[]
  failures: string[]
  outdated: string[]
}

export const repoKey = ({ host, owner, name }: RepoRef) => `${host}/${owner}/${name}`.toLowerCase()
