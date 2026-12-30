export interface RemoteRepo {
  provider: string
  host: string
  owner: string
  name: string
}

export interface Person {
  login: string
  avatarUrl: string | null
}

export type PullRequestState = 'open' | 'closed' | 'merged'

export type ReviewDecision = 'approved' | 'changes_requested' | 'review_required'

export type ChecksState = 'success' | 'failure' | 'pending'

export type PullRequestFilter = 'mine' | 'review' | 'all'

export type PullRequestStateFilter = 'open' | 'closed' | 'all'

export interface PullRequestQuery {
  filter: PullRequestFilter
  state: PullRequestStateFilter
}

export interface PullRequestSummary {
  number: number
  title: string
  author: Person
  state: PullRequestState
  draft: boolean
  headRef: string
  baseRef: string
  url: string
  createdAt: string
  updatedAt: string
}

export interface PullRequestReview {
  author: Person
  state: 'approved' | 'changes_requested' | 'commented' | 'dismissed' | 'pending'
  submittedAt: string | null
}

export interface PullRequestDetail extends PullRequestSummary {
  body: string
  headSha: string
  additions: number | null
  deletions: number | null
  changedFiles: number | null
  reviews: PullRequestReview[]
  reviewDecision: ReviewDecision | null
  checks: ChecksState | null
  mergeable?: boolean | null
  mergeMethods?: MergeMethod[]
}

export interface PullRequestComment {
  id: string
  author: Person
  body: string
  createdAt: string
  url: string
  canDelete?: boolean
}

export const PULL_REQUEST_FEATURES = ['review', 'merge', 'inlineComments', 'activity'] as const

export type PullRequestFeature = (typeof PULL_REQUEST_FEATURES)[number]

export interface PullRequestReviewInput {
  verdict: 'approve' | 'request_changes'
  body: string
}

export type DiffSide = 'left' | 'right'

export const THREAD_STATUSES = ['active', 'pending', 'fixed', 'wontFix', 'closed', 'byDesign'] as const

export type ThreadStatus = (typeof THREAD_STATUSES)[number]

export interface PullRequestThread {
  id: string
  path: string
  line: number
  side: DiffSide
  comments: PullRequestComment[]
  status?: ThreadStatus
}

export interface LineCommentInput {
  path: string
  line: number
  side: DiffSide
  commitSha: string
  body: string
}

export const MERGE_METHODS = ['merge', 'squash', 'rebase'] as const

export type MergeMethod = (typeof MERGE_METHODS)[number]

export interface PullRequestMergeInput {
  method: MergeMethod
  sha: string
  deleteBranch: boolean
}

export interface CreatePullRequestInput {
  head: string
  base: string
  title: string
  body: string
  draft: boolean
}

export type RepoRef = Omit<RemoteRepo, 'provider'>

export const ACTIVITY_KINDS = ['review_requested', 'approved', 'changes_requested', 'comment', 'opened'] as const

export type ActivityKind = (typeof ACTIVITY_KINDS)[number]

export interface PullActivity {
  /** Stable and unique within the pull request, so the same activity is only reported once. */
  id: string
  kind: ActivityKind
  repo: RepoRef
  number: number
  title: string
  url: string
  actor: Person
  at: string | null
  team?: string
  excerpt?: string
}

export interface ActivityQuery {
  /** Repos whose new pull requests are reported even when they do not involve the user. */
  follow: RepoRef[]
}

export interface AccountActivity {
  items: PullActivity[]
  /** False when something could not be read, so that what is missing is not taken as finished. */
  complete: boolean
}

export type CredentialSource = 'cli' | 'oauth' | 'token'

export interface ProviderCredential {
  host: string
  token: string
  source: CredentialSource
}

export interface ProviderIdentity {
  login: string
  name: string | null
  avatarUrl: string | null
}

export interface PullRequestService {
  list(credential: ProviderCredential, repo: RemoteRepo, query: PullRequestQuery): Promise<PullRequestSummary[]>
  get(credential: ProviderCredential, repo: RemoteRepo, number: number): Promise<PullRequestDetail>
  forBranch(credential: ProviderCredential, repo: RemoteRepo, branch: string): Promise<PullRequestSummary | null>
  comments(credential: ProviderCredential, repo: RemoteRepo, number: number): Promise<PullRequestComment[]>
  comment(credential: ProviderCredential, repo: RemoteRepo, number: number, body: string): Promise<PullRequestComment>
  create(credential: ProviderCredential, repo: RemoteRepo, input: CreatePullRequestInput): Promise<PullRequestSummary>
  review?(credential: ProviderCredential, repo: RemoteRepo, number: number, input: PullRequestReviewInput): Promise<void>
  merge?(credential: ProviderCredential, repo: RemoteRepo, number: number, input: PullRequestMergeInput): Promise<void>
  threads?(credential: ProviderCredential, repo: RemoteRepo, number: number): Promise<PullRequestThread[]>
  commentOnLine?(credential: ProviderCredential, repo: RemoteRepo, number: number, input: LineCommentInput): Promise<PullRequestThread>
  reply?(credential: ProviderCredential, repo: RemoteRepo, number: number, threadId: string, body: string): Promise<PullRequestComment>
  deleteComment?(credential: ProviderCredential, repo: RemoteRepo, number: number, commentId: string, threadId: string | null): Promise<void>
  setThreadStatus?(credential: ProviderCredential, repo: RemoteRepo, number: number, threadId: string, status: ThreadStatus): Promise<void>
  activity?(credential: ProviderCredential, query: ActivityQuery): Promise<AccountActivity>
  repos?(credential: ProviderCredential): Promise<RepoRef[]>
}

export interface ProviderImplementation {
  identify(credential: ProviderCredential): Promise<ProviderIdentity>
  pulls?: PullRequestService
}

export type ProviderMethod = 'identify' | `pulls.${keyof PullRequestService}`
