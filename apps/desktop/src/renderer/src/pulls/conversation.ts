import type { PullRequestComment, PullRequestThread } from '@mjolnir/core/browser'

export type ConversationEntry = { kind: 'comment'; at: number; comment: PullRequestComment } | { kind: 'thread'; at: number; thread: PullRequestThread }

export function conversation(comments: PullRequestComment[], threads: PullRequestThread[]): ConversationEntry[] {
  return [
    ...comments.map((comment): ConversationEntry => ({ kind: 'comment', at: Date.parse(comment.createdAt), comment })),
    ...threads.map((thread): ConversationEntry => ({ kind: 'thread', at: Date.parse(thread.comments[0]!.createdAt), thread })),
  ].sort((a, b) => a.at - b.at)
}
