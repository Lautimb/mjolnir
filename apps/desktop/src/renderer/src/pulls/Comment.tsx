import type { PullRequestComment } from '@mjolnir/core/browser'
import { useRelativeTime } from '../i18n/useRelativeTime'
import { Avatar } from '../ui/Avatar'
import { DeleteComment } from './DeleteComment'
import { Markdown } from './Markdown'

export function Comment({ comment, onDelete }: { comment: Pick<PullRequestComment, 'author' | 'body' | 'createdAt'>; onDelete?(): Promise<void> }) {
  const ago = useRelativeTime()
  return (
    <article className="overflow-hidden rounded-md border border-line-strong">
      <header className="flex items-center gap-2 border-b border-line bg-surface px-3 py-2 text-sm text-muted">
        <Avatar url={comment.author.avatarUrl} />
        <strong className="text-fg">{comment.author.login}</strong>
        <span>{ago(new Date(comment.createdAt))}</span>
        {onDelete && <DeleteComment onDelete={onDelete} />}
      </header>
      <Markdown className="p-3">{comment.body}</Markdown>
    </article>
  )
}
