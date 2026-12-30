import type { ActivityKind } from '@mjolnir/core/browser'
import type { InboxItem } from '../../../shared/inbox'
import { useI18n } from '../i18n/I18nProvider'
import { useRelativeTime } from '../i18n/useRelativeTime'
import { PullNumber } from '../pulls/PullRow'
import { Avatar } from '../ui/Avatar'
import { Badge, type Tone } from '../ui/Badge'
import { cx } from '../ui/cx'

const TONES: Record<ActivityKind, Tone> = { review_requested: 'accent', approved: 'success', changes_requested: 'danger', comment: 'windows', opened: 'muted' }

interface Props {
  item: InboxItem
  selected: boolean
  onSelect(): void
  onOpen(): void
}

export function InboxCard({ item, selected, onSelect, onOpen }: Props) {
  const { t } = useI18n()
  const ago = useRelativeTime()
  const done = item.kind === 'review_requested' && !item.pending
  return (
    <button
      aria-pressed={selected}
      className={cx(
        'flex w-full flex-col gap-2 rounded-lg border px-4 py-3 text-left',
        selected ? 'border-accent bg-selected' : 'border-line bg-surface hover:border-line-strong hover:bg-hover',
      )}
      onClick={onSelect}
      onDoubleClick={onOpen}
    >
      <span className="flex w-full items-center gap-2 pr-6 text-xs">
        <Badge tone={done ? 'muted' : TONES[item.kind]}>
          {done ? t('inbox.done') : t(`inbox.labels.${item.kind}`)}
          {item.count > 1 && ` (${item.count})`}
        </Badge>
        <span className="min-w-0 truncate font-mono text-muted">{item.repo.name}</span>
        <span className="ml-auto flex-none text-subtle">{ago(item.receivedAt)}</span>
        {!item.read && <span role="img" aria-label={t('inbox.unread')} className="size-2 flex-none rounded-full bg-accent" />}
      </span>
      <span className={cx('line-clamp-2', item.read ? 'text-muted' : 'font-medium text-fg')}>
        <PullNumber number={item.number} /> {item.title}
      </span>
      {item.excerpt && <span className="line-clamp-2 border-l-2 border-line-strong pl-2 text-sm text-muted">{item.excerpt}</span>}
      <span className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <Avatar url={item.actor.avatarUrl} small />
        <span>{item.actor.login}</span>
        {item.team && <span className="text-subtle">{t('inbox.team', { team: item.team })}</span>}
      </span>
    </button>
  )
}
