import { describe, expect, it } from 'vitest'
import { checksState, createGitHubClient, github, ProviderRequestError, reviewDecision, toThreads } from './github'
import { parseRemoteUrl } from './remote'
import type { PullRequestReview } from './types'

const repo = { provider: 'github', host: 'github.com', owner: 'Lautimb', name: 'mjolnir' }

const pull = (overrides: Record<string, unknown> = {}) => ({
  number: 7,
  title: 'feat: diff',
  body: 'Body',
  user: { login: 'lauti', avatar_url: 'https://avatars/lauti' },
  state: 'open',
  draft: false,
  merged_at: null,
  html_url: 'https://github.com/Lautimb/mjolnir/pull/7',
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-02T00:00:00Z',
  head: { ref: 'feat/diff', sha: 'abc123', repo: { full_name: 'Lautimb/mjolnir' } },
  base: { ref: 'main', repo: { full_name: 'Lautimb/mjolnir' } },
  requested_reviewers: [],
  ...overrides,
})

function fakeFetch(routes: Record<string, unknown>) {
  const calls: { url: string; init: RequestInit }[] = []
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    const path = url.replace('https://api.github.com', '')
    const key = Object.keys(routes).find((route) => path.startsWith(route))
    if (!key) return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 })
    return new Response(JSON.stringify(routes[key]), { status: 200 })
  }) as typeof globalThis.fetch
  return { fetch, calls }
}

describe('github.matchRemote', () => {
  it('recognizes github.com owner/name remotes and ignores everything else', () => {
    expect(github.matchRemote(parseRemoteUrl('git@github.com:Lautimb/mjolnir.git')!)).toEqual(repo)
    expect(github.matchRemote(parseRemoteUrl('https://gitlab.com/group/sub/project')!)).toBeNull()
  })
})

describe('createGitHubClient', () => {
  it('authenticates every request with the token and the versioned API headers', async () => {
    const { fetch, calls } = fakeFetch({ '/repos/Lautimb/mjolnir/pulls?': [pull()] })
    await createGitHubClient({ token: 'secret', fetch }).list(repo, { filter: 'all', state: 'open' })
    expect(calls[0]!.init.headers).toMatchObject({
      Authorization: 'Bearer secret',
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    })
  })

  it('filters open pull requests by author or by requested reviewer using the viewer login', async () => {
    const { fetch } = fakeFetch({
      '/user': { login: 'lauti' },
      '/repos/Lautimb/mjolnir/pulls?': [
        pull({ number: 1 }),
        pull({ number: 2, user: { login: 'ana' }, requested_reviewers: [{ login: 'lauti' }] }),
        pull({ number: 3, user: { login: 'juan' } }),
      ],
    })
    const client = createGitHubClient({ token: 't', fetch })
    expect((await client.list(repo, { filter: 'mine', state: 'open' })).map((pr) => pr.number)).toEqual([1])
    expect((await client.list(repo, { filter: 'review', state: 'open' })).map((pr) => pr.number)).toEqual([2])
    expect((await client.list(repo, { filter: 'all', state: 'open' })).map((pr) => pr.number)).toEqual([1, 2, 3])
  })

  it('asks GitHub for the requested state, since merged pull requests are only listed as closed', async () => {
    const { fetch, calls } = fakeFetch({ '/repos/Lautimb/mjolnir/pulls?': [] })
    await createGitHubClient({ token: 't', fetch }).list(repo, { filter: 'all', state: 'closed' })
    expect(calls[0]!.url).toContain('state=closed')
  })

  it('reports merged pull requests as merged even though GitHub keeps their state as closed', async () => {
    const { fetch } = fakeFetch({ '/repos/Lautimb/mjolnir/pulls?': [pull({ state: 'closed', merged_at: '2026-11-03T00:00:00Z' })] })
    expect((await createGitHubClient({ token: 't', fetch }).list(repo, { filter: 'all', state: 'open' }))[0]!.state).toBe('merged')
  })

  it('builds the detail from the pull, its reviews and the checks of its head commit', async () => {
    const { fetch } = fakeFetch({
      '/repos/Lautimb/mjolnir/pulls/7/reviews': [{ user: { login: 'ana' }, state: 'APPROVED', submitted_at: '2026-11-02T10:00:00Z' }],
      '/repos/Lautimb/mjolnir/pulls/7': pull({ additions: 10, deletions: 2, changed_files: 3 }),
      '/repos/Lautimb/mjolnir/commits/abc123/check-runs': { check_runs: [{ status: 'completed', conclusion: 'success' }] },
      '/repos/Lautimb/mjolnir/commits/abc123/status': { state: 'pending', total_count: 0 },
      '/repos/Lautimb/mjolnir': { allow_merge_commit: false, allow_squash_merge: true, allow_rebase_merge: true },
    })
    expect(await createGitHubClient({ token: 't', fetch }).get(repo, 7)).toMatchObject({
      number: 7,
      body: 'Body',
      headSha: 'abc123',
      additions: 10,
      changedFiles: 3,
      reviewDecision: 'approved',
      checks: 'success',
      mergeMethods: ['squash', 'rebase'],
    })
  })

  it('merges the expected head commit and deletes the branch only when it lives in the same repo', async () => {
    const own = fakeFetch({
      '/repos/Lautimb/mjolnir/pulls/7/merge': { merged: true },
      '/repos/Lautimb/mjolnir/pulls/7': pull({ head: { ref: 'feat/x', sha: 'abc123', repo: { full_name: 'Lautimb/mjolnir' } } }),
      '/repos/Lautimb/mjolnir/git/refs/heads/feat/x': null,
    })
    await createGitHubClient({ token: 't', fetch: own.fetch }).merge(repo, 7, { method: 'squash', sha: 'abc123', deleteBranch: true })
    expect(own.calls.map((call) => [call.init.method, call.url.replace('https://api.github.com', ''), call.init.body && JSON.parse(String(call.init.body))])).toEqual([
      ['GET', '/repos/Lautimb/mjolnir/pulls/7', undefined],
      ['PUT', '/repos/Lautimb/mjolnir/pulls/7/merge', { merge_method: 'squash', sha: 'abc123' }],
      ['DELETE', '/repos/Lautimb/mjolnir/git/refs/heads/feat/x', undefined],
    ])

    const fork = fakeFetch({
      '/repos/Lautimb/mjolnir/pulls/7/merge': { merged: true },
      '/repos/Lautimb/mjolnir/pulls/7': pull({ head: { ref: 'feat/x', sha: 'abc123', repo: { full_name: 'someone/mjolnir' } } }),
    })
    await createGitHubClient({ token: 't', fetch: fork.fetch }).merge(repo, 7, { method: 'merge', sha: 'abc123', deleteBranch: true })
    expect(fork.calls.map((call) => call.init.method)).toEqual(['GET', 'PUT'])
  })

  it('posts comments and new pull requests as JSON', async () => {
    const { fetch, calls } = fakeFetch({
      '/repos/Lautimb/mjolnir/issues/7/comments': { id: 1, user: { login: 'lauti' }, body: 'LGTM', created_at: 'x', html_url: 'u' },
      '/repos/Lautimb/mjolnir/pulls': pull({ number: 8 }),
    })
    const client = createGitHubClient({ token: 't', fetch })
    expect((await client.comment(repo, 7, 'LGTM')).body).toBe('LGTM')
    await client.create(repo, { head: 'feat/x', base: 'main', title: 'T', body: 'B', draft: true })
    expect(calls.map((call) => [call.init.method, JSON.parse(String(call.init.body))])).toEqual([
      ['POST', { body: 'LGTM' }],
      ['POST', { head: 'feat/x', base: 'main', title: 'T', body: 'B', draft: true }],
    ])
  })

  it('submits reviews with the GitHub event for each verdict', async () => {
    const { fetch, calls } = fakeFetch({ '/repos/Lautimb/mjolnir/pulls/7/reviews': { id: 1 } })
    const client = createGitHubClient({ token: 't', fetch })
    await client.review(repo, 7, { verdict: 'approve', body: '' })
    await client.review(repo, 7, { verdict: 'request_changes', body: 'Fix the tests' })
    expect(calls.map((call) => [call.url.replace('https://api.github.com', ''), JSON.parse(String(call.init.body))])).toEqual([
      ['/repos/Lautimb/mjolnir/pulls/7/reviews', { event: 'APPROVE', body: '' }],
      ['/repos/Lautimb/mjolnir/pulls/7/reviews', { event: 'REQUEST_CHANGES', body: 'Fix the tests' }],
    ])
  })

  it('groups review comments into line threads, leaving out outdated ones', () => {
    const base = { user: { login: 'ana' }, body: 'x', created_at: 't', html_url: 'u' }
    const threads = toThreads([
      { ...base, id: 1, path: 'src/a.ts', line: 12, side: 'RIGHT' },
      { ...base, id: 2, path: 'src/a.ts', line: 12, side: 'RIGHT', in_reply_to_id: 1, body: 'reply' },
      { ...base, id: 3, path: 'src/b.ts', line: null, side: 'RIGHT' },
      { ...base, id: 4, path: 'src/b.ts', line: 3, side: 'LEFT' },
    ])
    expect(threads.map((thread) => [thread.id, thread.path, thread.line, thread.side, thread.comments.map((entry) => entry.body)])).toEqual([
      ['1', 'src/a.ts', 12, 'right', ['x', 'reply']],
      ['4', 'src/b.ts', 3, 'left', ['x']],
    ])
  })

  it('comments on a line of the head commit and replies to the thread root', async () => {
    const created = { id: 9, user: { login: 'ana' }, body: 'nit', created_at: 't', html_url: 'u', path: 'a.ts', line: 4, side: 'RIGHT' }
    const { fetch, calls } = fakeFetch({ '/repos/Lautimb/mjolnir/pulls/7/comments': created })
    const client = createGitHubClient({ token: 't', fetch })
    expect(await client.commentOnLine(repo, 7, { path: 'a.ts', line: 4, side: 'right', commitSha: 'abc123', body: 'nit' })).toMatchObject({ id: '9', line: 4, side: 'right' })
    await client.reply(repo, 7, '9', 'done')
    expect(calls.map((call) => [call.url.replace('https://api.github.com', ''), JSON.parse(String(call.init.body))])).toEqual([
      ['/repos/Lautimb/mjolnir/pulls/7/comments', { body: 'nit', commit_id: 'abc123', path: 'a.ts', line: 4, side: 'RIGHT' }],
      ['/repos/Lautimb/mjolnir/pulls/7/comments/9/replies', { body: 'done' }],
    ])
    await expect(client.reply(repo, 7, '../../x', 'done')).rejects.toThrow(RangeError)
  })

  it('keeps the replies of a deleted root and marks only the comments of the viewer as deletable', () => {
    const base = { user: { login: 'ana' }, body: 'x', created_at: 't', html_url: 'u', path: 'src/a.ts', line: 12, side: 'RIGHT' as const, in_reply_to_id: 1 }
    const [thread] = toThreads([{ ...base, id: 2 }, { ...base, id: 3, user: { login: 'bob' } }], 'ana')
    expect(thread).toMatchObject({ id: '1', comments: [{ id: '2', canDelete: true }, { id: '3', canDelete: false }] })
  })

  it('deletes conversation and line comments from their own endpoints', async () => {
    const calls: string[] = []
    const fetch = async (url: string | URL | Request, init?: RequestInit) => {
      calls.push(`${init?.method} ${String(url).replace('https://api.github.com/repos/Lautimb/mjolnir', '')}`)
      return new Response(null, { status: 204 })
    }
    const client = createGitHubClient({ token: 't', fetch })
    await client.deleteComment(repo, 7, '5', null)
    await client.deleteComment(repo, 7, '6', '1')
    expect(calls).toEqual(['DELETE /issues/comments/5', 'DELETE /pulls/comments/6'])
    await expect(client.deleteComment(repo, 7, '../x', null)).rejects.toThrow(RangeError)
  })

  it('reports review requests, what others did on own pulls, and new pulls of followed repos', async () => {
    const ana = { login: 'ana', avatarUrl: 'a', __typename: 'User' }
    const note = (id: string, author: object | null) => ({ id, author, bodyText: 'hi', createdAt: 't' })
    const own = {
      number: 9,
      title: 'Mine',
      url: 'https://github.com/acme/web/pull/9',
      repository: { name: 'web', owner: { login: 'acme' } },
      latestReviews: { nodes: [{ id: 'r1', state: 'APPROVED', submittedAt: 't', bodyText: '', author: ana }, { id: 'r2', state: 'COMMENTED', submittedAt: 't', bodyText: '', author: ana }] },
      comments: { nodes: [note('c1', ana), note('c2', { ...ana, login: 'me' }), note('c3', { ...ana, __typename: 'Bot' }), note('c4', null)] },
      reviewThreads: { nodes: [{ comments: { nodes: [note('c5', ana)] } }] },
    }
    const requested = { number: 4, title: 'Fix', user: { login: 'ana' }, html_url: 'https://github.com/acme/api/pull/4', created_at: 't', repository_url: 'https://api.github.com/repos/acme/api' }
    const routes = {
      '/search/issues': { incomplete_results: false, total_count: 1, items: [requested] },
      '/graphql': { data: { viewer: { login: 'me', pullRequests: { nodes: [own] } } } },
      '/repos/acme/api/pulls': [pull({ number: 4, html_url: requested.html_url }), pull({ number: 5, html_url: 'u5' }), pull({ number: 6, html_url: 'u6', user: { login: 'me' } })],
    }
    const follow = [{ host: 'github.com', owner: 'acme', name: 'api' }]
    const found = await createGitHubClient({ token: 't', fetch: fakeFetch(routes).fetch }).activity({ follow })
    expect(found.complete).toBe(true)
    expect(found.items.map((item) => [item.repo.name, item.number, item.kind, item.id])).toEqual([
      ['api', 4, 'review_requested', 'review'],
      ['web', 9, 'approved', 'review:r1'],
      ['web', 9, 'comment', 'comment:c1'],
      ['web', 9, 'comment', 'comment:c5'],
      ['api', 5, 'opened', 'opened'],
    ])
    const missing = await createGitHubClient({ token: 't', fetch: fakeFetch(routes).fetch }).activity({ follow: [{ ...follow[0]!, name: 'gone' }] })
    expect(missing.complete).toBe(false)
  })

  it('sends only the known fields when creating a pull request', async () => {
    const { fetch, calls } = fakeFetch({ '/repos/Lautimb/mjolnir/pulls': pull() })
    const input = { head: 'feat/x', base: 'main', title: 'T', body: 'B', draft: false, maintainer_can_modify: false }
    await createGitHubClient({ token: 't', fetch }).create(repo, input)
    expect(Object.keys(JSON.parse(String(calls[0]!.init.body)))).toEqual(['head', 'base', 'title', 'body', 'draft'])
  })

  it('refuses pull request numbers that would rewrite the API path, before calling the API', async () => {
    const { fetch, calls } = fakeFetch({})
    const client = createGitHubClient({ token: 't', fetch })
    await expect(client.comment(repo, '../../../user' as unknown as number, 'x')).rejects.toThrow(RangeError)
    await expect(client.get(repo, -1)).rejects.toThrow(RangeError)
    expect(() => client.headRefspec(1.5)).toThrow(RangeError)
    expect(calls).toEqual([])
  })

  it('turns error responses into ProviderRequestError with the API message', async () => {
    const { fetch } = fakeFetch({})
    await expect(createGitHubClient({ token: 't', fetch }).get(repo, 99)).rejects.toEqual(new ProviderRequestError(404, 'Not Found'))
  })
})

describe('reviewDecision', () => {
  const review = (login: string, state: PullRequestReview['state']): PullRequestReview => ({
    author: { login, avatarUrl: null },
    state,
    submittedAt: null,
  })

  it('keeps only the latest decisive review per reviewer', () => {
    expect(reviewDecision([review('ana', 'changes_requested'), review('ana', 'approved')], 0)).toBe('approved')
    expect(reviewDecision([review('ana', 'approved'), review('juan', 'changes_requested')], 0)).toBe('changes_requested')
    expect(reviewDecision([review('ana', 'commented')], 1)).toBe('review_required')
    expect(reviewDecision([], 0)).toBeNull()
  })
})

describe('checksState', () => {
  it('fails if anything failed, is pending if anything is still running, and is null without checks', () => {
    const run = (status: string, conclusion: string | null) => ({ status, conclusion })
    const none = { state: 'pending' as const, total_count: 0 }
    expect(checksState({ check_runs: [run('completed', 'success'), run('completed', 'failure')] }, none)).toBe('failure')
    expect(checksState({ check_runs: [run('in_progress', null)] }, none)).toBe('pending')
    expect(checksState({ check_runs: [run('completed', 'skipped')] }, { state: 'success', total_count: 1 })).toBe('success')
    expect(checksState({ check_runs: [] }, none)).toBeNull()
  })
})
