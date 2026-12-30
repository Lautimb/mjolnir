import {
  HostError,
  type AccountActivity,
  type ActivityQuery,
  type CreatePullRequestInput,
  type DiffSide,
  type LineCommentInput,
  type Person,
  type ProviderCredential,
  type ProviderIdentity,
  type ProviderImplementation,
  type PullRequestComment,
  type PullRequestDetail,
  type PullRequestQuery,
  type MergeMethod,
  type PullRequestMergeInput,
  type PullRequestReview,
  type PullRequestReviewInput,
  type PullRequestState,
  type PullRequestSummary,
  type PullRequestThread,
  type PullActivity,
  type RemoteRepo,
  type RepoRef,
  type ReviewDecision,
  type ThreadStatus,
} from '@mjolnir/plugin-sdk'
import { API_VERSION, createCall, segment, type Request } from './api'

const PROFILE_URL = 'https://app.vssps.visualstudio.com/_apis/profile/profiles/me'
const ORGS_URL = 'https://app.vssps.visualstudio.com/_apis/accounts'
const PAGE_SIZE = 100
const ORG_PAGE_SIZE = 1000
const PARALLEL_THREADS = 5
const MAX_EXCERPT = 200
const MAX_TEAMS = 200

interface IdentityRef {
  id?: string
  descriptor?: string
  displayName?: string
  uniqueName?: string
}

interface Reviewer extends IdentityRef {
  isContainer?: boolean
  vote: number
  isRequired?: boolean
}

export interface GitPullRequest {
  pullRequestId: number
  title: string
  description?: string
  status: 'active' | 'abandoned' | 'completed' | 'notSet'
  isDraft?: boolean
  createdBy: IdentityRef
  creationDate: string
  closedDate?: string
  sourceRefName: string
  targetRefName: string
  lastMergeSourceCommit?: { commitId: string }
  mergeStatus?: 'notSet' | 'queued' | 'conflicts' | 'succeeded' | 'rejectedByPolicy' | 'failure'
  reviewers?: Reviewer[]
}

interface OrgRepository {
  name: string
  project: { name: string }
  isDisabled?: boolean
}

interface OrgPullRequest extends GitPullRequest {
  repository: OrgRepository
}

interface Comment {
  id: number
  author: IdentityRef
  content?: string
  publishedDate: string
  commentType: string
  isDeleted?: boolean
}

interface FilePosition {
  line: number
  offset: number
}

export interface Thread {
  id: number
  comments: Comment[]
  isDeleted?: boolean
  status?: string
  threadContext?: { filePath: string; rightFileStart?: FilePosition; leftFileStart?: FilePosition } | null
}

export interface AzureRepo {
  org: string
  project: string
  name: string
}

export function azureRepo(repo: RemoteRepo): AzureRepo {
  const [org, project] = repo.owner.split('/')
  if (!org || !project) throw new HostError('invalidRequest', `not an Azure DevOps repo: ${repo.owner}/${repo.name}`)
  return { org, project, name: repo.name }
}

export function repoUrl({ org, project, name }: AzureRepo): string {
  return `https://dev.azure.com/${segment(org)}/${segment(project)}/_git/${segment(name)}`
}

function apiUrl({ org, project, name }: AzureRepo, path: string, query: Record<string, string> = {}): string {
  const params = new URLSearchParams({ ...query, 'api-version': API_VERSION })
  return `https://dev.azure.com/${segment(org)}/${segment(project)}/_apis/git/repositories/${segment(name)}/${path}?${params}`
}

const branch = (ref: string) => ref.replace(/^refs\/heads\//, '')

const person = (identity: IdentityRef): Person => ({ login: identity.uniqueName || identity.displayName || 'unknown', avatarUrl: null })

const STATES: Record<GitPullRequest['status'], PullRequestState> = { active: 'open', completed: 'merged', abandoned: 'closed', notSet: 'open' }

export function toSummary(repo: AzureRepo, pull: GitPullRequest): PullRequestSummary {
  return {
    number: pull.pullRequestId,
    title: pull.title,
    author: person(pull.createdBy),
    state: STATES[pull.status] ?? 'open',
    draft: !!pull.isDraft,
    headRef: branch(pull.sourceRefName),
    baseRef: branch(pull.targetRefName),
    url: `${repoUrl(repo)}/pullrequest/${pull.pullRequestId}`,
    createdAt: pull.creationDate,
    updatedAt: pull.closedDate ?? pull.creationDate,
  }
}

function reviewState(vote: number): PullRequestReview['state'] {
  if (vote > 0) return 'approved'
  if (vote < 0) return 'changes_requested'
  return 'pending'
}

export function reviewDecision(reviewers: Reviewer[]): ReviewDecision | null {
  if (!reviewers.length) return null
  if (reviewers.some((reviewer) => reviewer.vote < 0)) return 'changes_requested'
  const required = reviewers.filter((reviewer) => reviewer.isRequired)
  if (required.some((reviewer) => reviewer.vote <= 0)) return 'review_required'
  return reviewers.some((reviewer) => reviewer.vote > 0) ? 'approved' : 'review_required'
}

export function toDetail(repo: AzureRepo, pull: GitPullRequest): PullRequestDetail {
  const reviewers = pull.reviewers ?? []
  return {
    ...toSummary(repo, pull),
    body: pull.description ?? '',
    headSha: pull.lastMergeSourceCommit?.commitId ?? '',
    additions: null,
    deletions: null,
    changedFiles: null,
    reviews: reviewers.map((reviewer) => ({ author: person(reviewer), state: reviewState(reviewer.vote), submittedAt: null })),
    reviewDecision: reviewDecision(reviewers),
    checks: null,
    mergeable: mergeable(pull.mergeStatus),
  }
}

const THREAD_STATUS: Record<ThreadStatus, number> = { active: 1, fixed: 2, wontFix: 3, closed: 4, byDesign: 5, pending: 6 }

const isThreadStatus = (status: string | undefined): status is ThreadStatus => status !== undefined && Object.hasOwn(THREAD_STATUS, status)

const asText = (comment: Comment): Comment => ({ ...comment, commentType: 'text' })

const own = (comment: PullRequestComment): PullRequestComment => ({ ...comment, canDelete: true })

function positiveId(value: string | undefined, kind: string): number {
  const id = Number(value)
  if (!Number.isSafeInteger(id) || id <= 0) throw new HostError('invalidRequest', `invalid ${kind} id: ${value}`)
  return id
}

const orgRepo = (org: string, { name, project }: OrgRepository): AzureRepo => ({ org, project: project.name, name })

const repoRef = (repo: AzureRepo): RepoRef => ({ host: 'dev.azure.com', owner: `${repo.org}/${repo.project}`, name: repo.name })

const refKey = ({ owner, name }: RepoRef) => `${owner}/${name}`.toLowerCase()

export interface Viewer {
  id: string
  teams: ReadonlySet<string>
}

export function pullActivity(org: string, pull: OrgPullRequest, viewer: Viewer, followed: ReadonlySet<string>): PullActivity[] {
  const azure = orgRepo(org, pull.repository)
  const base = { repo: repoRef(azure), number: pull.pullRequestId, title: pull.title, url: `${repoUrl(azure)}/pullrequest/${pull.pullRequestId}` }
  const reviewers = pull.reviewers ?? []

  if (pull.createdBy.id === viewer.id) {
    return reviewers
      .filter((reviewer) => !reviewer.isContainer && reviewer.id !== viewer.id && reviewer.vote !== 0)
      .map((reviewer) => {
        const kind = reviewer.vote > 0 ? 'approved' : 'changes_requested'
        return { ...base, id: `${kind}:${reviewer.id}`, kind, actor: person(reviewer), at: null }
      })
  }

  const voted = reviewers.some((reviewer) => reviewer.id === viewer.id && reviewer.vote !== 0)
  const waiting = pull.isDraft || voted ? [] : reviewers.filter(({ id, vote }) => vote === 0 && id && (id === viewer.id || viewer.teams.has(id)))
  const author = { actor: person(pull.createdBy), at: pull.creationDate }
  if (waiting.length) {
    const teams = waiting.some((reviewer) => reviewer.id === viewer.id) ? [] : waiting.flatMap(({ displayName }) => displayName?.split('\\').pop() || [])
    const team = teams.join(', ').slice(0, MAX_TEAMS)
    return [{ ...base, ...author, id: 'review', kind: 'review_requested', ...(team && { team }) }]
  }
  return followed.has(refKey(base.repo)) ? [{ ...base, ...author, id: 'opened', kind: 'opened' }] : []
}

export function commentActivity(org: string, pull: OrgPullRequest, threads: Thread[], viewer: string): PullActivity[] {
  const azure = orgRepo(org, pull.repository)
  const base = { repo: repoRef(azure), number: pull.pullRequestId, title: pull.title, url: `${repoUrl(azure)}/pullrequest/${pull.pullRequestId}` }
  return threads
    .filter((thread) => !thread.isDeleted)
    .flatMap((thread) =>
      thread.comments
        .filter(({ commentType, isDeleted, content, author }) => commentType === 'text' && !isDeleted && content && author.id !== viewer && !author.descriptor?.startsWith('svc.'))
        .map((comment) => ({
          ...base,
          id: `comment:${thread.id}/${comment.id}`,
          kind: 'comment' as const,
          actor: person(comment.author),
          at: comment.publishedDate,
          excerpt: comment.content!.slice(0, MAX_EXCERPT),
        })),
    )
}

function threadComments(repo: AzureRepo, number: number, thread: Thread, viewer?: string | null): PullRequestComment[] {
  return thread.comments
    .filter((comment) => comment.commentType === 'text' && !comment.isDeleted && comment.content)
    .map((comment) => ({
      id: `${thread.id}/${comment.id}`,
      author: person(comment.author),
      body: comment.content!,
      createdAt: comment.publishedDate,
      url: `${repoUrl(repo)}/pullrequest/${number}?discussionId=${thread.id}`,
      canDelete: !!viewer && comment.author.id === viewer,
    }))
}

export function toComments(repo: AzureRepo, number: number, threads: Thread[], viewer?: string | null): PullRequestComment[] {
  return threads
    .filter((thread) => !thread.isDeleted && !thread.threadContext?.filePath)
    .flatMap((thread) => threadComments(repo, number, thread, viewer))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export function toThreads(repo: AzureRepo, number: number, threads: Thread[], viewer?: string | null): PullRequestThread[] {
  return threads.flatMap((thread) => {
    const context = thread.threadContext
    const start = context?.rightFileStart ?? context?.leftFileStart
    if (thread.isDeleted || !context?.filePath || !start) return []
    const comments = threadComments(repo, number, thread, viewer)
    if (!comments.length) return []
    const side: DiffSide = context.rightFileStart ? 'right' : 'left'
    return [{ id: String(thread.id), path: context.filePath.replace(/^\//, ''), line: start.line, side, comments, ...(isThreadStatus(thread.status) && { status: thread.status }) }]
  })
}

const MERGE_STRATEGIES: Record<MergeMethod, string> = { merge: 'noFastForward', squash: 'squash', rebase: 'rebase' }

function mergeable(status: GitPullRequest['mergeStatus']): boolean | null {
  if (status === 'succeeded') return true
  if (status === 'conflicts' || status === 'failure' || status === 'rejectedByPolicy') return false
  return null
}

const VOTES: Record<PullRequestReviewInput['verdict'], number> = { approve: 10, request_changes: -5 }

const STATUS_FILTER: Record<PullRequestQuery['state'], string> = { open: 'active', closed: 'all', all: 'all' }

export function createAzureProvider(request: Request): ProviderImplementation {
  const users = new Map<string, Promise<string>>()

  const call = createCall(request)

  const me = (credential: ProviderCredential, repo: Pick<AzureRepo, 'org'>) => {
    const key = `${repo.org}|${credential.token}`
    let id = users.get(key)
    if (!id) {
      id = call<{ authenticatedUser: { id: string } }>(credential, 'GET', `https://dev.azure.com/${segment(repo.org)}/_apis/connectionData`).then(
        (data) => data.authenticatedUser.id,
      )
      id.catch(() => users.delete(key))
      users.set(key, id)
    }
    return id
  }

  const viewer = (credential: ProviderCredential, repo: AzureRepo) => me(credential, repo).catch(() => null)

  const loadThreads = async (credential: ProviderCredential, repo: AzureRepo, number: number) => {
    const url = apiUrl(repo, `pullRequests/${number}/threads`)
    const [data, viewerId] = await Promise.all([call<{ value: Thread[] }>(credential, 'GET', url), viewer(credential, repo)])
    return [data.value, viewerId] as const
  }

  const organizations = async (credential: ProviderCredential) => {
    const profile = await call<{ id: string }>(credential, 'GET', `${PROFILE_URL}?api-version=${API_VERSION}`)
    const orgs = await call<{ value: { accountName: string }[] }>(credential, 'GET', `${ORGS_URL}?memberId=${segment(profile.id)}&api-version=${API_VERSION}`)
    return orgs.value.map((org) => org.accountName)
  }

  const fromEveryOrg = async <T>(credential: ProviderCredential, load: (org: string) => Promise<T>) => {
    const results = await Promise.allSettled((await organizations(credential)).map(load))
    const loaded = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))
    const failed = results.find((result) => result.status === 'rejected')
    if (failed && !loaded.length) throw failed.reason
    return { loaded, complete: !failed }
  }

  const orgActivity = async (credential: ProviderCredential, org: string, followed: ReadonlySet<string>): Promise<AccountActivity> => {
    const api = `https://dev.azure.com/${segment(org)}/_apis`
    const [viewerId, teams, active] = await Promise.all([
      me(credential, { org }),
      call<{ value: { id: string }[] }>(credential, 'GET', `${api}/teams?$mine=true&$top=500&api-version=${API_VERSION}-preview.3`),
      call<{ value: OrgPullRequest[] }>(credential, 'GET', `${api}/git/pullrequests?searchCriteria.status=active&$top=${ORG_PAGE_SIZE}&api-version=${API_VERSION}`),
    ])
    const viewer: Viewer = { id: viewerId, teams: new Set(teams.value.map((team) => team.id)) }
    const items = active.value.flatMap((pull) => pullActivity(org, pull, viewer, followed))
    let complete = active.value.length < ORG_PAGE_SIZE

    const own = active.value.filter((pull) => pull.createdBy.id === viewerId)
    for (let start = 0; start < own.length; start += PARALLEL_THREADS) {
      const batch = own.slice(start, start + PARALLEL_THREADS).map(async (pull) => {
        const url = apiUrl(orgRepo(org, pull.repository), `pullRequests/${pull.pullRequestId}/threads`)
        return commentActivity(org, pull, (await call<{ value: Thread[] }>(credential, 'GET', url)).value, viewerId)
      })
      for (const result of await Promise.allSettled(batch)) {
        if (result.status === 'fulfilled') items.push(...result.value)
        else complete = false
      }
    }
    return { items, complete }
  }

  const postThread = (credential: ProviderCredential, repo: AzureRepo, number: number, body: string) =>
    call<Thread>(credential, 'POST', apiUrl(repo, `pullRequests/${number}/threads`), {
      comments: [{ parentCommentId: 0, content: body, commentType: 1 }],
      status: 1,
    })

  const pulls = async (credential: ProviderCredential, repo: AzureRepo, criteria: Record<string, string>) => {
    const query = Object.fromEntries(Object.entries(criteria).map(([key, value]) => [`searchCriteria.${key}`, value]))
    const data = await call<{ value: GitPullRequest[] }>(credential, 'GET', apiUrl(repo, 'pullrequests', { ...query, $top: String(PAGE_SIZE) }))
    return data.value
  }

  return {
    async identify(credential): Promise<ProviderIdentity> {
      const profile = await call<{ displayName?: string; emailAddress?: string; publicAlias?: string }>(credential, 'GET', `${PROFILE_URL}?api-version=${API_VERSION}`)
      const login = profile.emailAddress || profile.displayName || profile.publicAlias
      if (!login) throw new HostError('requestFailed', 'Azure DevOps did not return a profile')
      return { login, name: profile.displayName ?? null, avatarUrl: null }
    },
    pulls: {
      async list(credential, remote, query) {
        const repo = azureRepo(remote)
        const criteria: Record<string, string> = { status: STATUS_FILTER[query.state] }
        if (query.filter === 'mine') criteria.creatorId = await me(credential, repo)
        if (query.filter === 'review') criteria.reviewerId = await me(credential, repo)
        const found = await pulls(credential, repo, criteria)
        return found.filter((pull) => query.state !== 'closed' || pull.status !== 'active').map((pull) => toSummary(repo, pull))
      },
      async get(credential, remote, number) {
        const repo = azureRepo(remote)
        return toDetail(repo, await call<GitPullRequest>(credential, 'GET', apiUrl(repo, `pullrequests/${number}`)))
      },
      async forBranch(credential, remote, name) {
        const repo = azureRepo(remote)
        const [pull] = await pulls(credential, repo, { status: 'active', sourceRefName: `refs/heads/${name}` })
        return pull ? toSummary(repo, pull) : null
      },
      async comments(credential, remote, number) {
        const repo = azureRepo(remote)
        return toComments(repo, number, ...(await loadThreads(credential, repo, number)))
      },
      async comment(credential, remote, number, body) {
        const repo = azureRepo(remote)
        const thread = await postThread(credential, repo, number, body)
        const [comment] = toComments(repo, number, [{ ...thread, comments: thread.comments.map(asText) }])
        if (!comment) throw new HostError('requestFailed', 'Azure DevOps did not return the comment')
        return own(comment)
      },
      async create(credential, remote, input: CreatePullRequestInput) {
        const repo = azureRepo(remote)
        const pull = await call<GitPullRequest>(credential, 'POST', apiUrl(repo, 'pullrequests'), {
          sourceRefName: `refs/heads/${input.head}`,
          targetRefName: `refs/heads/${input.base}`,
          title: input.title,
          description: input.body,
          isDraft: input.draft,
        })
        return toSummary(repo, pull)
      },
      async review(credential, remote, number, { verdict, body }: PullRequestReviewInput) {
        const repo = azureRepo(remote)
        const reviewer = await me(credential, repo)
        await call(credential, 'PUT', apiUrl(repo, `pullRequests/${number}/reviewers/${segment(reviewer)}`), { vote: VOTES[verdict] })
        if (body.trim()) await postThread(credential, repo, number, body)
      },
      async threads(credential, remote, number) {
        const repo = azureRepo(remote)
        return toThreads(repo, number, ...(await loadThreads(credential, repo, number)))
      },
      async commentOnLine(credential, remote, number, { path, line, side, body }: LineCommentInput) {
        const repo = azureRepo(remote)
        const start = { line, offset: 1 }
        const range = side === 'right' ? { rightFileStart: start, rightFileEnd: start } : { leftFileStart: start, leftFileEnd: start }
        const thread = await call<Thread>(credential, 'POST', apiUrl(repo, `pullRequests/${number}/threads`), {
          comments: [{ parentCommentId: 0, content: body, commentType: 1 }],
          status: 1,
          threadContext: { filePath: `/${path}`, ...range },
        })
        const comments = threadComments(repo, number, { ...thread, comments: thread.comments.map(asText) })
        return { id: String(thread.id), path, line, side, comments: comments.map(own), status: 'active' }
      },
      async reply(credential, remote, number, threadId, body) {
        const repo = azureRepo(remote)
        const id = positiveId(threadId, 'thread')
        const created = await call<Comment>(credential, 'POST', apiUrl(repo, `pullRequests/${number}/threads/${id}/comments`), {
          parentCommentId: 1,
          content: body,
          commentType: 1,
        })
        const [reply] = threadComments(repo, number, { id, comments: [asText(created)] })
        if (!reply) throw new HostError('requestFailed', 'Azure DevOps did not return the reply')
        return own(reply)
      },
      async deleteComment(credential, remote, number, commentId) {
        const [thread, comment] = commentId.split('/')
        const path = `pullRequests/${number}/threads/${positiveId(thread, 'thread')}/comments/${positiveId(comment, 'comment')}`
        await call(credential, 'DELETE', apiUrl(azureRepo(remote), path))
      },
      async setThreadStatus(credential, remote, number, threadId, status) {
        const path = `pullRequests/${number}/threads/${positiveId(threadId, 'thread')}`
        await call(credential, 'PATCH', apiUrl(azureRepo(remote), path), { status: THREAD_STATUS[status] })
      },
      async activity(credential, { follow }: ActivityQuery) {
        const followed = new Set(follow.map(refKey))
        const { loaded, complete } = await fromEveryOrg(credential, (org) => orgActivity(credential, org, followed))
        return { items: loaded.flatMap((result) => result.items), complete: complete && loaded.every((result) => result.complete) }
      },
      async repos(credential) {
        const { loaded } = await fromEveryOrg(credential, async (org) => {
          const found = await call<{ value: OrgRepository[] }>(credential, 'GET', `https://dev.azure.com/${segment(org)}/_apis/git/repositories?api-version=${API_VERSION}`)
          return found.value.filter((repo) => !repo.isDisabled).map((repo) => repoRef(orgRepo(org, repo)))
        })
        return loaded.flat()
      },
      async merge(credential, remote, number, { method, sha, deleteBranch }: PullRequestMergeInput) {
        const repo = azureRepo(remote)
        await call(credential, 'PATCH', apiUrl(repo, `pullrequests/${number}`), {
          status: 'completed',
          lastMergeSourceCommit: { commitId: sha },
          completionOptions: { mergeStrategy: MERGE_STRATEGIES[method], deleteSourceBranch: deleteBranch },
        })
      },
    },
  }
}
