import type {
  CreatePullRequestInput,
  AccountActivity,
  ActivityQuery,
  CredentialSource,
  RepoRef,
  PullRequestComment,
  PullRequestDetail,
  LineCommentInput,
  PullRequestMergeInput,
  PullRequestQuery,
  PullRequestReviewInput,
  PullRequestSummary,
  PullRequestThread,
  ThreadStatus,
} from '@mjolnir/plugin-sdk/providers'
import type { ParsedRemote, RemoteRepo } from './remote'

export type {
  AccountActivity,
  ActivityKind,
  ActivityQuery,
  PullActivity,
  RepoRef,
  ChecksState,
  CreatePullRequestInput,
  DiffSide,
  LineCommentInput,
  MergeMethod,
  Person,
  PullRequestComment,
  PullRequestDetail,
  PullRequestFeature,
  PullRequestFilter,
  PullRequestMergeInput,
  PullRequestQuery,
  PullRequestReview,
  PullRequestReviewInput,
  PullRequestState,
  PullRequestStateFilter,
  PullRequestSummary,
  PullRequestThread,
  ReviewDecision,
  ThreadStatus,
} from '@mjolnir/plugin-sdk/providers'

export type AccountSource = CredentialSource

export interface Account {
  provider: string
  host: string
  login: string
  name: string | null
  avatarUrl: string | null
  source: AccountSource
}

export interface PullRequestProvider {
  list(repo: RemoteRepo, query: PullRequestQuery): Promise<PullRequestSummary[]>
  get(repo: RemoteRepo, number: number): Promise<PullRequestDetail>
  forBranch(repo: RemoteRepo, branch: string): Promise<PullRequestSummary | null>
  comments(repo: RemoteRepo, number: number): Promise<PullRequestComment[]>
  comment(repo: RemoteRepo, number: number, body: string): Promise<PullRequestComment>
  create(repo: RemoteRepo, input: CreatePullRequestInput): Promise<PullRequestSummary>
  review?(repo: RemoteRepo, number: number, input: PullRequestReviewInput): Promise<void>
  merge?(repo: RemoteRepo, number: number, input: PullRequestMergeInput): Promise<void>
  threads?(repo: RemoteRepo, number: number): Promise<PullRequestThread[]>
  commentOnLine?(repo: RemoteRepo, number: number, input: LineCommentInput): Promise<PullRequestThread>
  reply?(repo: RemoteRepo, number: number, threadId: string, body: string): Promise<PullRequestComment>
  deleteComment?(repo: RemoteRepo, number: number, commentId: string, threadId: string | null): Promise<void>
  setThreadStatus?(repo: RemoteRepo, number: number, threadId: string, status: ThreadStatus): Promise<void>
  activity?(query: ActivityQuery): Promise<AccountActivity>
  repos?(): Promise<RepoRef[]>
  headRefspec(number: number): string
}

export interface ProviderDefinition {
  id: string
  displayName: string
  matchRemote(remote: ParsedRemote): RemoteRepo | null
}
