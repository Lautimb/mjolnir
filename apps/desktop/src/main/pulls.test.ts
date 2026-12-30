import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PullRequestProvider } from '@mjolnir/core'
import { appErrorCode } from '../shared/errors'
import type { Accounts } from './accounts'
import type { ProviderRegistry } from './providers'
import { Pulls } from './pulls'
import { Store } from './store'
import { Workspace } from './workspace'

const run = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
const commit = (cwd: string, message: string) => {
  run(cwd, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', message)
  return run(cwd, 'rev-parse', 'HEAD')
}

describe.skipIf(process.platform === 'win32')('Pulls.openReview', () => {
  let root: string
  let author: string
  let pulls: Pulls
  let workspace: Workspace
  let repoId: string
  let headSha: string

  beforeEach(async () => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'mjolnir-review-')))
    vi.stubEnv('HOME', root)
    const origin = path.join(root, 'origin.git')
    author = path.join(root, 'author')
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin])
    execFileSync('git', ['clone', '-q', origin, author], { stdio: 'ignore' })
    commit(author, 'init')
    run(author, 'push', '-q', 'origin', 'main')
    execFileSync('git', ['clone', '-q', origin, path.join(root, 'repo')])
    run(author, 'switch', '-q', '-c', 'feat/x')
    headSha = commit(author, 'change')
    run(author, 'push', '-q', 'origin', 'feat/x', 'feat/x:refs/pull/7/head')

    const provider = {
      get: async () => ({ headRef: 'feat/x', baseRef: 'main', headSha }),
      headRefspec: (number: number) => `refs/pull/${number}/head`,
    } as unknown as PullRequestProvider
    const accounts = { use: (_provider: string, _host: string, action: (pulls: PullRequestProvider) => unknown) => action(provider) } as unknown as Accounts
    workspace = new Workspace(new Store(path.join(root, 'workspace.json')))
    pulls = new Pulls(workspace, accounts, {} as ProviderRegistry)
    repoId = (await workspace.addRepo({ kind: 'posix' }, path.join(root, 'repo'))).id
    vi.spyOn(pulls as unknown as { detectRemote(): Promise<unknown> }, 'detectRemote').mockResolvedValue({ provider: 'test', host: 'example.com', owner: 'o', name: 'r' })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    rmSync(root, { recursive: true, force: true })
  })

  it('opens the head in its own worktree, compared against the target branch, and reuses it for later pushes', async () => {
    const opened = await pulls.openReview(repoId, 7)
    expect(opened).toMatchObject({ branch: 'review/pr-7', head: headSha, main: false })
    expect((await workspace.history(repoId, opened.path, 'branch', 10)).commits).toHaveLength(1)
    expect((await workspace.compare(repoId, opened.path, 'branch')).base).toBe('origin/main')

    run(author, 'reset', '-q', '--hard', 'main')
    headSha = commit(author, 'rewritten')
    run(author, 'push', '-q', '--force', 'origin', 'feat/x', 'feat/x:refs/pull/7/head')
    expect(await pulls.openReview(repoId, 7)).toMatchObject({ path: opened.path, head: headSha })
  })

  it('diffs the pull against the latest target branch', async () => {
    writeFileSync(path.join(author, 'new.txt'), 'x\n')
    run(author, 'add', '.')
    commit(author, 'add file')
    run(author, 'push', '-q', 'origin', 'feat/x:refs/pull/7/head')
    const diff = await pulls.diff(repoId, 7, 'main')
    expect(diff.files.map((file) => file.path)).toEqual(['new.txt'])
  })

  it('falls back to the source branch when the provider ref is missing, as Azure does on conflicts', async () => {
    run(author, 'push', '-q', 'origin', ':refs/pull/7/head')
    expect(await pulls.openReview(repoId, 7)).toMatchObject({ head: headSha })
  })

  it('never reviews a branch that only shares the name, as a fork can have', async () => {
    headSha = 'f'.repeat(40)
    expect(appErrorCode(await pulls.openReview(repoId, 7).catch((error: unknown) => error))).toBe('reviewUnavailable')
    expect(await workspace.worktrees(repoId)).toHaveLength(1)
  })

  it('keeps local changes instead of updating over them', async () => {
    const { path: worktree } = await pulls.openReview(repoId, 7)
    writeFileSync(path.join(worktree, 'notes.md'), 'wip\n')
    headSha = commit(author, 'more')
    run(author, 'push', '-q', 'origin', 'feat/x', 'feat/x:refs/pull/7/head')
    expect(appErrorCode(await pulls.openReview(repoId, 7).catch((error: unknown) => error))).toBe('reviewDiverged')
  })
})
