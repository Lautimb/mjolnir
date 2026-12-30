import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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
  let pulls: object
  let arrived: number[][]

  const open = () =>
    new Inbox(
      path.join(dir, 'inbox.json'),
      {
        list: () => accounts,
        providers: () => [{ id: 'azure', displayName: 'Azure', cli: null, methods: [], pullFeatures: features }],
        use: async (_provider: string, _host: string, action: (pulls: PullRequestProvider) => unknown) => {
          requests++
          return action({ activity: respond, ...pulls } as unknown as PullRequestProvider)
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
    writeFileSync(path.join(dir, 'inbox.json'), JSON.stringify({ accounts: {}, rules: { followed: [API] }, items: [] }))
    accounts = [{ provider: 'azure', host: 'dev.azure.com', login: 'me', name: null, avatarUrl: null, source: 'cli' }]
    features = ['activity']
    requests = 0
    pulls = {}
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

  it('reports only the followed repos, even when a pull of another one involves the user', async () => {
    const inbox = open()
    const other = { ...API, name: 'other' }
    found([])
    await inbox.check()
    found([opened(1), opened(2, NOW - 7 * 24 * 60 * 60_000), { ...review(3), repo: other }])
    await inbox.check()
    expect(arrived).toEqual([[1]])

    inbox.follow(other, true)
    inbox.follow(API, false)
    await inbox.check()
    expect(summary(inbox)).toEqual([[3, 'read', 'pending']])
    expect(arrived).toEqual([[1]])
    expect(open().state().followed).toEqual([other])
  })

  it('makes no requests without followed repos, and starts over quietly when one is followed again', async () => {
    const inbox = open()
    reply([1])
    await inbox.check()
    inbox.follow(API, false)
    await inbox.check()
    const before = requests
    await inbox.check(true)
    expect([requests, inbox.state().items]).toEqual([before, []])

    reply([1, 2])
    inbox.follow(API, true)
    await inbox.check()
    expect(summary(inbox)).toEqual([[1, 'read', 'pending'], [2, 'read', 'pending']])
    expect(arrived).toEqual([])
  })

  it('does not report a pull as new once its review was requested and given', async () => {
    const inbox = open()
    found([])
    await inbox.check()
    reply([1])
    await inbox.check()
    found([opened(1)])
    await inbox.check()
    await inbox.check()
    expect(arrived).toEqual([[1]])
  })

  it('previews a pull through its own account, and gives nothing for an item that is gone', async () => {
    const inbox = open()
    reply([1])
    await inbox.check()
    const calls: unknown[] = []
    pulls = { get: async (...args: unknown[]) => (calls.push(args), 'detail'), comments: async () => ['comment'] }
    expect(await inbox.preview(inbox.state().items[0]!.id)).toEqual({ detail: 'detail', comments: ['comment'], threads: [] })
    expect(calls).toEqual([[{ ...API, provider: 'azure' }, 1]])
    expect(await inbox.preview('gone')).toBeNull()
  })

  it('keeps a dismissed review away while it is still waiting, even after a restart, and reports it if requested again', async () => {
    const inbox = open()
    reply([1, 2])
    await inbox.check()
    inbox.dismiss(inbox.state().items.find((item) => item.number === 1)!.id)
    expect(summary(inbox)).toEqual([[2, 'read', 'pending']])

    const restarted = open()
    await restarted.check()
    reply([2], false)
    await restarted.check()
    reply([1, 2])
    await restarted.check()
    expect(summary(restarted)).toEqual([[2, 'read', 'pending']])
    expect(arrived).toEqual([])

    reply([2])
    await restarted.check()
    expect(summary(restarted)).toEqual([[2, 'read', 'pending']])
    reply([1, 2])
    await restarted.check()
    expect(arrived).toEqual([[1]])
  })

  it('does not bring back a dismissed comment, but does report the next one', async () => {
    const inbox = open()
    found([])
    await inbox.check()
    found([comment(1)])
    await inbox.check()
    inbox.dismiss(inbox.state().items[0]!.id)
    await inbox.check()
    expect(inbox.state().items).toEqual([])
    found([comment(1), comment(2)])
    await inbox.check()
    expect(inbox.state().items.map(({ excerpt, count }) => [excerpt, count])).toEqual([['note 2', 1]])
  })

  it('marks everything as read for good, and leaves the next arrival unread', async () => {
    const inbox = open()
    reply([1])
    await inbox.check()
    reply([1, 2])
    await inbox.check()
    expect(summary(inbox)).toEqual([[2, 'unread', 'pending'], [1, 'read', 'pending']])
    inbox.markRead(null)
    await inbox.check()
    expect(summary(open())).toEqual([[2, 'read', 'pending'], [1, 'read', 'pending']])
    reply([1, 2, 3])
    await inbox.check()
    expect(summary(inbox)[0]).toEqual([3, 'unread', 'pending'])
  })

  it('loads what was already waiting in a repo followed later without notifying', async () => {
    const web = { ...API, name: 'web' }
    const inbox = open()
    reply([1])
    await inbox.check()
    found([review(1), { ...review(5), repo: web }])
    inbox.follow(web, true)
    await vi.advanceTimersByTimeAsync(0)
    expect(summary(inbox)).toEqual([[5, 'read', 'pending'], [1, 'read', 'pending']])
    expect(arrived).toEqual([])
  })
})
