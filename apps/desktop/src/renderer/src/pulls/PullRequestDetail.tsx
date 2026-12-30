import { useCallback, useEffect, useState } from 'react'
import { Bot, Check, ExternalLink, MessageSquareWarning } from 'lucide-react'
import type { FileChange, PullRequestComment, PullRequestDetail as Detail, PullRequestReviewInput } from '@mjolnir/core/browser'
import type { PullRequestDiff } from '../../../shared/api'
import { DiffBrowser } from '../diff/DiffBrowser'
import { Stats } from '../diff/Stats'
import { describeError, useI18n } from '../i18n/I18nProvider'
import { useRelativeTime } from '../i18n/useRelativeTime'
import { Avatar } from '../ui/Avatar'
import { Button } from '../ui/Button'
import { Loading, Note } from '../ui/EmptyState'
import { TextArea } from '../ui/fields'
import { Segmented } from '../ui/Segmented'
import { Markdown } from './Markdown'
import { DeleteComment } from './DeleteComment'
import { useLineThreads } from './LineThreads'
import { MergeBox } from './MergeBox'
import { DetailBadges } from './PullBadges'
import { PullNumber } from './PullRow'

interface Props {
  repoId: string
  number: number
  providerName: string
  canReview: boolean
  canMerge: boolean
  canComment: boolean
  onChanged(): void
  onReview(repoId: string, number: number): void
  sideBySide: boolean
  tree: boolean
  onTreeChange(tree: boolean): void
}

type Tab = 'conversation' | 'files'

type Action = 'comment' | PullRequestReviewInput['verdict']

const DETAIL = 'flex min-h-0 min-w-0 flex-col'

function Comment({ comment, onDelete }: { comment: Pick<PullRequestComment, 'author' | 'body' | 'createdAt'>; onDelete?(): Promise<void> }) {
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

export function PullRequestDetail({ repoId, number, providerName, canReview, canMerge, canComment, onChanged, onReview, sideBySide, tree, onTreeChange }: Props) {
  const { t } = useI18n()
  const ago = useRelativeTime()
  const [detail, setDetail] = useState<Detail | null>(null)
  const [comments, setComments] = useState<PullRequestComment[]>([])
  const [loadedDiff, setLoadedDiff] = useState<{ number: number; diff: PullRequestDiff } | null>(null)
  const diff = loadedDiff?.number === number ? loadedDiff.diff : null
  const [tab, setTab] = useState<Tab>('conversation')
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState<Action | null>(null)
  const [error, setError] = useState<unknown>(null)
  const { pulls } = window.mjolnir
  const lines = useLineThreads(repoId, number, detail?.headSha ?? '', canComment && tab === 'files')

  const reload = useCallback(
    () =>
      Promise.all([pulls.get(repoId, number), pulls.comments(repoId, number)]).then(([nextDetail, nextComments]) => {
        setDetail(nextDetail)
        setComments(nextComments)
      }, setError),
    [repoId, number],
  )

  useEffect(() => {
    setDetail(null)
    setComments([])
    setLoadedDiff(null)
    setError(null)
    void reload()
  }, [reload])

  useEffect(() => {
    if (tab !== 'files' || !detail || diff) return
    pulls.diff(repoId, number, detail.baseRef).then((loaded) => setLoadedDiff({ number, diff: loaded }), setError)
  }, [tab, detail, diff, repoId, number])

  const loadFile = useCallback(
    (change: FileChange) => pulls.diffFile(repoId, diff!.from, diff!.to, change),
    [repoId, diff],
  )

  const send = async (action: Action) => {
    const body = draft.trim()
    setSending(action)
    try {
      if (action === 'comment') {
        const created = await pulls.comment(repoId, number, body)
        setComments((current) => [...current, created])
      } else {
        await pulls.review(repoId, number, { verdict: action, body })
        await reload()
      }
      setDraft('')
      setError(null)
    } catch (err) {
      setError(err)
    } finally {
      setSending(null)
    }
  }

  const removeComment = async (commentId: string) => {
    try {
      await pulls.deleteComment(repoId, number, commentId, null)
      setComments((current) => current.filter((comment) => comment.id !== commentId))
      setError(null)
    } catch (err) {
      setError(err)
    }
  }

  if (!detail) {
    return <div className={DETAIL}>{error !== null ? <Note error>{describeError(t, error)}</Note> : <Loading>{t('launch.loadingPull')}</Loading>}</div>
  }

  const reviewable = canReview && detail.state === 'open'

  return (
    <div className={DETAIL}>
      <header className="flex flex-col gap-2 border-b border-line px-6 pt-4 pb-3">
        <h2 className="text-xl font-semibold">
          {detail.title} <PullNumber number={detail.number} />
        </h2>
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
          <DetailBadges pull={detail} />
          <span>{t('pulls.openedBy', { author: detail.author.login, when: ago(new Date(detail.createdAt)) })}</span>
          <code className="font-mono">
            {detail.headRef} → {detail.baseRef}
          </code>
          <Button variant="ghost" onClick={() => window.open(detail.url)}>
            <ExternalLink size={13} />
            {t('pulls.openInProvider', { provider: providerName })}
          </Button>
          {detail.state === 'open' && (
            <Button onClick={() => onReview(repoId, number)}>
              <Bot size={13} />
              {t('pulls.codeReview')}
            </Button>
          )}
        </div>
        <Segmented
          className="self-start"
          value={tab}
          options={[
            { value: 'conversation', label: t('pulls.tabs.conversation') },
            {
              value: 'files',
              label: (
                <>
                  {t('pulls.tabs.files')}
                  {detail.changedFiles !== null && <span className="rounded-full bg-hover px-1.5 text-xs">{detail.changedFiles}</span>}
                  {detail.additions !== null && detail.deletions !== null && <Stats additions={detail.additions} deletions={detail.deletions} />}
                </>
              ),
            },
          ]}
          onChange={setTab}
        />
      </header>

      {error !== null && <Note error>{describeError(t, error)}</Note>}
      {tab === 'files' && lines.error !== null && <Note error>{describeError(t, lines.error)}</Note>}

      {tab === 'conversation' ? (
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-6 py-4">
          <Comment comment={{ author: detail.author, body: detail.body || t('pulls.noDescription'), createdAt: detail.createdAt }} />
          {comments.map((comment) => (
            <Comment key={comment.id} comment={comment} onDelete={comment.canDelete ? () => removeComment(comment.id) : undefined} />
          ))}
          {canMerge && detail.state === 'open' && <MergeBox repoId={repoId} detail={detail} onMerged={() => reload().then(onChanged)} />}
          <form
            className="flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              if (draft.trim()) void send('comment')
            }}
          >
            <TextArea placeholder={t('pulls.commentPlaceholder')} value={draft} onChange={(event) => setDraft(event.target.value)} rows={4} />
            <div className="flex flex-wrap items-center justify-end gap-2">
              {reviewable && (
                <>
                  <Button
                    title={draft.trim() ? undefined : t('pulls.reviewActions.needsComment')}
                    disabled={sending !== null || !draft.trim()}
                    onClick={() => void send('request_changes')}
                  >
                    <MessageSquareWarning size={14} />
                    {sending === 'request_changes' ? t('pulls.commenting') : t('pulls.reviewActions.requestChanges')}
                  </Button>
                  <Button disabled={sending !== null} onClick={() => void send('approve')}>
                    <Check size={14} />
                    {sending === 'approve' ? t('pulls.commenting') : t('pulls.reviewActions.approve')}
                  </Button>
                </>
              )}
              <Button type="submit" variant="primary" disabled={sending !== null || !draft.trim()}>
                {sending === 'comment' ? t('pulls.commenting') : t('pulls.comment')}
              </Button>
            </div>
          </form>
        </div>
      ) : diff ? (
        <DiffBrowser
          files={diff.files}
          sideBySide={sideBySide}
          tree={tree}
          onTreeChange={onTreeChange}
          reloadKey={diff.to}
          loadFile={loadFile}
          annotate={lines.annotate}
          noteCount={lines.noteCount}
        />
      ) : (
        error === null && <Loading>{t('diff.loadingFiles')}</Loading>
      )}
    </div>
  )
}
