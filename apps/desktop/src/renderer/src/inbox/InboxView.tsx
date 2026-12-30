import { useState } from 'react'
import { Bell, BellOff, CheckCheck, RefreshCw, SlidersHorizontal } from 'lucide-react'
import type { InboxItem, InboxState } from '../../../shared/inbox'
import { MAIN_COLUMN, TOOLBAR } from '../app/layout'
import { useI18n } from '../i18n/I18nProvider'
import { useRelativeTime } from '../i18n/useRelativeTime'
import { Avatar } from '../ui/Avatar'
import { Badge, type Tone } from '../ui/Badge'
import { Button, IconButton } from '../ui/Button'
import { cx } from '../ui/cx'
import { EmptyState, Loading, Note } from '../ui/EmptyState'
import type { ActivityKind } from '@mjolnir/core/browser'
import { RepoRules } from './RepoRules'
import { unreadCount } from './useInbox'

const TONES: Record<ActivityKind, Tone> = { review_requested: 'accent', approved: 'success', changes_requested: 'danger', comment: 'windows', opened: 'muted' }

interface Props {
  state: InboxState | null
  notify: boolean
  onNotifyChange(notify: boolean): void
  onOpen(item: InboxItem): void
  onOpenSettings(): void
}

export function InboxView({ state, notify, onNotifyChange, onOpen, onOpenSettings }: Props) {
  const { t } = useI18n()
  const ago = useRelativeTime()
  const [configuring, setConfiguring] = useState(false)
  const { inbox } = window.mjolnir
  if (!state) return <section className={MAIN_COLUMN} />

  const { items, rules, checking, checkedAt, sources, failures, outdated } = state
  const notifyLabel = notify ? t('inbox.mute') : t('inbox.unmute')

  return (
    <section className={MAIN_COLUMN}>
      <header className={TOOLBAR}>
        <span className="font-medium">{t('inbox.title')}</span>
        {checkedAt !== null && <span className="text-xs text-subtle">{t('inbox.checked', { when: ago(checkedAt) })}</span>}
        <span className="flex-1" />
        <Button variant="ghost" className="h-7 px-2 text-xs" disabled={unreadCount(state) === 0} onClick={() => inbox.markRead(null)}>
          <CheckCheck size={13} />
          {t('inbox.markAll')}
        </Button>
        <Button variant={configuring ? 'default' : 'ghost'} className="h-7 px-2 text-xs" aria-pressed={configuring} onClick={() => setConfiguring(!configuring)}>
          <SlidersHorizontal size={13} />
          {t('inbox.rules.title')}
        </Button>
        <IconButton title={notifyLabel} aria-label={notifyLabel} aria-pressed={!notify} onClick={() => onNotifyChange(!notify)}>
          {notify ? <Bell size={14} /> : <BellOff size={14} />}
        </IconButton>
        <IconButton title={t('common.refresh')} aria-label={t('common.refresh')} disabled={checking} onClick={() => inbox.check()}>
          <RefreshCw size={14} className={checking ? 'animate-spin' : undefined} />
        </IconButton>
      </header>

      {failures.length > 0 && <Note error>{t('inbox.failed', { providers: failures.join(', ') })}</Note>}
      {outdated.length > 0 && <Note>{t('inbox.outdated', { providers: outdated.join(', ') })}</Note>}

      {configuring ? (
        <RepoRules rules={rules} />
      ) : items.length > 0 ? (
        <ul className="min-h-0 flex-1 overflow-y-auto p-2">
          {items.map((item) => (
            <li key={item.id}>
              <button className="flex w-full items-start gap-3 rounded-md px-3 py-2 text-left hover:bg-hover" onClick={() => onOpen(item)}>
                <span
                  role={item.read ? undefined : 'img'}
                  aria-label={item.read ? undefined : t('inbox.unread')}
                  className={cx('mt-1.5 size-2 flex-none rounded-full', !item.read && 'bg-accent')}
                />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className={cx('truncate', item.read ? 'text-muted' : 'font-medium text-fg')}>
                    <span className="font-normal text-subtle">#{item.number}</span> {item.title}
                  </span>
                  <span className="flex flex-wrap items-center gap-2 text-xs text-muted">
                    <Badge tone={item.kind === 'review_requested' && !item.pending ? 'muted' : TONES[item.kind]}>
                      {item.kind === 'review_requested' && !item.pending ? t('inbox.done') : t(`inbox.labels.${item.kind}`)}
                      {item.count > 1 && ` (${item.count})`}
                    </Badge>
                    <span className="font-mono">{item.repo.name}</span>
                    <Avatar url={item.actor.avatarUrl} small />
                    <span>{item.actor.login}</span>
                    {item.team && <span>{t('inbox.team', { team: item.team })}</span>}
                    <span className="text-subtle">{ago(item.receivedAt)}</span>
                  </span>
                  {item.excerpt && <span className="truncate text-xs text-subtle">{item.excerpt}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : sources.length > 0 && checkedAt === null && checking ? (
        <Loading>{t('inbox.checking')}</Loading>
      ) : (
        <EmptyState icon={<Bell size={22} />}>
          {sources.length > 0 ? (
            <p>{t('inbox.empty', { providers: sources.join(', ') })}</p>
          ) : (
            <>
              <p>{t('inbox.noAccounts')}</p>
              <Button variant="primary" onClick={onOpenSettings}>
                {t('pulls.connect')}
              </Button>
            </>
          )}
        </EmptyState>
      )}
    </section>
  )
}
