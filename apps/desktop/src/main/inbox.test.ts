import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account, AccountActivity, PullActivity, PullRequestProvider } from '@mjolnir/core'
import type { ProviderInfo } from '../shared/api'
import type { InboxItem } from '../shared/inbox'
import type { Accounts } from './accounts'
import { Inbox, INBOX_INTERVAL_MS } from './inbox'

const NOW = Date.parse('2026-01-10')
const API = { host: 'dev.azure.com', owner: 'acme/web', name: 'api' }

const review = (number: number): PullActivity => ({
  id: 'review',
  kind: 'review_requested',
  repo: API,
  number,
  title: `PR ${number}`,
  actor: { login: 'ada', avatarUrl: null },
  url: `https://dev.azure.com/acme/web/_git/api/pullrequest/${number}`,
  at: '2026-01-01T00:00:00Z',
})

const comment = (id: number, at = NOW): PullActivity => ({ ...review(9), id: `comment:${id}`, kind: 'comment', at: new Date(at).toISOString(), excerpt: `note ${id}` })

const opened = (number: number, at = NOW): PullActivity => ({ ...review(number), id: 'opened', kind: 'opened', at: new Date(at).toISOString() })

describe('Inbox', () => {
  let dir: string
  let accounts: Account[]
  let features: ProviderInfo['pullFeatures']
  let respond: () => Promise<AccountActivity>
  let requests: number
  let arrived: number[][]

  const open = () =>
    new Inbox(
      path.join(dir, 'inbox.json'),
      {
        list: () => accounts,
        providers: () => [{ id: 'azure', displayName: 'Azure', cli: null, methods: [], pullFeatures: features }],
        use: async (_provider: string, _host: string, action: (pulls: PullRequestProvider) => unknown) => {
          requests++
          return action({ activity: respond } as unknown as PullRequestProvider)
        },
      } as unknown as Accounts,
      { changed: () => {}, arrived: (items: InboxItem[]) => arrived.push(items.map((item) => item.number)) },
    )
  const found = (items: PullActivity[], complete = true) => {
    respond = async () => ({ items, complete })
  }
  const reply = (numbers: number[], complete = true) => {
    found(numbers.map(review), complete)
  }
  const summary = (inbox: Inbox) => inbox.state().items.map(({ number, read, pending }) => [number, read ? 'read' : 'unread', pending ? 'pending' : 'done'])

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW })
    dir = mkdtempSync(path.join(tmpdir(), 'mjolnir-inbox-'))
    accounts = [{ provider: 'azure', host: 'dev.azure.com', login: 'me', name: null, avatarUrl: null, source: 'cli' }]
    features = ['activity']
    requests = 0
    arrived = []
  })

  afterEach(() => {
    vi.useRealTimers()
    rmSync(dir, { recursive: true, force: true })
  })

  it('loads what was already waiting without notifying, then notifies each new request once, even after a restart', async () => {
    const inbox = open()
    reply([1])
    await inbox.check()
    expect(arrived).toEqual([])
    reply([1, 2])
    await inbox.check()
    await inbox.check()
    expect(summary(inbox)).toEqual([[2, 'unread', 'pending'], [1, 'read', 'pending']])
    const reopened = open()
    await reopened.check()
    expect(summary(reopened)).toEqual(summary(inbox))
    expect(arrived).toEqual([[2]])
  })

  it('retires a request that is gone, and notifies again if the review is requested again', async () => {
    const inbox = open()
    reply([1])
    await inbox.check()
    reply([])
    await inbox.check()
    expect(summary(inbox)).toEqual([[1, 'read', 'done']])
    reply([1])
    await inbox.check()
    expect(summary(inbox)).toEqual([[1, 'unread', 'pending']])
    expect(arrived).toEqual([[1]])
  })

  it('does not retire requests on partial results or failures', async () => {
    const inbox = open()
    reply([1])
    await inbox.check()
    reply([], false)
    await inbox.check()
    respond = () => Promise.reject(new Error('offline'))
    await inbox.check()
    expect(summary(inbox)).toEqual([[1, 'read', 'pending']])
    expect(inbox.state().failures).toEqual(['Azure'])
  })

  it('spaces out the retries of a failing account unless a check is forced', async () => {
    const inbox = open()
    respond = () => Promise.reject(new Error('429'))
    await inbox.check()
    vi.advanceTimersByTime(INBOX_INTERVAL_MS)
    await inbox.check()
    vi.advanceTimersByTime(INBOX_INTERVAL_MS)
    await inbox.check()
    expect(requests).toBe(2)
    await inbox.check(true)
    expect(requests).toBe(3)
  })

  it('forgets the requests of a disconnected account and skips providers that cannot report them', async () => {
    const inbox = open()
    reply([1])
    await inbox.check()
    accounts = []
    await inbox.check()
    expect(summary(inbox)).toEqual([])
    accounts = [{ provider: 'azure', host: 'dev.azure.com', login: 'me', name: null, avatarUrl: null, source: 'cli' }]
    features = []
    await inbox.check()
    expect(requests).toBe(1)
    expect(inbox.state()).toMatchObject({ sources: [], outdated: ['Azure'] })
  })

  it('groups the unread comments of a pull and stays quiet about the ones from before the first check', async () => {
    const inbox = open()
    found([comment(1)])
    await inbox.check()
    expect(inbox.state().items).toEqual([])
    found([comment(1), comment(2), comment(3)])
    await inbox.check()
    found([comment(1), comment(2), comment(3), comment(4)])
    await inbox.check()
    expect(inbox.state().items).toMatchObject([{ kind: 'comment', number: 9, count: 3, excerpt: 'note 4', read: false }])
    expect(arrived).toEqual([[9], [9]])
  })

  it('does not bring back old comments when a pull is reopened, but does report a repeated approval', async () => {
    const inbox = open()
    const approval: PullActivity = { ...review(9), id: 'approved:bob', kind: 'approved', at: null }
    found([comment(1), approval])
    await inbox.check()
    found([])
    await inbox.check()
    vi.advanceTimersByTime(24 * 60 * 60_000)
    await inbox.check()
    found([comment(1), approval])
    await inbox.check()
    expect(inbox.state().items.map((item) => item.kind)).toEqual(['approved'])
  })

  it('applies the rule of each repo over the default one', async () => {
    const inbox = open()
    reply([1])
    await inbox.check()

    inbox.setRepoMode(API, 'none')
    await inbox.check()
    expect(summary(inbox)).toEqual([])
    reply([1, 2])
    await inbox.check()
    expect(arrived).toEqual([])

    inbox.setRepoMode(API, 'all')
    await inbox.check()
    expect(summary(inbox)).toEqual([[1, 'read', 'pending'], [2, 'read', 'pending']])
    found([review(1), review(2), opened(3), opened(4, NOW - 7 * 24 * 60 * 60_000)])
    await inbox.check()
    expect(arrived).toEqual([[3]])

    inbox.setRepoMode(API, null)
    await inbox.check()
    expect(summary(inbox).map(([number]) => number)).toEqual([1, 2])
    inbox.setFallback('none')
    await inbox.check()
    expect(summary(inbox)).toEqual([])
    expect(open().state().rules).toEqual({ fallback: 'none', repos: [] })
  })
})
