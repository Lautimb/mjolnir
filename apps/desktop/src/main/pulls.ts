import {
  parseRemoteUrl,
  type CreatePullRequestInput,
  type FileChange,
  type PullRequestQuery,
  type LineCommentInput,
  type PullRequestMergeInput,
  type PullRequestReviewInput,
  type PullRequestProvider,
  type RemoteRepo,
  type ThreadStatus,
  type Worktree,
} from '@mjolnir/core'
import type { DiffFile, PullRequestContext, PullRequestDiff } from '../shared/api'
import { AppError } from '../shared/errors'
import type { Accounts } from './accounts'
import { diffBetweenRefs } from './diff-content'
import type { ProviderRegistry } from './providers'
import type { Workspace } from './workspace'

const pullRef = (number: number) => `refs/mjolnir/pulls/${number}`
const baseRef = (number: number) => `refs/mjolnir/pulls/${number}-base`

export class Pulls {
  constructor(
    private readonly workspace: Workspace,
    private readonly accounts: Accounts,
    private readonly providers: ProviderRegistry,
  ) {}

  async context(repoId: string): Promise<PullRequestContext> {
    const { repo, git } = this.workspace.open(repoId)
    const [remote, defaultBase] = await Promise.all([this.detectRemote(repoId), git.defaultBase(repo.path)])
    const provider = remote && this.accounts.providers().find((info) => info.id === remote.provider)
    return {
      remote,
      provider: provider ?? null,
      account: remote && this.accounts.find(remote.provider, remote.host),
      defaultBranch: defaultBase?.replace(/^[^/]+\//, '') ?? null,
    }
  }

  list(repoId: string, query: PullRequestQuery) {
    return this.call(repoId, (pulls, remote) => pulls.list(remote, query))
  }

  get(repoId: string, number: number) {
    return this.call(repoId, (pulls, remote) => pulls.get(remote, number))
  }

  forBranch(repoId: string, branch: string) {
    return this.call(repoId, (pulls, remote) => pulls.forBranch(remote, branch))
  }

  comments(repoId: string, number: number) {
    return this.call(repoId, (pulls, remote) => pulls.comments(remote, number))
  }

  comment(repoId: string, number: number, body: string) {
    return this.call(repoId, (pulls, remote) => pulls.comment(remote, number, body))
  }

  threads(repoId: string, number: number) {
    return this.call(repoId, (pulls, remote) => {
      if (!pulls.threads) throw new AppError('unsupportedFeature', {})
      return pulls.threads(remote, number)
    })
  }

  commentOnLine(repoId: string, number: number, input: LineCommentInput) {
    return this.call(repoId, (pulls, remote) => {
      if (!pulls.commentOnLine) throw new AppError('unsupportedFeature', {})
      return pulls.commentOnLine(remote, number, input)
    })
  }

  reply(repoId: string, number: number, threadId: string, body: string) {
    return this.call(repoId, (pulls, remote) => {
      if (!pulls.reply) throw new AppError('unsupportedFeature', {})
      return pulls.reply(remote, number, threadId, body)
    })
  }

  deleteComment(repoId: string, number: number, commentId: string, threadId: string | null) {
    return this.call(repoId, (pulls, remote) => {
      if (!pulls.deleteComment) throw new AppError('unsupportedFeature', {})
      return pulls.deleteComment(remote, number, commentId, threadId)
    })
  }

  setThreadStatus(repoId: string, number: number, threadId: string, status: ThreadStatus) {
    return this.call(repoId, (pulls, remote) => {
      if (!pulls.setThreadStatus) throw new AppError('unsupportedFeature', {})
      return pulls.setThreadStatus(remote, number, threadId, status)
    })
  }

  merge(repoId: string, number: number, input: PullRequestMergeInput) {
    return this.call(repoId, (pulls, remote) => {
      if (!pulls.merge) throw new AppError('unsupportedFeature', {})
      return pulls.merge(remote, number, input)
    })
  }

  review(repoId: string, number: number, input: PullRequestReviewInput) {
    return this.call(repoId, (pulls, remote) => {
      if (!pulls.review) throw new AppError('unsupportedFeature', {})
      return pulls.review(remote, number, input)
    })
  }

  async create(repoId: string, worktreePath: string, input: CreatePullRequestInput) {
    const { git } = this.workspace.open(repoId)
    const worktree = await this.workspace.worktree(repoId, worktreePath)
    const state = await git.publishState(worktree.path)
    if (!state.upstream || state.ahead > 0) await git.push(worktree.path, input.head)
    return this.call(repoId, (pulls, remote) => pulls.create(remote, input))
  }

  async diff(repoId: string, number: number, base: string): Promise<PullRequestDiff> {
    const { repo, git, diff } = this.workspace.open(repoId)
    const refspec = await this.call(repoId, async (pulls) => pulls.headRefspec(number))
    await git.fetchRefs(repo.path, [
      { source: refspec, target: pullRef(number) },
      { source: `refs/heads/${base}`, target: baseRef(number) },
    ])
    const from = (await git.mergeBase(repo.path, baseRef(number), pullRef(number))) ?? baseRef(number)
    return { from, to: pullRef(number), files: await diff.files(repo.path, from, pullRef(number)) }
  }

  async openReview(repoId: string, number: number): Promise<Worktree> {
    const { repo, git } = this.workspace.open(repoId)
    const detail = await this.get(repoId, number)
    const refspec = await this.call(repoId, async (pulls) => pulls.headRefspec(number))
    const base = `origin/${detail.baseRef}`
    await git.fetchRef(repo.path, `refs/heads/${detail.baseRef}`, `refs/remotes/${base}`)

    const branch = `refs/heads/${detail.headRef}`
    let failure: unknown = null
    for (const source of detail.headSha ? [refspec, branch] : [branch]) {
      try {
        await git.fetchRef(repo.path, source, pullRef(number))
      } catch (error) {
        failure = error
        continue
      }
      const head = await git.commit(repo.path, detail.headSha || pullRef(number))
      if (head) return this.workspace.openReview(repoId, number, head, base)
    }
    throw failure ?? new AppError('reviewUnavailable', { number: String(number) })
  }

  async diffFile(repoId: string, from: string, to: string, change: FileChange): Promise<DiffFile> {
    const { repo, diff } = this.workspace.open(repoId)
    return diffBetweenRefs(diff, repo.path, from, to, change)
  }

  private async call<T>(repoId: string, action: (pulls: PullRequestProvider, remote: RemoteRepo) => Promise<T>) {
    const remote = await this.detectRemote(repoId)
    if (!remote) throw new AppError('unsupportedRemote', {})
    return this.accounts.use(remote.provider, remote.host, (pulls) => action(pulls, remote))
  }

  private async detectRemote(repoId: string): Promise<RemoteRepo | null> {
    const { repo, git } = this.workspace.open(repoId)
    const parsed = parseRemoteUrl((await git.remoteUrl(repo.path)) ?? '')
    return parsed && this.providers.match(parsed)
  }
}
