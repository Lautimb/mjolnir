import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Account, AccountActivity, PullActivity, RepoRef } from '@mjolnir/core'
import { ACTIVITY_KINDS } from '@mjolnir/plugin-sdk'
import { modeFor, REPO_MODES, repoKey, type DefaultMode, type InboxItem, type InboxRules, type InboxState, type RepoMode } from '../shared/inbox'
import type { Accounts } from './accounts'
import { readJson, writeJsonAtomic } from './json-file'

export const INBOX_INTERVAL_MS = 3 * 60_000
const FIRST_CHECK_MS = 5_000
const MAX_BACKOFF_MS = 30 * 60_000
const STALE_MARGIN_MS = 60 * 60_000
const KEEP_DONE_MS = 14 * 24 * 60 * 60_000
const MAX_DONE = 200

const repoRef = z.object({ host: z.string(), owner: z.string(), name: z.string() })

const stored = z.object({
  accounts: z.record(z.string(), z.object({ seen: z.array(z.string()), checkedAt: z.number() })),
  rules: z.object({ fallback: z.enum(['mine', 'none']), repos: z.array(z.object({ repo: repoRef, mode: z.enum(REPO_MODES) })) }),
  items: z.array(
    z.object({
      id: z.string(),
      account: z.string(),
      kind: z.enum(ACTIVITY_KINDS),
      repo: repoRef,
      number: z.number(),
      title: z.string(),
      url: z.url({ protocol: /^https?$/ }),
      actor: z.object({ login: z.string(), avatarUrl: z.string().nullable() }),
      team: z.string().optional(),
      excerpt: z.string().optional(),
      count: z.number(),
      receivedAt: z.number(),
      read: z.boolean(),
      pending: z.boolean(),
    }),
  ),
})

export interface Checkpoint {
  seen: string[]
  checkedAt: number
}

const accountKey = (account: Account) => `${account.provider}:${account.host}:${account.login}`

const pullKey = ({ repo, number }: Pick<PullActivity, 'repo' | 'number'>) => `${repoKey(repo)}#${number}`

const activityKey = (entry: PullActivity) => `${pullKey(entry)}/${entry.id}`

function wanted(rules: InboxRules, { kind, repo }: Pick<PullActivity, 'kind' | 'repo'>): boolean {
  const mode = modeFor(rules, repo)
  return mode === 'all' || (mode === 'mine' && kind !== 'opened')
}

export function mergeActivity(
  items: InboxItem[],
  account: string,
  found: AccountActivity,
  previous: Checkpoint | undefined,
  rules: InboxRules,
  now: number,
): { items: InboxItem[]; arrived: InboxItem[]; checkpoint: Checkpoint } {
  const seen = new Set(previous?.seen)
  const reviews = new Map(found.items.filter((entry) => entry.kind === 'review_requested').map((entry) => [pullKey(entry), entry]))
  const isOld = ({ kind, at }: PullActivity) =>
    (kind === 'comment' || kind === 'opened') && at !== null && previous !== undefined && Date.parse(at) < previous.checkedAt - STALE_MARGIN_MS

  let kept = items.flatMap((item): InboxItem[] => {
    if (item.account !== account || item.kind !== 'review_requested') return [item]
    const review = reviews.get(pullKey(item))
    if (!review) return [found.complete && item.pending ? { ...item, pending: false, read: true } : item]
    return item.pending ? [{ ...item, title: review.title, team: review.team }] : []
  })
  const listed = new Set(kept.filter((item) => item.account === account && item.kind === 'review_requested' && item.pending).map(pullKey))

  const arrived: InboxItem[] = []
  const quiet: InboxItem[] = []
  for (const entry of found.items) {
    if (!wanted(rules, entry)) continue
    const fresh = previous !== undefined && !seen.has(activityKey(entry)) && !isOld(entry)
    const missing = entry.kind === 'review_requested' && !listed.has(pullKey(entry))
    if (entry.kind === 'review_requested' ? !missing : !fresh) continue
    const { id: _id, at: _at, ...rest } = entry
    const item: InboxItem = { ...rest, id: randomUUID(), account, count: 1, receivedAt: now, read: !fresh, pending: entry.kind === 'review_requested' }
    if (!fresh) {
      quiet.push(item)
      continue
    }
    const sameComments = (other: InboxItem) => other.account === account && other.kind === 'comment' && !other.read && pullKey(other) === pullKey(item)
    const batch = entry.kind === 'comment' ? arrived.findIndex(sameComments) : -1
    if (batch >= 0) {
      arrived[batch] = { ...arrived[batch]!, actor: item.actor, excerpt: item.excerpt, count: arrived[batch]!.count + 1 }
      continue
    }
    const unread = entry.kind === 'comment' ? kept.find(sameComments) : undefined
    if (unread) {
      kept = kept.filter((other) => other !== unread)
      item.count += unread.count
    }
    arrived.push(item)
  }

  const keys = found.items.map(activityKey)
  return {
    items: [...arrived, ...quiet, ...kept],
    arrived,
    checkpoint: { seen: found.complete ? keys : [...new Set([...seen, ...keys])], checkedAt: now },
  }
}

export function pruneInbox(items: InboxItem[], now: number): InboxItem[] {
  const done = items.filter((item) => !item.pending && now - item.receivedAt < KEEP_DONE_MS).slice(0, MAX_DONE)
  const keep = new Set(done)
  return items.filter((item) => item.pending || keep.has(item))
}

export interface InboxEvents {
  changed(state: InboxState): void
  arrived(items: InboxItem[]): void
}

export class Inbox {
  private items: InboxItem[]
  private rules: InboxRules
  private checkpoints: Record<string, Checkpoint>
  private checkedAt: number | null = null
  private running: Promise<void> | null = null
  private readonly failing = new Map<string, { attempts: number; retryAt: number }>()

  constructor(
    file: string,
    private readonly accounts: Pick<Accounts, 'list' | 'providers' | 'use'>,
    private readonly events: InboxEvents,
  ) {
    const saved = stored.safeParse(readJson(file)).data
    this.items = saved?.items ?? []
    this.rules = saved?.rules ?? { fallback: 'mine', repos: [] }
    this.checkpoints = saved?.accounts ?? {}
    this.save = () => writeJsonAtomic(file, { accounts: this.checkpoints, rules: this.rules, items: this.items })
  }

  private readonly save: () => void

  start(): void {
    setTimeout(() => void this.check(), FIRST_CHECK_MS)
    setInterval(() => void this.check(), INBOX_INTERVAL_MS)
  }

  state(): InboxState {
    const { supported, outdated } = this.sources()
    return {
      items: this.items,
      rules: this.rules,
      checkedAt: this.checkedAt,
      checking: this.running !== null,
      sources: supported.map(({ name }) => name),
      failures: supported.filter(({ key }) => this.failing.has(key)).map(({ name }) => name),
      outdated,
    }
  }

  check(force = false): Promise<void> {
    if (this.running) return this.running
    this.running = this.run(force).finally(() => {
      this.running = null
      this.publish()
    })
    this.publish()
    return this.running
  }

  markRead(id: string | null): void {
    this.items = this.items.map((item) => (id === null || item.id === id ? { ...item, read: true } : item))
    this.save()
    this.publish()
  }

  async repos(): Promise<RepoRef[]> {
    const { supported } = this.sources()
    const results = await Promise.allSettled(supported.map(({ account }) => this.accounts.use(account.provider, account.host, async (pulls) => pulls.repos!())))
    const failed = results.find((result) => result.status === 'rejected')
    if (failed && results.every((result) => result.status === 'rejected')) throw failed.reason
    return results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
  }

  setFallback(fallback: DefaultMode): void {
    this.changeRules({ ...this.rules, fallback })
  }

  setRepoMode(repo: RepoRef, mode: RepoMode | null): void {
    const others = this.rules.repos.filter((rule) => repoKey(rule.repo) !== repoKey(repo))
    this.changeRules({ ...this.rules, repos: mode ? [...others, { repo, mode }] : others })
  }

  private changeRules(rules: InboxRules): void {
    this.rules = rules
    this.items = this.items.filter((item) => wanted(rules, item))
    this.save()
    this.publish()
    void (this.running ?? Promise.resolve()).then(() => this.check())
  }

  private publish(): void {
    this.events.changed(this.state())
  }

  private sources() {
    const providers = new Map(this.accounts.providers().map((provider) => [provider.id, provider]))
    const connected = this.accounts.list().flatMap((account) => {
      const provider = providers.get(account.provider)
      return provider ? [{ account, key: accountKey(account), name: provider.displayName, supported: provider.pullFeatures.includes('activity') }] : []
    })
    return {
      supported: connected.filter((source) => source.supported),
      outdated: connected.filter((source) => !source.supported).map(({ name }) => name),
    }
  }

  private async run(force: boolean): Promise<void> {
    const due = this.sources().supported.filter(({ key }) => force || (this.failing.get(key)?.retryAt ?? 0) <= Date.now())
    const followed = this.rules.repos.filter((rule) => rule.mode === 'all').map((rule) => rule.repo)
    const results = await Promise.all(
      due.map(async ({ account, key }) => {
        try {
          const follow = followed.filter((repo) => repo.host === account.host)
          const found = await this.accounts.use(account.provider, account.host, async (pulls) => pulls.activity!({ follow }))
          this.failing.delete(key)
          return { key, found }
        } catch {
          const attempts = (this.failing.get(key)?.attempts ?? 0) + 1
          this.failing.set(key, { attempts, retryAt: Date.now() + Math.min(INBOX_INTERVAL_MS * 2 ** (attempts - 1), MAX_BACKOFF_MS) })
          return null
        }
      }),
    )

    const now = Date.now()
    const connected = new Set(this.accounts.list().map(accountKey))
    this.checkpoints = Object.fromEntries(Object.entries(this.checkpoints).filter(([key]) => connected.has(key)))
    let items = this.items.filter((item) => connected.has(item.account))
    const arrived: InboxItem[] = []
    for (const result of results) {
      if (!result || !connected.has(result.key)) continue
      const merged = mergeActivity(items, result.key, result.found, this.checkpoints[result.key], this.rules, now)
      items = merged.items
      arrived.push(...merged.arrived)
      this.checkpoints[result.key] = merged.checkpoint
      this.checkedAt = now
    }
    this.items = pruneInbox(items, now)
    this.save()
    if (arrived.length) this.events.arrived(arrived)
  }
}
