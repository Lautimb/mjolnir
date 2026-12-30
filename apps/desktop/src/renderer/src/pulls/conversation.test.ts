import { expect, it } from 'vitest'
import type { PullRequestComment, PullRequestThread } from '@mjolnir/core/browser'
import { conversation } from './conversation'

const comment = (id: string, createdAt: string): PullRequestComment => ({ id, author: { login: 'ada', avatarUrl: null }, body: id, createdAt, url: 'u' })
const thread = (id: string, ...dates: string[]): PullRequestThread => ({ id, path: 'a.ts', line: 1, side: 'right', comments: dates.map((date) => comment(date, date)) })

it('places each code thread by when it started, whatever the precision of the dates', () => {
  const entries = conversation(
    [comment('first', '2026-01-01T10:00:00Z'), comment('last', '2026-01-01T12:00:00Z')],
    [thread('late', '2026-01-01T11:00:00.5Z', '2026-01-02T00:00:00Z'), thread('early', '2026-01-01T10:00:00.25Z')],
  )
  expect(entries.map((entry) => (entry.kind === 'thread' ? entry.thread.id : entry.comment.id))).toEqual(['first', 'early', 'late', 'last'])
})
