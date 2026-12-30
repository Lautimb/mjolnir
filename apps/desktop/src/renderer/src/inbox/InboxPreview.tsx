import { useEffect, useState } from 'react'
import { ExternalLink, GitPullRequest } from 'lucide-react'
import type { InboxItem, InboxPreview as Preview } from '../../../shared/inbox'
import { Stats } from '../diff/Stats'
import { describeError, useI18n } from '../i18n/I18nProvider'
import { Comment } from '../pulls/Comment'
import { conversation } from '../pulls/conversation'
import { DetailBadges } from '../pulls/PullBadges'
import { PullNumber } from '../pulls/PullRow'
import { Button } from '../ui/Button'
import { Loading, Note } from '../ui/EmptyState'

export function InboxPreview({ item, onOpen }: { item: InboxItem; onOpen(): void }) {
  const { t } = useI18n()
  const [preview, setPreview] = useState<Preview | null | undefined>()
  const [error, setError] = useState<unknown>(null)

  useEffect(() => {
    let cancelled = false
    window.mjolnir.inbox.preview(item.id).then(
      (loaded) => !cancelled && setPreview(loaded),
      (err: unknown) => !cancelled && setError(err),
    )
    return () => {
      cancelled = true
    }
  }, [item.id])

  const detail = preview?.detail
  const entries = preview ? conversation(preview.comments, preview.threads).reverse() : []
  const comments = entries.length > 0 && (
    <section className="flex flex-col gap-3">
      <h3 className="text-xs font-semibold text-muted">{t('inbox.preview.comments')}</h3>
      {entries.map((entry) =>
        entry.kind === 'comment' ? (
          <Comment key={`comment:${entry.comment.id}`} comment={entry.comment} />
        ) : (
          <div key={`thread:${entry.thread.id}`} className="flex flex-col gap-1.5">
            <code className="truncate font-mono text-xs text-subtle">{`${entry.thread.path}:${entry.thread.line}`}</code>
            {entry.thread.comments.map((comment) => (
              <Comment key={comment.id} comment={comment} />
            ))}
          </div>
        ),
      )}
    </section>
  )

  return (
    <>
      <header className="flex flex-none flex-col gap-3 border-b border-line p-4">
        <h2 className="text-lg font-semibold">
          {item.title} <PullNumber number={item.number} />
        </h2>
        {detail && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
            <DetailBadges pull={detail} />
            <span>{detail.author.login}</span>
            <code className="font-mono text-xs">
              {detail.headRef} → {detail.baseRef}
            </code>
            {detail.additions !== null && detail.deletions !== null && <Stats additions={detail.additions} deletions={detail.deletions} />}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={onOpen}>
            <GitPullRequest size={14} />
            {t('inbox.preview.open')}
          </Button>
          <Button variant="ghost" onClick={() => window.open(item.url)}>
            <ExternalLink size={13} />
            {t('inbox.preview.browser')}
          </Button>
        </div>
      </header>
      {error !== null ? (
        <Note error>{describeError(t, error)}</Note>
      ) : preview === null ? (
        <Note>{t('inbox.preview.gone')}</Note>
      ) : !detail ? (
        <Loading>{t('launch.loadingPull')}</Loading>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 *:flex-none">
          {item.kind === 'comment' && comments}
          <Comment comment={{ author: detail.author, body: detail.body || t('pulls.noDescription'), createdAt: detail.createdAt }} />
          {item.kind !== 'comment' && comments}
        </div>
      )}
    </>
  )
}
